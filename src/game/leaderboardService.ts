import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { PersistedRecords, PilotId } from './types';

export const USERS_COLLECTION = 'users';
export const FASTEST_LAPS_COLLECTION = 'fastestLaps';
export const MIN_VALID_LAP_SEC = 15;
export const MAX_VALID_LAP_SEC = 600;
export const MIN_VALID_RACE_SEC = 45;
export const MAX_VALID_RACE_SEC = 1800;

const NICKNAME_STORAGE_KEY = 'meow_kart_player_nickname_v1';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface PlayerCloudProfile {
  userId: string;
  displayName: string;
  photoURL: string;
  bestLapSec: number; // 0 when no valid lap recorded yet
  bestRaceSec: number; // 0 when no valid race recorded yet
  winsByPilot: Record<PilotId, number>;
}

export interface FastestLapEntry {
  id: string;
  userId: string;
  nickname: string;
  nicknameKey: string;
  photoURL: string;
  pilotId: PilotId;
  pilotName: string;
  pilotColor: string;
  bestLapSec: number;
  raceTimeSec: number;
  createdAtMs: number;
}

export interface AutoPublishRaceOutcomeInput {
  user: User;
  profile: PlayerCloudProfile;
  pilotId: PilotId;
  pilotName: string;
  pilotColor: string;
  bestLapSec: number | null;
  raceTimeSec: number;
  localRecords: PersistedRecords;
}

export interface AutoPublishRaceOutcomeResult {
  updatedProfile: PlayerCloudProfile;
  leaderboardStatus: 'new_record' | 'kept_previous' | 'invalid_lap';
  publishedLapSec: number | null;
  previousBestLapSec: number | null;
}

export function sanitizeNickname(raw: string): string {
  return raw
    .replace(/[^\p{L}0-9 _\-.]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
}

export function sanitizePhotoUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 512);
  return /^https:\/\/.+$/.test(trimmed) ? trimmed : '';
}

export function toNicknameKey(nickname: string): string {
  const normalized = nickname
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  if (normalized.length >= 2) return normalized;
  return `p_${normalized || 'cat'}`.slice(0, 18);
}

export function loadSavedNickname(): string {
  try {
    const raw = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
    if (!raw) return '';
    return sanitizeNickname(raw);
  } catch {
    return '';
  }
}

export function saveNickname(raw: string): string {
  const clean = sanitizeNickname(raw);
  try {
    if (clean.length >= 2) {
      window.localStorage.setItem(NICKNAME_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(NICKNAME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
  return clean;
}

function clampLapOrZero(val: number | null | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  if (val < MIN_VALID_LAP_SEC || val > MAX_VALID_LAP_SEC) return 0;
  return Number(val.toFixed(3));
}

function clampRaceOrZero(val: number | null | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  if (val < MIN_VALID_RACE_SEC || val > MAX_VALID_RACE_SEC) return 0;
  return Number(val.toFixed(3));
}

function clampWin(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return Math.min(100000, Math.floor(val));
}

function pickFasterTime(a: number, b: number): number {
  if (a > 0 && b > 0) return Math.min(a, b);
  return a > 0 ? a : b;
}

export function profileToPersistedRecords(profile: PlayerCloudProfile): PersistedRecords {
  return {
    bestLap: profile.bestLapSec > 0 ? profile.bestLapSec : null,
    bestRace: profile.bestRaceSec > 0 ? profile.bestRaceSec : null,
    winsByPilot: {
      pilot_1: profile.winsByPilot.pilot_1,
      pilot_2: profile.winsByPilot.pilot_2,
      pilot_3: profile.winsByPilot.pilot_3,
      pilot_4: profile.winsByPilot.pilot_4,
    },
  };
}

export async function fetchUserProfile(uid: string): Promise<PlayerCloudProfile | null> {
  const path = `${USERS_COLLECTION}/${uid}`;
  try {
    const snap = await getDoc(doc(db, USERS_COLLECTION, uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      userId: uid,
      displayName: sanitizeNickname(typeof d.displayName === 'string' ? d.displayName : '') || 'Piloto',
      photoURL: sanitizePhotoUrl(typeof d.photoURL === 'string' ? d.photoURL : ''),
      bestLapSec: clampLapOrZero(typeof d.bestLapSec === 'number' ? d.bestLapSec : 0),
      bestRaceSec: clampRaceOrZero(typeof d.bestRaceSec === 'number' ? d.bestRaceSec : 0),
      winsByPilot: {
        pilot_1: clampWin(typeof d.winsPilot1 === 'number' ? d.winsPilot1 : 0),
        pilot_2: clampWin(typeof d.winsPilot2 === 'number' ? d.winsPilot2 : 0),
        pilot_3: clampWin(typeof d.winsPilot3 === 'number' ? d.winsPilot3 : 0),
        pilot_4: clampWin(typeof d.winsPilot4 === 'number' ? d.winsPilot4 : 0),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createOrUpdateUserProfile(
  user: User,
  rawDisplayName: string,
  localRecords: PersistedRecords,
  existingProfile: PlayerCloudProfile | null
): Promise<PlayerCloudProfile> {
  const displayName = sanitizeNickname(rawDisplayName);
  if (displayName.length < 2) {
    throw new Error('Escolha um nome de piloto com pelo menos 2 caracteres.');
  }

  const photoURL = sanitizePhotoUrl(user.photoURL || existingProfile?.photoURL || '');
  const localBestLap = clampLapOrZero(localRecords.bestLap);
  const localBestRace = clampRaceOrZero(localRecords.bestRace);

  const mergedBestLap = pickFasterTime(existingProfile?.bestLapSec ?? 0, localBestLap);
  const mergedBestRace = pickFasterTime(existingProfile?.bestRaceSec ?? 0, localBestRace);
  const mergedWins: Record<PilotId, number> = {
    pilot_1: Math.max(existingProfile?.winsByPilot.pilot_1 ?? 0, clampWin(localRecords.winsByPilot.pilot_1)),
    pilot_2: Math.max(existingProfile?.winsByPilot.pilot_2 ?? 0, clampWin(localRecords.winsByPilot.pilot_2)),
    pilot_3: Math.max(existingProfile?.winsByPilot.pilot_3 ?? 0, clampWin(localRecords.winsByPilot.pilot_3)),
    pilot_4: Math.max(existingProfile?.winsByPilot.pilot_4 ?? 0, clampWin(localRecords.winsByPilot.pilot_4)),
  };

  const userDocRef = doc(db, USERS_COLLECTION, user.uid);
  const userPath = `${USERS_COLLECTION}/${user.uid}`;

  // Always check whether the remote profile already exists when existingProfile is null
  // so retries or previously partial writes safely run updateDoc instead of overwriting createdAt.
  let remoteProfile: PlayerCloudProfile | null = existingProfile;
  if (!remoteProfile) {
    try {
      remoteProfile = await fetchUserProfile(user.uid);
    } catch {
      remoteProfile = null;
    }
  }

  const finalBestLap = pickFasterTime(remoteProfile?.bestLapSec ?? 0, mergedBestLap);
  const finalBestRace = pickFasterTime(remoteProfile?.bestRaceSec ?? 0, mergedBestRace);
  const finalWins: Record<PilotId, number> = {
    pilot_1: Math.max(remoteProfile?.winsByPilot.pilot_1 ?? 0, mergedWins.pilot_1),
    pilot_2: Math.max(remoteProfile?.winsByPilot.pilot_2 ?? 0, mergedWins.pilot_2),
    pilot_3: Math.max(remoteProfile?.winsByPilot.pilot_3 ?? 0, mergedWins.pilot_3),
    pilot_4: Math.max(remoteProfile?.winsByPilot.pilot_4 ?? 0, mergedWins.pilot_4),
  };

  try {
    if (!remoteProfile) {
      await setDoc(userDocRef, {
        userId: user.uid,
        displayName,
        photoURL,
        bestLapSec: finalBestLap,
        bestRaceSec: finalBestRace,
        winsPilot1: finalWins.pilot_1,
        winsPilot2: finalWins.pilot_2,
        winsPilot3: finalWins.pilot_3,
        winsPilot4: finalWins.pilot_4,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userDocRef, {
        displayName,
        photoURL,
        bestLapSec: finalBestLap,
        bestRaceSec: finalBestRace,
        winsPilot1: finalWins.pilot_1,
        winsPilot2: finalWins.pilot_2,
        winsPilot3: finalWins.pilot_3,
        winsPilot4: finalWins.pilot_4,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      remoteProfile ? OperationType.UPDATE : OperationType.CREATE,
      userPath
    );
  }

  saveNickname(displayName);

  // If the player already has an official leaderboard entry, sync their updated name & photo too!
  const lapRef = doc(db, FASTEST_LAPS_COLLECTION, user.uid);
  try {
    const lapSnap = await getDoc(lapRef);
    if (lapSnap.exists()) {
      const ld = lapSnap.data();
      if (ld.userId === user.uid && (ld.nickname !== displayName || ld.photoURL !== photoURL)) {
        await updateDoc(lapRef, {
          nickname: displayName,
          nicknameKey: toNicknameKey(displayName),
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    // Non-fatal: the user profile is already saved; log silently if leaderboard sync fails
    console.warn('[Leaderboard] Could not sync display name to existing fastestLaps entry:', error);
  }

  return {
    userId: user.uid,
    displayName,
    photoURL,
    bestLapSec: finalBestLap,
    bestRaceSec: finalBestRace,
    winsByPilot: finalWins,
  };
}

export async function syncRaceOutcomeAndAutoPublish(
  input: AutoPublishRaceOutcomeInput
): Promise<AutoPublishRaceOutcomeResult> {
  const { user, profile, pilotId, pilotName, pilotColor, localRecords } = input;
  const displayName = sanitizeNickname(profile.displayName) || 'Piloto';
  const photoURL = sanitizePhotoUrl(user.photoURL || profile.photoURL);
  const lapSec = clampLapOrZero(input.bestLapSec);
  const raceSec = clampRaceOrZero(
    Math.max(input.raceTimeSec, lapSec > 0 ? lapSec : 0, MIN_VALID_RACE_SEC)
  );

  // 1. Always sync improved personal records & per-pilot wins to /users/{uid}
  const nextBestLap = pickFasterTime(
    pickFasterTime(profile.bestLapSec, clampLapOrZero(localRecords.bestLap)),
    lapSec
  );
  const nextBestRace = pickFasterTime(
    pickFasterTime(profile.bestRaceSec, clampRaceOrZero(localRecords.bestRace)),
    raceSec
  );
  const nextWins: Record<PilotId, number> = {
    pilot_1: Math.max(profile.winsByPilot.pilot_1, clampWin(localRecords.winsByPilot.pilot_1)),
    pilot_2: Math.max(profile.winsByPilot.pilot_2, clampWin(localRecords.winsByPilot.pilot_2)),
    pilot_3: Math.max(profile.winsByPilot.pilot_3, clampWin(localRecords.winsByPilot.pilot_3)),
    pilot_4: Math.max(profile.winsByPilot.pilot_4, clampWin(localRecords.winsByPilot.pilot_4)),
  };

  const userPath = `${USERS_COLLECTION}/${user.uid}`;
  try {
    await updateDoc(doc(db, USERS_COLLECTION, user.uid), {
      displayName,
      photoURL,
      bestLapSec: nextBestLap,
      bestRaceSec: nextBestRace,
      winsPilot1: nextWins.pilot_1,
      winsPilot2: nextWins.pilot_2,
      winsPilot3: nextWins.pilot_3,
      winsPilot4: nextWins.pilot_4,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  const updatedProfile: PlayerCloudProfile = {
    userId: user.uid,
    displayName,
    photoURL,
    bestLapSec: nextBestLap,
    bestRaceSec: nextBestRace,
    winsByPilot: nextWins,
  };

  // 2. Automatically publish to /fastestLaps/{uid} ONLY when beating previous personal best!
  if (lapSec <= 0) {
    return {
      updatedProfile,
      leaderboardStatus: 'invalid_lap',
      publishedLapSec: nextBestLap > 0 ? nextBestLap : null,
      previousBestLapSec: profile.bestLapSec > 0 ? profile.bestLapSec : null,
    };
  }

  const lapDocRef = doc(db, FASTEST_LAPS_COLLECTION, user.uid);
  const lapPath = `${FASTEST_LAPS_COLLECTION}/${user.uid}`;
  let existingLapSec: number | null = null;
  let existingHasOwner = false;

  try {
    const existingSnap = await getDoc(lapDocRef);
    if (existingSnap.exists()) {
      const ed = existingSnap.data();
      if (typeof ed.bestLapSec === 'number' && Number.isFinite(ed.bestLapSec)) {
        existingLapSec = ed.bestLapSec;
      }
      existingHasOwner = ed.userId === user.uid;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, lapPath);
  }

  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(pilotColor) ? pilotColor : '#FACC15';
  const safePilotName = pilotName.trim().slice(0, 24) || 'Piloto';
  const safeRaceSec = Number(Math.max(raceSec, lapSec, MIN_VALID_RACE_SEC).toFixed(3));

  if (existingLapSec === null) {
    try {
      await setDoc(lapDocRef, {
        userId: user.uid,
        nickname: displayName,
        nicknameKey: toNicknameKey(displayName),
        photoURL,
        pilotId,
        pilotName: safePilotName,
        pilotColor: safeColor,
        bestLapSec: lapSec,
        raceTimeSec: safeRaceSec,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, lapPath);
    }
    return {
      updatedProfile,
      leaderboardStatus: 'new_record',
      publishedLapSec: lapSec,
      previousBestLapSec: null,
    };
  }

  if (existingHasOwner && lapSec < existingLapSec - 0.0005) {
    try {
      await updateDoc(lapDocRef, {
        nickname: displayName,
        nicknameKey: toNicknameKey(displayName),
        photoURL,
        pilotId,
        pilotName: safePilotName,
        pilotColor: safeColor,
        bestLapSec: lapSec,
        raceTimeSec: safeRaceSec,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, lapPath);
    }
    return {
      updatedProfile,
      leaderboardStatus: 'new_record',
      publishedLapSec: lapSec,
      previousBestLapSec: existingLapSec,
    };
  }

  return {
    updatedProfile,
    leaderboardStatus: 'kept_previous',
    publishedLapSec: existingLapSec,
    previousBestLapSec: existingLapSec,
  };
}

function parseSnapshotToTopEntries(
  snapshot: QuerySnapshot<DocumentData>,
  maxUnique = 10
): FastestLapEntry[] {
  const seenKeys = new Set<string>();
  const top: FastestLapEntry[] = [];

  for (const docSnap of snapshot.docs) {
    const d = docSnap.data();
    if (
      typeof d.nickname !== 'string' ||
      typeof d.nicknameKey !== 'string' ||
      typeof d.pilotId !== 'string' ||
      typeof d.pilotName !== 'string' ||
      typeof d.pilotColor !== 'string' ||
      typeof d.bestLapSec !== 'number' ||
      !Number.isFinite(d.bestLapSec)
    ) {
      continue;
    }
    const uid = typeof d.userId === 'string' && d.userId.length > 0 ? d.userId : '';
    const dedupeKey = uid ? `u:${uid}` : `n:${d.nicknameKey}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const createdAtMs =
      d.updatedAt && typeof d.updatedAt.toMillis === 'function'
        ? d.updatedAt.toMillis()
        : d.createdAt && typeof d.createdAt.toMillis === 'function'
          ? d.createdAt.toMillis()
          : Date.now();

    top.push({
      id: docSnap.id,
      userId: uid,
      nickname: d.nickname,
      nicknameKey: d.nicknameKey,
      photoURL: sanitizePhotoUrl(typeof d.photoURL === 'string' ? d.photoURL : ''),
      pilotId: d.pilotId as PilotId,
      pilotName: d.pilotName,
      pilotColor: d.pilotColor,
      bestLapSec: d.bestLapSec,
      raceTimeSec: typeof d.raceTimeSec === 'number' ? d.raceTimeSec : d.bestLapSec * 3,
      createdAtMs,
    });
    if (top.length >= maxUnique) break;
  }

  return top;
}

function buildTopLapsQuery() {
  return query(
    collection(db, FASTEST_LAPS_COLLECTION),
    where('bestLapSec', '>=', MIN_VALID_LAP_SEC),
    where('bestLapSec', '<=', MAX_VALID_LAP_SEC),
    orderBy('bestLapSec', 'asc'),
    limit(60)
  );
}

export function subscribeTopFastestLaps(
  onUpdate: (entries: FastestLapEntry[]) => void,
  onError?: (friendlyMessage: string) => void,
  maxUnique = 10
): () => void {
  if (!auth.currentUser) {
    onUpdate([]);
    return () => {};
  }
  const q = buildTopLapsQuery();
  return onSnapshot(
    q,
    (snapshot) => {
      onUpdate(parseSnapshotToTopEntries(snapshot, maxUnique));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, FASTEST_LAPS_COLLECTION);
      } catch {
        onError?.('Não foi possível sincronizar o ranking online agora.');
      }
    }
  );
}
