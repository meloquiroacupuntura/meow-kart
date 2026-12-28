import { MAX_VALID_LAP_SEC, MIN_VALID_LAP_SEC, type FastestLapEntry } from './leaderboardService';
import type { TrackId } from './types';

/** Ranking guardado neste aparelho: funciona sem conta e sem internet. */
const STORAGE_KEY = 'meow_kart_local_laps_v1';
const keyFor = (track: TrackId): string => (track === 'vale' ? STORAGE_KEY : `${STORAGE_KEY}_${track}`);
const MAX_ENTRIES = 10;

export function loadLocalLaps(track: TrackId): FastestLapEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyFor(track)) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is FastestLapEntry =>
          typeof e?.id === 'string' &&
          typeof e.nickname === 'string' &&
          typeof e.pilotName === 'string' &&
          Number.isFinite(e.bestLapSec)
      )
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function addLocalLap(
  track: TrackId,
  lap: Pick<FastestLapEntry, 'nickname' | 'pilotId' | 'pilotName' | 'pilotColor' | 'bestLapSec' | 'raceTimeSec'>
): FastestLapEntry[] {
  const current = loadLocalLaps(track);
  if (!(lap.bestLapSec >= MIN_VALID_LAP_SEC && lap.bestLapSec <= MAX_VALID_LAP_SEC)) return current;
  const now = Date.now();
  const next = [
    ...current,
    { ...lap, id: `local_${now}`, userId: '', nicknameKey: '', photoURL: '', createdAtMs: now },
  ]
    .sort((a, b) => a.bestLapSec - b.bestLapSec)
    .slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(keyFor(track), JSON.stringify(next));
  } catch {
    // Sem espaço ou modo privado: o ranking vale só para esta sessão
  }
  return next;
}
