import { loadPreferredTrack, trackName } from './game/trackCatalog';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Globe,
  Home,
  Keyboard,
  Play,
  RotateCcw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trophy,
  User as UserIcon,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AdrenalineMicroHud,
  AlertCatBanner,
  CartoonStatBar,
  CatAvatar,
  CatItemHudSlot,
  CompactTouchSpeedBadge,
  CountdownGoOverlay,
  FpsCatPill,
  FullscreenCatButton,
  LapBadge,
  LiveStandingsTower,
  MuteIcon,
  PawMenuButton,
  PawStartRaceButton,
  PortraitRotateHint,
  PositionBadge,
  RoundCatButton,
  SelectCatDock,
  SelectTitleCatPlaque,
  SleepingCatPauseTopper,
  SpeedLinesOverlay,
  SpeedometerNitroHud,
  TimerCatBadge,
  TouchPauseButton,
  VictoryStarsBadge,
  VictorySummaryStrip,
  VirtualTouchControls,
  WaterSplashOverlay,
  WeatherBadge,
} from './components/HudKit';
import { FastestLapLeaderboardPanel } from './components/FastestLapLeaderboardPanel';
import { GoogleGateModal } from './components/GoogleGateModal';
import { Minimap } from './components/Minimap';
import { TitleScreen } from './components/TitleScreen';
import { hazardsOfTrack, TrackHazardToggles } from './components/TrackHazardToggles';
import { TrackPicker } from './components/TrackPicker';
import {
  DEFAULT_HUD_DISPLAY_PREFS,
  SettingsPanel,
  type HudDisplayPrefs,
  type SettingsTab,
} from './components/SettingsPanel';
import { signInWithGoogle, signOutUser, subscribeAuth } from './firebase';
import { PLAYABLE_CHARACTERS } from './game/characters';
import { detectMobileOrTablet } from './game/engineWatchdog';
import { MeowGrandPrixEngine, type AssetLoadingState } from './game/gameEngine';
import { preloadAllGamePacks } from './game/glbQueue';
import {
  createOrUpdateUserProfile,
  fetchUserProfile,
  loadSavedNickname,
  MAX_VALID_LAP_SEC,
  MIN_VALID_LAP_SEC,
  profileToPersistedRecords,
  sanitizeNickname,
  sanitizePhotoUrl,
  saveNickname,
  subscribeTopFastestLaps,
  syncRaceOutcomeAndAutoPublish,
  type FastestLapEntry,
  type PlayerCloudProfile,
} from './game/leaderboardService';
import { addLocalLap, loadLocalLaps } from './game/localRanking';
import type {
  BotDifficulty,
  EngineHealthSnapshot,
  HudSnapshot,
  KartInput,
  PerformanceMode,
} from './game/types';

const VIRTUAL_CONTROLS_STORAGE_KEY = 'meow_virtual_controls_pc_v1';
const HUD_DISPLAY_PREFS_STORAGE_KEY = 'meow_hud_display_prefs_v1';
const GUEST_STORAGE_KEY = 'meow_kart_guest_v1';

function loadGuestPref(): boolean {
  try {
    return localStorage.getItem(GUEST_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function detectTouchDevice(): boolean {
  return detectMobileOrTablet();
}

function readViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1280, height: 720 };
  return {
    width: window.visualViewport?.width ?? window.innerWidth,
    height: window.visualViewport?.height ?? window.innerHeight,
  };
}

function loadPcVirtualControlsPref(): boolean {
  try {
    return localStorage.getItem(VIRTUAL_CONTROLS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function loadHudDisplayPrefs(): HudDisplayPrefs {
  try {
    const raw = localStorage.getItem(HUD_DISPLAY_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HUD_DISPLAY_PREFS };
    const parsed = JSON.parse(raw) as Partial<HudDisplayPrefs>;
    return {
      showMinimap: typeof parsed.showMinimap === 'boolean' ? parsed.showMinimap : true,
      showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : true,
      showSpeedLines: typeof parsed.showSpeedLines === 'boolean' ? parsed.showSpeedLines : true,
    };
  } catch {
    return { ...DEFAULT_HUD_DISPLAY_PREFS };
  }
}

function formatTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MeowGrandPrixEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [modeTab, setModeTab] = useState<'solo' | 'online'>('solo');
  const [pauseTab, setPauseTab] = useState<'game' | 'settings' | 'health'>('game');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('visual');
  const [healthSnapshot, setHealthSnapshot] = useState<EngineHealthSnapshot | null>(null);
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [controlsModalTab, setControlsModalTab] = useState<'pc' | 'gamepad' | 'touch'>('pc');
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const [previewingBrightness, setPreviewingBrightness] = useState(false);
  const [trackOptionsOpen, setTrackOptionsOpen] = useState(false);
  const [hudPrefs, setHudPrefs] = useState<HudDisplayPrefs>(() => loadHudDisplayPrefs());
  const [nickname, setNickname] = useState<string>(() => loadSavedNickname());
  const [roomCodeInput, setRoomCodeInput] = useState('MEOW-1');
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectTouchDevice());
  const [pcVirtualControlsEnabled, setPcVirtualControlsEnabled] = useState<boolean>(() =>
    loadPcVirtualControlsPref()
  );
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => readViewportSize());
  const [portraitHintDismissed, setPortraitHintDismissed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Google Auth & Cloud Profile state (Firebase Auth + Firestore /users/{uid})
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [cloudProfile, setCloudProfile] = useState<PlayerCloudProfile | null>(null);
  const cloudProfileRef = useRef<PlayerCloudProfile | null>(null);
  const [needsNameSetup, setNeedsNameSetup] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  // Online Fastest-Lap Leaderboard state (Firestore, automatic sync on finish)
  const [topLaps, setTopLaps] = useState<FastestLapEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [menuRankingOpen, setMenuRankingOpen] = useState(false);
  const [victoryRankingOpen, setVictoryRankingOpen] = useState(false);
  const [autoSyncState, setAutoSyncState] = useState<
    'idle' | 'syncing' | 'new_record' | 'kept_previous' | 'invalid_lap' | 'error'
  >('idle');
  const [autoSyncPublishedLap, setAutoSyncPublishedLap] = useState<number | null>(null);
  const [autoSyncError, setAutoSyncError] = useState<string | null>(null);
  const [autoSyncRetryNonce, setAutoSyncRetryNonce] = useState(0);
  const lastAutoSyncedKeyRef = useRef<string | null>(null);
  const [assetLoading, setAssetLoading] = useState<AssetLoadingState>({
    progress: 0,
    stageLabel: 'Baixando pilotos e pista 3D...',
    ready: false,
    error: null,
  });
  const [dismissedRoomCode, setDismissedRoomCode] = useState<string | null>(null);

  // Tela inicial (load + menu) -> escolha Google/visitante -> seleção de piloto
  const [entered, setEntered] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [isGuest, setIsGuest] = useState<boolean>(() => loadGuestPref());
  const [localLaps, setLocalLaps] = useState<FastestLapEntry[]>([]);
  const lastLocalLapKeyRef = useRef<string | null>(null);
  const hasIdentity = isGuest || (authReady && authUser !== null && !needsNameSetup);
  const isGateActive = !entered || !hasIdentity;
  const showIdentityGate = (entered && !hasIdentity) || accountOpen;

  const changeGuest = useCallback((guest: boolean) => {
    setIsGuest(guest);
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, guest ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handlePlay = useCallback(() => {
    engineRef.current?.unlockAudio();
    setMenuSettingsOpen(false);
    setMenuRankingOpen(false);
    setEntered(true);
  }, []);

  /** Sala escolhida na tela inicial; entra nela assim que o jogador passa pela identificação. */
  const pendingRoomRef = useRef<string | null>(null);

  const handlePlayAsGuest = useCallback(() => {
    engineRef.current?.unlockAudio();
    changeGuest(true);
    setAuthError(null);
    setAccountOpen(false);
    setEntered(true);
  }, [changeGuest]);

  const closeIdentityGate = useCallback(() => {
    pendingRoomRef.current = null;
    setAccountOpen(false);
    setEntered(false);
    setAuthError(null);
  }, []);
  const showVirtualControls = isTouchDevice || pcVirtualControlsEnabled;
  const isPortraitPhone = isTouchDevice && viewport.height > viewport.width && viewport.width <= 540;
  const isShortLandscape = viewport.height <= 470 && viewport.width > viewport.height;
  const canFullscreen =
    typeof document !== 'undefined' && typeof document.documentElement?.requestFullscreen === 'function';

  // Detect hybrid touch devices on the very first real touch interaction
  useEffect(() => {
    if (isTouchDevice) return;
    const onFirstTouch = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        setIsTouchDevice(true);
      }
    };
    window.addEventListener('pointerdown', onFirstTouch, { passive: true });
    return () => window.removeEventListener('pointerdown', onFirstTouch);
  }, [isTouchDevice]);

  // Track viewport size & orientation changes for responsive phone/tablet HUD scaling
  useEffect(() => {
    const syncViewport = () => setViewport(readViewportSize());
    const onOrientation = () => {
      syncViewport();
      window.setTimeout(syncViewport, 180);
    };
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', onOrientation);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', onOrientation);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  // Track fullscreen state for optional mobile fullscreen button
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!canFullscreen) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }, [canFullscreen]);

  const togglePcVirtualControls = useCallback(() => {
    if (isTouchDevice) return;
    setPcVirtualControlsEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(VIRTUAL_CONTROLS_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (!next) {
        const eng = engineRef.current;
        eng?.setTouchSteer(0);
        eng?.setTouchControl('accelerate', false);
        eng?.setTouchControl('brake', false);
        eng?.setTouchControl('drift', false);
        eng?.setTouchControl('nitro', false);
      }
      return next;
    });
  }, [isTouchDevice]);

  const handleHudPrefChange = useCallback((key: keyof HudDisplayPrefs, val: boolean) => {
    setHudPrefs((prev) => {
      const next = { ...prev, [key]: val };
      try {
        localStorage.setItem(HUD_DISPLAY_PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handlePerformanceModeChange = useCallback((mode: PerformanceMode) => {
    const updated = engineRef.current?.setPerformanceMode(mode);
    if (updated) setHealthSnapshot(updated);
  }, []);

  const handleResetAllSettings = useCallback(() => {
    engineRef.current?.resetDisplayAndHandlingPrefs();
    const updated = engineRef.current?.getHealthSnapshot();
    if (updated) setHealthSnapshot(updated);
    setHudPrefs({ ...DEFAULT_HUD_DISPLAY_PREFS });
    try {
      localStorage.setItem(HUD_DISPLAY_PREFS_STORAGE_KEY, JSON.stringify(DEFAULT_HUD_DISPLAY_PREFS));
    } catch {
      // ignore storage errors
    }
    if (!isTouchDevice) {
      setPcVirtualControlsEnabled(false);
      try {
        localStorage.setItem(VIRTUAL_CONTROLS_STORAGE_KEY, '0');
      } catch {
        // ignore storage errors
      }
      const eng = engineRef.current;
      eng?.setTouchSteer(0);
      eng?.setTouchControl('accelerate', false);
      eng?.setTouchControl('brake', false);
      eng?.setTouchControl('drift', false);
      eng?.setTouchControl('nitro', false);
    }
  }, [isTouchDevice]);

  const handleTouchSteer = useCallback((value: number) => {
    engineRef.current?.setTouchSteer(value);
  }, []);

  const handleTouchControl = useCallback((control: keyof KartInput, active: boolean) => {
    engineRef.current?.setTouchControl(control, active);
  }, []);

  const speedSubscribersRef = useRef<Set<(speed: number, isLit: boolean, boostIntensity?: number) => void>>(new Set());
  const boostSubscribersRef = useRef<Set<(intensity: number) => void>>(new Set());
  const waterSplashSubscribersRef = useRef<Set<(intensity: number) => void>>(new Set());

  useEffect(() => {
    // Start parallel 2-pack 3D preloading IMMEDIATELY on page boot (even during Login Gate!)
    void preloadAllGamePacks();

    const container = mountRef.current;
    if (!container) return;
    let engine: MeowGrandPrixEngine | null = null;
    let cancelled = false;
    let rafId = 0;
    let timerId = 0;

    // Yield one paint so the login / loading screen appears immediately before WebGL/track setup runs
    rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        try {
          engine = new MeowGrandPrixEngine(container, (snapshot) => {
            setHud(snapshot);
          }, loadPreferredTrack());
          engine.setSpeedListener((speedKmh, isLit, boostIntensity) => {
            speedSubscribersRef.current.forEach((cb) => cb(speedKmh, isLit, boostIntensity));
            boostSubscribersRef.current.forEach((cb) => cb(boostIntensity));
          });
          engine.setWaterSplashListener((intensity) => {
            waterSplashSubscribersRef.current.forEach((cb) => cb(intensity));
          });
          engine.setLoadingProgressListener((state) => {
            setAssetLoading(state);
          });
          engineRef.current = engine;
          // Só em desenvolvimento: permite medir o desempenho pelo console
          if (import.meta.env.DEV) (window as unknown as { __meow?: unknown }).__meow = engine;
          if (cloudProfileRef.current) {
            engine.setNickname(cloudProfileRef.current.displayName);
            engine.applyCloudRecords(profileToPersistedRecords(cloudProfileRef.current));
          }
          // Stream & mount pilots + 3D map immediately in background even while user is on the Login Gate!
          engine.beginAssetStreaming();
          // Conecta já ao abrir a aba: toda sala nova aparece para quem está na tela inicial
          engine.connectOnline();
          setInitError(null);
        } catch (err) {
          console.error('[MeowKart] Failed to initialize WebGL engine:', err);
          setInitError('Não foi possível iniciar o gráfico 3D neste navegador. Tente recarregar a página.');
        }
      }, 0);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      if (engine) {
        engine.setSpeedListener(null);
        engine.setWaterSplashListener(null);
        engine.setLoadingProgressListener(null);
        engine.dispose();
      }
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isGateActive) {
      engineRef.current?.beginAssetStreaming();
      if (pendingRoomRef.current) {
        setModeTab('online');
        engineRef.current?.joinOnlineRoom(pendingRoomRef.current, sanitizeNickname(nickname) || 'Piloto');
        pendingRoomRef.current = null;
      }
    }
  }, [isGateActive]);

  useEffect(() => {
    if (!hud?.paused || pauseTab !== 'health') return;
    const refresh = () => {
      const snap = engineRef.current?.getHealthSnapshot();
      if (snap) setHealthSnapshot(snap);
    };
    refresh();
    const timer = window.setInterval(refresh, 600);
    return () => window.clearInterval(timer);
  }, [hud?.paused, pauseTab]);

  // Subscribe to Firebase Google Auth state and sync player profile from Firestore
  useEffect(() => {
    let active = true;
    const unsub = subscribeAuth((user) => {
      if (!active) return;
      if (!user) {
        cloudProfileRef.current = null;
        setAuthUser(null);
        setCloudProfile(null);
        setNeedsNameSetup(false);
        setProfileModalOpen(false);
        setTopLaps([]);
        setLeaderboardLoading(false);
        setLeaderboardError(null);
        setAuthReady(true);
        return;
      }

      setAuthUser(user);
      setAuthError(null);

      void fetchUserProfile(user.uid)
        .then((profile) => {
          if (!active) return;
          if (profile) {
            cloudProfileRef.current = profile;
            changeGuest(false);
            setAccountOpen(false);
            setCloudProfile(profile);
            setNeedsNameSetup(false);
            setNickname(profile.displayName);
            saveNickname(profile.displayName);
            engineRef.current?.setNickname(profile.displayName);
            engineRef.current?.applyCloudRecords(profileToPersistedRecords(profile));
          } else {
            cloudProfileRef.current = null;
            setCloudProfile(null);
            setNeedsNameSetup(true);
            const suggested = sanitizeNickname(user.displayName || loadSavedNickname() || '');
            setNickname(suggested);
          }
          setAuthReady(true);
        })
        .catch(() => {
          if (!active) return;
          cloudProfileRef.current = null;
          setCloudProfile(null);
          setNeedsNameSetup(true);
          const suggested = sanitizeNickname(user.displayName || loadSavedNickname() || '');
          setNickname(suggested);
          setAuthError('Não foi possível carregar seu perfil na nuvem. Confirme seu nome para tentar novamente.');
          setAuthReady(true);
        });
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Subscribe to live Top 10 online fastest-lap records only while signed in with Google
  useEffect(() => {
    if (!authUser) {
      setTopLaps([]);
      setLeaderboardLoading(false);
      setLeaderboardError(null);
      return;
    }
    setLeaderboardLoading(true);
    const unsub = subscribeTopFastestLaps(
      (entries) => {
        setTopLaps(entries);
        setLeaderboardLoading(false);
        setLeaderboardError(null);
      },
      (friendlyError) => {
        setLeaderboardLoading(false);
        setLeaderboardError(friendlyError);
      },
      10
    );
    return unsub;
  }, [authUser?.uid]);

  // Reset per-race automatic ranking sync whenever leaving the finish screen
  useEffect(() => {
    if (hud?.phase !== 'select') {
      setMenuSettingsOpen(false);
    }
    if (hud?.phase !== 'finished') {
      lastAutoSyncedKeyRef.current = null;
      setAutoSyncState('idle');
      setAutoSyncPublishedLap(null);
      setAutoSyncError(null);
      setVictoryRankingOpen(false);
    } else {
      setMenuRankingOpen(false);
    }
  }, [hud?.phase]);

  // Always release live-preview brightness overlay on pointerup / blur / unpause
  useEffect(() => {
    if (!previewingBrightness) return;
    const endPreview = () => setPreviewingBrightness(false);
    window.addEventListener('pointerup', endPreview);
    window.addEventListener('pointercancel', endPreview);
    window.addEventListener('blur', endPreview);
    return () => {
      window.removeEventListener('pointerup', endPreview);
      window.removeEventListener('pointercancel', endPreview);
      window.removeEventListener('blur', endPreview);
    };
  }, [previewingBrightness]);

  useEffect(() => {
    if (!hud?.paused) setPreviewingBrightness(false);
  }, [hud?.paused]);

  const handleSignInGoogle = useCallback(() => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    void signInWithGoogle()
      .catch((err: unknown) => {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setAuthError('Login cancelado. Clique novamente para entrar com sua conta Google.');
        } else if (code === 'auth/popup-blocked') {
          setAuthError('O navegador bloqueou a janela do Google. Permita pop-ups e tente novamente.');
        } else if (code === 'auth/unauthorized-domain') {
          setAuthError(
            `O Firebase do jogo ainda não aceita login em "${window.location.hostname}". O dono do projeto precisa incluir esse endereço em Authentication > Settings > Authorized domains. Enquanto isso, jogue como visitante.`
          );
        } else if (code === 'auth/network-request-failed') {
          setAuthError('Sem conexão com o Google. Verifique a internet ou jogue como visitante.');
        } else {
          setAuthError(`O Google recusou o login (${code || 'erro desconhecido'}). Tente de novo ou jogue como visitante.`);
        }
      })
      .finally(() => {
        setAuthBusy(false);
      });
  }, [authBusy]);

  const handleSignOut = useCallback(() => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    void signOutUser()
      .catch(() => {
        setAuthError('Erro ao sair da conta. Tente novamente.');
      })
      .finally(() => {
        setAuthBusy(false);
      });
  }, [authBusy]);

  const handleSaveProfileName = useCallback(
    async (displayName: string) => {
      if (!authUser) throw new Error('Faça login com o Google primeiro.');
      const localRecords = engineRef.current?.getPersistedRecords() ?? {
        bestLap: null,
        bestRace: null,
        winsByPilot: { pilot_1: 0, pilot_2: 0, pilot_3: 0, pilot_4: 0 },
      };
      const saved = await createOrUpdateUserProfile(
        authUser,
        displayName,
        localRecords,
        cloudProfileRef.current
      );
      cloudProfileRef.current = saved;
      changeGuest(false);
      setAccountOpen(false);
      setCloudProfile(saved);
      setNickname(saved.displayName);
      setNeedsNameSetup(false);
      engineRef.current?.setNickname(saved.displayName);
      engineRef.current?.applyCloudRecords(profileToPersistedRecords(saved));
    },
    [authUser]
  );

  const handleNicknameChange = useCallback((raw: string) => {
    setNickname(raw);
    const clean = saveNickname(raw);
    engineRef.current?.setNickname(clean || 'Piloto');
  }, []);

  const openOnlineTab = () => {
    setModeTab('online');
    engineRef.current?.connectOnline();
  };

  const isHost = Boolean(hud?.onlineRoom && hud.onlineRoom.hostId === hud.onlineSelfId);

  // O item sai da esquerda em tela estreita (abaixo dos botões) e em tela baixa (ao lado deles).
  const isNarrow = viewport.width < 640;
  const itemSlot = hud && (
    <CatItemHudSlot
      heldItem={hud.heldItem}
      rouletteItem={hud.rouletteItem}
      rouletteActive={hud.rouletteActive}
      shieldActive={hud.shieldActive}
      shieldRemaining={hud.shieldRemaining}
      onUseItem={() => engineRef.current?.triggerUseItem()}
      touch={showVirtualControls}
      compact={isShortLandscape}
    />
  );

  const selectedPilotIdx = Math.max(
    0,
    PLAYABLE_CHARACTERS.findIndex((p) => p.id === (hud?.selectedPilotId ?? PLAYABLE_CHARACTERS[0].id))
  );
  const activePilot = PLAYABLE_CHARACTERS[selectedPilotIdx] ?? PLAYABLE_CHARACTERS[0];
  const activePilotNumColor =
    selectedPilotIdx === 0
      ? '#FDBA74'
      : selectedPilotIdx === 1
        ? '#7DD3FC'
        : selectedPilotIdx === 2
          ? '#34D399'
          : '#C4B5FD';

  const stepPilot = useCallback(
    (delta: number) => {
      const total = PLAYABLE_CHARACTERS.length;
      const nextIdx = (selectedPilotIdx + delta + total) % total;
      const nextPilot = PLAYABLE_CHARACTERS[nextIdx];
      if (nextPilot) {
        engineRef.current?.selectPilot(nextPilot.id);
      }
    },
    [selectedPilotIdx]
  );

  // Automatically sync race results & publish to Online Ranking when beating personal record (Solo + Online!)
  useEffect(() => {
    // O ranking na nuvem é só da pista 1; o deserto tem ranking neste aparelho
    if (hud?.phase !== 'finished' || hud.trackId !== 'vale' || !authUser || !cloudProfile) return;
    const raceKey = `${hud.raceTime.toFixed(3)}_${hud.bestLapTime?.toFixed(3) ?? 'none'}_${hud.selectedPilotId}_${autoSyncRetryNonce}`;
    if (lastAutoSyncedKeyRef.current === raceKey) return;
    lastAutoSyncedKeyRef.current = raceKey;

    let cancelled = false;
    setAutoSyncState('syncing');
    setAutoSyncError(null);

    const localRecords = engineRef.current?.getPersistedRecords() ?? {
      bestLap: hud.savedBestLap,
      bestRace: hud.savedBestRace,
      winsByPilot: { pilot_1: 0, pilot_2: 0, pilot_3: 0, pilot_4: 0 },
    };

    void syncRaceOutcomeAndAutoPublish({
      user: authUser,
      profile: cloudProfile,
      pilotId: activePilot.id,
      pilotName: activePilot.name,
      pilotColor: activePilot.primaryColor,
      bestLapSec: hud.bestLapTime,
      raceTimeSec: hud.raceTime,
      localRecords,
    })
      .then((res) => {
        if (cancelled) return;
        cloudProfileRef.current = res.updatedProfile;
        setCloudProfile(res.updatedProfile);
        engineRef.current?.applyCloudRecords(profileToPersistedRecords(res.updatedProfile));
        setAutoSyncPublishedLap(res.publishedLapSec);
        setAutoSyncState(res.leaderboardStatus);
      })
      .catch(() => {
        if (cancelled) return;
        setAutoSyncState('error');
        setAutoSyncError('Não foi possível sincronizar o ranking agora.');
      });

    return () => {
      cancelled = true;
    };
  }, [
    hud?.phase,
    hud?.raceTime,
    hud?.bestLapTime,
    hud?.selectedPilotId,
    hud?.savedBestLap,
    hud?.savedBestRace,
    authUser,
    cloudProfile,
    activePilot.id,
    activePilot.name,
    activePilot.primaryColor,
    autoSyncRetryNonce,
  ]);

  // Guarda a melhor volta de cada corrida no ranking deste aparelho (com ou sem conta)
  useEffect(() => {
    if (hud?.phase !== 'finished') {
      lastLocalLapKeyRef.current = null;
      return;
    }
    if (hud.bestLapTime === null || lastLocalLapKeyRef.current !== null) return;
    lastLocalLapKeyRef.current = String(hud.raceTime);
    setLocalLaps(
      addLocalLap(hud.trackId, {
        nickname: cloudProfile?.displayName || sanitizeNickname(nickname) || 'Visitante',
        pilotId: activePilot.id,
        pilotName: activePilot.name,
        pilotColor: activePilot.primaryColor,
        bestLapSec: hud.bestLapTime,
        raceTimeSec: hud.raceTime,
      })
    );
  }, [hud?.phase, hud?.bestLapTime, hud?.raceTime, cloudProfile, nickname, activePilot]);

  const trackId = hud?.trackId ?? null;
  useEffect(() => {
    if (trackId) setLocalLaps(loadLocalLaps(trackId));
  }, [trackId]);

  const showLocalRanking = !authUser || trackId === 'deserto';
  const rankingEntries = showLocalRanking ? localLaps : topLaps;

  useEffect(() => {
    if (hud?.phase !== 'select') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && controlsModalOpen) {
        setControlsModalOpen(false);
        return;
      }
      if (isGateActive || profileModalOpen || controlsModalOpen || menuRankingOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        stepPilot(-1);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        stepPilot(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud?.phase, isGateActive, profileModalOpen, controlsModalOpen, menuRankingOpen, stepPilot]);

  const subscribeSpeed = useCallback((cb: (speed: number, isLit: boolean, boostIntensity?: number) => void) => {
    speedSubscribersRef.current.add(cb);
    return () => {
      speedSubscribersRef.current.delete(cb);
    };
  }, []);

  const subscribeBoost = useCallback((cb: (intensity: number) => void) => {
    boostSubscribersRef.current.add(cb);
    return () => {
      boostSubscribersRef.current.delete(cb);
    };
  }, []);

  const subscribeWaterSplash = useCallback((cb: (intensity: number) => void) => {
    waterSplashSubscribersRef.current.add(cb);
    return () => {
      waterSplashSubscribersRef.current.delete(cb);
    };
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B1836]">
      {/* Dedicated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full" />

      {!initError && (!entered || !hasIdentity) && (
        <TitleScreen
          progress={assetLoading.progress}
          stageLabel={assetLoading.stageLabel}
          ready={Boolean(hud) && assetLoading.ready}
          error={assetLoading.error}
          playerLabel={cloudProfile?.displayName || 'Minha conta'}
          signedIn={Boolean(authUser && cloudProfile)}
          onPlay={handlePlay}
          onSettings={() => {
            setMenuRankingOpen(false);
            setMenuSettingsOpen((prev) => !prev);
          }}
          onRanking={() => {
            setMenuSettingsOpen(false);
            setMenuRankingOpen(true);
          }}
          onAccount={() => (cloudProfile ? setProfileModalOpen(true) : setAccountOpen(true))}
          onRetry={() => engineRef.current?.retryAssetStreaming()}
          room={hud?.publicRooms?.find((r) => r.phase === 'lobby' && r.playerCount < r.maxPlayers) ?? null}
          onJoinRoom={(code) => {
            pendingRoomRef.current = code;
            handlePlay();
          }}
        />
      )}

      {!hud && !initError && !isGateActive && (
        <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#0B1836] text-center p-6">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-full border-4 border-sky-400/25 border-t-[#FACC15] animate-spin motion-reduce:animate-none" />
            <div>
              <h1 className="font-display font-extrabold text-3xl text-white tracking-tight">Meow Kart</h1>
              <p className="text-sm font-semibold text-sky-200/80 mt-1">Preparando motor 3D...</p>
            </div>
          </div>
        </div>
      )}

      {/* Conditional Quick Loading Bar: ONLY shown after login if 3D packs/models are still finishing */}
      {hud && !initError && !isGateActive && !assetLoading.ready && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-40 flex items-center justify-center bg-[#0B1836]/75 backdrop-blur-md p-6 transition-opacity duration-200"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0F172A]/92 p-6 shadow-2xl">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display font-extrabold text-xl text-white tracking-tight">
                Meow Kart
              </h2>
              <span className="font-display font-extrabold text-lg text-[#FACC15] tabular-nums">
                {Math.max(1, Math.min(100, assetLoading.progress))}%
              </span>
            </div>

            <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#FACC15] to-[#F59E0B] transition-transform duration-150 ease-out motion-reduce:transition-none"
                style={{ transform: `scaleX(${Math.max(0.03, Math.min(1, assetLoading.progress / 100))})` }}
              />
            </div>

            <p className="mt-3 text-sm font-medium text-sky-100/85">
              {assetLoading.error ? assetLoading.error : assetLoading.stageLabel}
            </p>

            {assetLoading.error && (
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => engineRef.current?.retryAssetStreaming()}
                  className="rounded-xl bg-[#FACC15] hover:bg-[#FDE047] px-4 py-2 text-sm font-display font-extrabold text-[#0F172A] transition-colors cursor-pointer"
                >
                  Tentar novamente
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {initError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0B1836] p-6 text-center">
          <div className="max-w-md rounded-2xl border border-white/20 bg-[#13254D] p-6 shadow-2xl">
            <h2 className="text-xl font-extrabold text-white mb-2">Meow Kart</h2>
            <p className="text-sm text-sky-100 mb-4">{initError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#FACC15] px-5 py-2.5 text-sm font-extrabold text-[#0F172A] hover:bg-[#FDE047] transition cursor-pointer"
            >
              Recarregar
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          PRE-RACE: THEMED CAT-KART CHARACTER SELECT & ONLINE / SOLO DOCK
      ────────────────────────────────────────────────────────────────── */}
      {hud && hud.phase === 'select' && !isGateActive && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between safe-hud-pad">
          {/* Top bar: Cat-Ear Title Plaque + Google Profile Chip + Ranking + Controles + Mute */}
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2 sm:gap-3">
              <div className={`shrink-0 ${isShortLandscape ? 'origin-top-left scale-[0.82]' : ''}`}>
                <SelectTitleCatPlaque />
              </div>

              <div className="pointer-events-auto flex max-sm:flex-wrap items-center justify-end gap-1.5 sm:gap-2 pt-2 sm:shrink-0">
                {hud.gamepadName && hud.ps5Enabled && (
                  <div className="hidden lg:flex bg-[#1B283A]/95 border-[2.5px] border-[#0F172A] text-[#7DD3FC] rounded-full px-3.5 py-2 text-xs font-display font-bold items-center gap-2 shadow-[0_4px_0_rgba(10,14,24,0.8)]">
                    <Gamepad2 className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap">{hud.gamepadName}</span>
                  </div>
                )}

                {cloudProfile && (
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    title="Seu perfil Google sincronizado"
                    className="bg-[#1B283A]/95 hover:bg-[#25364D] active:translate-y-0.5 text-white border-[2.5px] border-[#0F172A] rounded-full pl-1.5 pr-2.5 sm:pr-3 py-1 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-[0_4px_0_#0F172A] active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer max-w-[140px] sm:max-w-[180px]"
                  >
                    {cloudProfile.photoURL ? (
                      <img
                        src={cloudProfile.photoURL}
                        alt={cloudProfile.displayName}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full border border-[#FACC15] object-cover shrink-0 bg-[#0F172A]"
                      />
                    ) : (
                      <span className="w-6 h-6 rounded-full border border-[#FACC15] bg-[#0F172A] flex items-center justify-center text-[#FACC15] shrink-0">
                        <UserIcon className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <span className="truncate hidden min-[420px]:inline">{cloudProfile.displayName}</span>
                  </button>
                )}

                <RoundCatButton onClick={() => setEntered(false)} ariaLabel="Voltar à tela inicial" title="Tela inicial">
                  <Home className="w-4 h-4" />
                </RoundCatButton>

                <button
                  type="button"
                  onClick={() => {
                    setMenuSettingsOpen(false);
                    setMenuRankingOpen(true);
                  }}
                  className="bg-gradient-to-b from-[#FDE047] to-[#D97706] hover:brightness-110 active:translate-y-0.5 text-[#0F172A] border-[2.5px] border-[#0F172A] rounded-full px-3 sm:px-3.5 py-2 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-[0_4px_0_#0F172A] active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Trophy className="w-4 h-4 shrink-0" />
                  <span className="hidden min-[380px]:inline">Ranking</span>
                  {rankingEntries[0] && (
                    <span className="hidden lg:inline font-mono text-[11px] bg-[#0F172A]/15 px-1.5 py-0.5 rounded-full tabular-nums">
                      {formatTime(rankingEntries[0].bestLapSec)}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuRankingOpen(false);
                    setMenuSettingsOpen((prev) => !prev);
                  }}
                  aria-expanded={menuSettingsOpen}
                  aria-label="Configurações"
                  title="Configurações de visual, áudio, controles e HUD"
                  className={`border-[2.5px] border-[#0F172A] rounded-full px-3 sm:px-3.5 py-2 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-[0_4px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer whitespace-nowrap ${
                    menuSettingsOpen
                      ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0F172A]'
                      : 'bg-[#1B283A]/95 hover:bg-[#25364D] text-[#FDE68A]'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">Configurações</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuSettingsOpen(false);
                    setControlsModalTab(isTouchDevice ? 'touch' : 'pc');
                    setControlsModalOpen(true);
                  }}
                  className="bg-gradient-to-b from-[#38BDF8] to-[#0284C7] hover:brightness-110 active:translate-y-0.5 text-[#0F172A] border-[2.5px] border-[#0F172A] rounded-full px-3 sm:px-3.5 py-2 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-[0_4px_0_#0F172A] active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Gamepad2 className="w-4 h-4 shrink-0" />
                  <span className="hidden min-[380px]:inline">Controles</span>
                </button>

                {isTouchDevice && canFullscreen && (
                  <FullscreenCatButton isFullscreen={isFullscreen} onClick={toggleFullscreen} />
                )}

                <RoundCatButton
                  onClick={() => engineRef.current?.setMuted(!hud.muted)}
                  ariaLabel={hud.muted ? 'Ativar som' : 'Silenciar som'}
                  title={hud.muted ? 'Ativar som (M)' : 'Silenciar som (M)'}
                >
                  <MuteIcon muted={hud.muted} className="w-4 h-4" />
                </RoundCatButton>
              </div>
            </div>

            {isPortraitPhone && !portraitHintDismissed && (
              <div className="flex justify-center">
                <PortraitRotateHint onDismiss={() => setPortraitHintDismissed(true)} />
              </div>
            )}
          </div>


          {/* Bottom themed Cat-Ear Dock keeping the center 3D kart unobstructed */}
          <div
            className={
              isShortLandscape
                ? 'max-h-[calc(100dvh-72px)] overflow-y-auto mobile-scroll-y'
                : 'max-sm:max-h-[calc(100dvh-8rem)] max-sm:overflow-y-auto mobile-scroll-y'
            }
          >
          {/* Live Public Room Banner: notifies EVERY player with the game open the instant someone creates a room */}
          {(() => {
            const openRooms = (hud.publicRooms || []).filter(
              (r) => r.phase === 'lobby' && r.playerCount < r.maxPlayers
            );
            const newestRoom = openRooms[0];
            if (!newestRoom || hud.onlineRoom || modeTab === 'online' || dismissedRoomCode === newestRoom.code) {
              return null;
            }
            const diffLabel =
              newestRoom.difficulty === 'easy'
                ? 'Fácil'
                : newestRoom.difficulty === 'hard'
                  ? 'Difícil'
                  : 'Médio';
            return (
              <div className="pointer-events-auto mx-auto mb-2 w-full max-w-[760px] rounded-2xl border-2 border-[#0F172A] bg-[#0F1826]/95 px-3.5 py-2 shadow-[0_6px_0_rgba(10,14,24,0.85)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  <div className="text-xs sm:text-sm font-semibold text-white truncate">
                    <span className="font-display font-extrabold text-[#FACC15]">{newestRoom.code}</span>
                    <span className="text-white/60 mx-1.5">·</span>
                    <span>Sala aberta por {newestRoom.hostName}</span>
                    <span className="text-white/60 mx-1.5">·</span>
                    <span className="tabular-nums text-[#7DD3FC]">
                      {newestRoom.playerCount}/{newestRoom.maxPlayers}
                    </span>
                    <span className="hidden sm:inline text-white/60 mx-1.5">·</span>
                    <span className="hidden sm:inline text-white/80">{diffLabel}, {trackName(newestRoom.trackId)}</span>
                    {openRooms.length > 1 && (
                      <span className="hidden md:inline text-white/60 ml-1.5">
                        (+{openRooms.length - 1} {openRooms.length - 1 === 1 ? 'sala' : 'salas'})
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setModeTab('online');
                      engineRef.current?.joinOnlineRoom(newestRoom.code, sanitizeNickname(nickname) || 'Piloto');
                    }}
                    className="bg-[#38BDF8] hover:bg-[#7DD3FC] text-[#0F172A] font-display font-extrabold text-xs px-3 py-1.5 rounded-xl border-2 border-[#0F172A] shadow-[0_2px_0_#0F172A] active:translate-y-0.5 transition-all whitespace-nowrap cursor-pointer"
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    aria-label="Fechar aviso de sala"
                    onClick={() => setDismissedRoomCode(newestRoom.code)}
                    className="p-1 text-white/60 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })()}
          <SelectCatDock accentColor={activePilot.primaryColor}>
            {/* Mode switch, Bot Difficulty control & best time */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="order-first inline-flex items-center gap-1 p-1 bg-[#0E1624] border-2 border-[#0F172A] rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => setModeTab('solo')}
                  className={`px-3 py-1 text-xs font-display font-extrabold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    modeTab === 'solo'
                      ? 'bg-[#FACC15] text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Solo vs Bots
                </button>
                <button
                  type="button"
                  onClick={openOnlineTab}
                  className={`px-3 py-1 text-xs font-display font-extrabold rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    modeTab === 'online'
                      ? 'bg-[#38BDF8] text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>
                    Online
                    {(hud.publicRooms || []).some((r) => r.phase === 'lobby' && r.playerCount < r.maxPlayers) &&
                      ` (${(hud.publicRooms || []).filter((r) => r.phase === 'lobby' && r.playerCount < r.maxPlayers).length})`}
                  </span>
                </button>
              </div>

              <TrackPicker
                value={hud.trackId}
                canChange={!hud.onlineRoom || isHost}
                onChange={(id) => engineRef.current?.selectTrack(id)}
              />

              {/* Bot Difficulty selector: editable in Solo or by the Online Room Host */}
              {(() => {
                const activeDifficulty: BotDifficulty = hud.onlineRoom?.difficulty ?? hud.difficulty ?? 'medium';
                const canChangeDifficulty = !hud.onlineRoom || isHost;
                const diffOptions: Array<{ id: BotDifficulty; label: string; activeClass: string }> = [
                  { id: 'easy', label: 'Fácil', activeClass: 'bg-[#34D399] text-[#052E16] border border-[#0F172A]' },
                  { id: 'medium', label: 'Médio', activeClass: 'bg-[#FBBF24] text-[#0F172A] border border-[#0F172A]' },
                  { id: 'hard', label: 'Difícil', activeClass: 'bg-[#F87171] text-[#0F172A] border border-[#0F172A]' },
                ];
                return (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-display font-bold uppercase tracking-wide text-[#CBD5E1] whitespace-nowrap">
                      Bots{hud.onlineRoom && !isHost ? ' (anfitrião)' : ''}:
                    </span>
                    <div
                      className="inline-flex items-center gap-0.5 p-0.5 bg-[#0E1624] rounded-xl border-2 border-[#0F172A]"
                      title={
                        canChangeDifficulty
                          ? 'Escolher dificuldade dos bots'
                          : 'Só o anfitrião da sala muda a dificuldade'
                      }
                    >
                      {diffOptions.map((opt) => {
                        const isActive = activeDifficulty === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!canChangeDifficulty}
                            onClick={() => engineRef.current?.setDifficulty(opt.id)}
                            className={`px-2.5 py-1 text-[11px] font-display font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                              isActive
                                ? opt.activeClass
                                : canChangeDifficulty
                                  ? 'text-white/70 hover:text-white cursor-pointer'
                                  : 'text-white/35 cursor-not-allowed'
                            } ${canChangeDifficulty && isActive ? 'cursor-pointer' : ''}`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Perigos da pista: no celular deitado e em solo, ficam atrás do botão "Perigos" */}
              {isShortLandscape && modeTab === 'solo' && (
                <button
                  type="button"
                  onClick={() => setTrackOptionsOpen((open) => !open)}
                  aria-expanded={trackOptionsOpen}
                  aria-controls="track-hazard-options"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-display font-extrabold text-white bg-[#0E1624] rounded-xl border-2 border-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Perigos {hazardsOfTrack(hud.trackId).filter((h) => hud.trackHazards[h.id]).length}/{hazardsOfTrack(hud.trackId).length}
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${trackOptionsOpen ? '-rotate-90' : 'rotate-90'}`}
                  />
                </button>
              )}
              {(!isShortLandscape || modeTab === 'online' || trackOptionsOpen) && (
                <TrackHazardToggles
                  hazards={hud.trackHazards}
                  trackId={hud.trackId}
                  canChange={!hud.onlineRoom || isHost}
                  onChange={(patch) => engineRef.current?.setTrackHazards(patch)}
                />
              )}

              {modeTab === 'online' && (
                <span className="max-sm:-order-1 text-xs font-display font-bold text-[#7DD3FC] truncate">
                  {hud.onlineConnected ? 'Servidor conectado' : 'Conectando...'}
                </span>
              )}
            </div>

            {/* Online Room Panel */}
            {modeTab === 'online' && (
              <div className="mb-2.5 rounded-2xl bg-[#0F1826] border-2 border-[#0F172A] p-2.5 shadow-inner">
                {!hud.onlineRoom ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={nickname}
                        onChange={(e) => handleNicknameChange(e.target.value)}
                        placeholder="Seu apelido"
                        maxLength={18}
                        className="bg-[#1B283A] border-2 border-[#0F172A] rounded-xl px-3 py-1.5 text-sm font-semibold text-white w-32 sm:w-36 focus:outline-none focus:border-[#38BDF8]"
                      />
                      <input
                        type="text"
                        value={roomCodeInput}
                        onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                        placeholder="Código (ex: MEOW-1)"
                        maxLength={12}
                        className="bg-[#1B283A] border-2 border-[#0F172A] rounded-xl px-3 py-1.5 text-sm font-semibold text-white uppercase w-32 sm:w-36 focus:outline-none focus:border-[#38BDF8]"
                      />
                      <button
                        type="button"
                        onClick={() => engineRef.current?.joinOnlineRoom(roomCodeInput, sanitizeNickname(nickname) || 'Piloto')}
                        className="bg-[#38BDF8] hover:bg-[#7DD3FC] text-[#0F172A] font-display font-extrabold text-xs sm:text-sm px-3.5 py-1.5 rounded-xl border-2 border-[#0F172A] shadow-[0_3px_0_#0F172A] active:translate-y-0.5 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Entrar
                      </button>
                      <button
                        type="button"
                        onClick={() => engineRef.current?.createOnlineRoom(sanitizeNickname(nickname) || 'Piloto')}
                        className="bg-[#3B4B61] hover:bg-[#4B5F7A] text-white font-display font-extrabold text-xs sm:text-sm px-3.5 py-1.5 rounded-xl border-2 border-[#0F172A] shadow-[0_3px_0_#0F172A] active:translate-y-0.5 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Criar sala
                      </button>
                      {hud.onlineError && (
                        <span className="text-xs text-[#FCA5A5] font-bold ml-1">{hud.onlineError}</span>
                      )}
                    </div>

                    {/* Live Public Rooms List synced in real time across all connected players */}
                    <div className="border-t border-white/10 pt-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-sky-200/75 mb-1.5">
                        <span>Salas abertas agora</span>
                        <span className="tabular-nums">
                          {(hud.publicRooms || []).length}{' '}
                          {(hud.publicRooms || []).length === 1 ? 'sala ativa' : 'salas ativas'}
                        </span>
                      </div>

                      {!hud.publicRooms || hud.publicRooms.length === 0 ? (
                        <p className="text-xs text-white/55 py-1">
                          Nenhuma sala aberta no momento — clique em Criar sala para aparecer para todos!
                        </p>
                      ) : (
                        <div className="max-h-28 overflow-y-auto flex flex-col gap-1.5 pr-0.5">
                          {hud.publicRooms.map((room) => {
                            const isJoinable = room.phase === 'lobby' && room.playerCount < room.maxPlayers;
                            const statusText =
                              room.phase === 'countdown' || room.phase === 'racing'
                                ? 'Em corrida'
                                : room.playerCount >= room.maxPlayers
                                  ? 'Cheia'
                                  : 'Aberta';
                            const diffText =
                              room.difficulty === 'easy'
                                ? 'Fácil'
                                : room.difficulty === 'hard'
                                  ? 'Difícil'
                                  : 'Médio';
                            return (
                              <div
                                key={room.code}
                                className="flex items-center justify-between gap-2 rounded-xl bg-[#162234] border border-white/10 px-3 py-1.5"
                              >
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs min-w-0">
                                  <span className="font-display font-extrabold text-[#FACC15] whitespace-nowrap">
                                    {room.code}
                                  </span>
                                  <span className="text-white/40" aria-hidden="true">·</span>
                                  <span className="font-semibold text-white truncate max-w-[120px]">
                                    {room.hostName}
                                  </span>
                                  <span className="text-white/40" aria-hidden="true">·</span>
                                  <span className="font-semibold text-[#7DD3FC] tabular-nums whitespace-nowrap">
                                    {room.playerCount}/{room.maxPlayers} jogadores
                                  </span>
                                  <span className="text-white/40" aria-hidden="true">·</span>
                                  <span className="text-white/75 whitespace-nowrap">{trackName(room.trackId)}, {diffText}</span>
                                  <span className="text-white/40" aria-hidden="true">·</span>
                                  <span
                                    className={`font-semibold whitespace-nowrap ${
                                      isJoinable ? 'text-[#34D399]' : 'text-[#FBBF24]'
                                    }`}
                                  >
                                    {statusText}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={!isJoinable}
                                  onClick={() =>
                                    engineRef.current?.joinOnlineRoom(room.code, sanitizeNickname(nickname) || 'Piloto')
                                  }
                                  className={`font-display font-extrabold text-xs px-3 py-1 rounded-lg border-2 border-[#0F172A] whitespace-nowrap shrink-0 transition-all ${
                                    isJoinable
                                      ? 'bg-[#38BDF8] hover:bg-[#7DD3FC] text-[#0F172A] shadow-[0_2px_0_#0F172A] active:translate-y-0.5 cursor-pointer'
                                      : 'bg-[#1E293B] text-white/40 cursor-not-allowed'
                                  }`}
                                >
                                  {isJoinable ? 'Entrar' : statusText}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-display font-extrabold text-[#FACC15] shrink-0">
                        <Users className="w-4 h-4" />
                        <span>Sala {hud.onlineRoom.code}</span>
                        <span className="text-xs font-semibold text-white/75 tabular-nums">
                          · {hud.onlineRoom.players.length}/4 jogadores
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white/90">
                        {hud.onlineRoom.players.map((p) => (
                          <span key={p.id} className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-sm border border-[#0F172A] shrink-0"
                              style={{ backgroundColor: p.color }}
                            />
                            {p.name}
                            {p.id === hud.onlineRoom!.hostId ? ' (anfitrião)' : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.leaveOnlineRoom()}
                      className="text-xs font-bold text-[#FDE68A] hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sair da sala
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Single-Pilot Arrow Carousel + Dedicated Cartoon Paw Start Button */}
            <div className="flex flex-col sm:flex-row items-stretch gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => stepPilot(-1)}
                  aria-label="Piloto anterior"
                  className="w-11 h-11 sm:h-full sm:min-h-[104px] shrink-0 rounded-2xl bg-gradient-to-b from-[#475C75] to-[#2F3F54] hover:brightness-110 active:translate-y-0.5 border-[3px] border-[#0F172A] shadow-[0_4px_0_#0F172A] active:shadow-[0_2px_0_#0F172A] text-white flex items-center justify-center transition-all cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6 stroke-[2.75]" />
                </button>

                {(() => {
                  const speedPts = Math.round(((activePilot.stats.topSpeed - 29.5) / 2.6) * 42 + 58);
                  const accelPts = Math.round(((activePilot.stats.acceleration - 18.5) / 6.0) * 48 + 52);
                  const driftPts = Math.round((((activePilot.stats.handling + activePilot.stats.driftGrip) * 0.5 - 1.0) / 0.26) * 44 + 56);
                  const totalPts = speedPts + accelPts + driftPts;
                  const isLoadingModel = hud.pilotModelStatus[activePilot.id] === 'loading';

                  return (
                    <div className="flex-1 min-w-0 rounded-2xl bg-gradient-to-b from-[#1D2B3E] to-[#131D2B] border-[3px] border-[#0F172A] shadow-[inset_0_2px_0_rgba(255,255,255,0.08)] px-3.5 py-2.5 flex flex-col justify-between gap-2.5">
                      {/* Pilot identity + counter / quick-jump pills */}
                      <div className="flex items-center justify-between gap-2.5 min-w-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="rounded-xl p-1 border-[2.5px] border-[#0F172A] shrink-0 shadow-[0_3px_0_#0F172A]"
                            style={{ backgroundColor: activePilot.primaryColor }}
                          >
                            <CatAvatar name={activePilot.name} color={activePilot.primaryColor} size={38} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-display font-extrabold text-white text-xl leading-none truncate drop-shadow-[0_2px_0_#0F172A]">
                                {activePilot.name}
                              </span>
                              <span
                                className="font-display font-extrabold text-sm leading-none tabular-nums shrink-0 drop-shadow-[0_1px_0_#0F172A]"
                                style={{ color: activePilotNumColor }}
                              >
                                {activePilot.number}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-[#CBD5E1] mt-1 truncate">
                              {isLoadingModel ? 'Carregando...' : `${activePilot.kartName} · ${activePilot.tagline}`}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 hidden min-[480px]:flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="hidden md:inline-block text-[10px] font-display font-extrabold text-[#7DD3FC] tabular-nums whitespace-nowrap bg-[#0E1624] border-2 border-[#0F172A] rounded-lg px-2 py-0.5 leading-none">
                              Total: {totalPts} pts
                            </span>
                            <span className="text-[11px] font-display font-extrabold text-[#FDE68A] tabular-nums whitespace-nowrap bg-[#0E1624] border-2 border-[#0F172A] rounded-lg px-2 py-0.5 leading-none">
                              {selectedPilotIdx + 1} / {PLAYABLE_CHARACTERS.length}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5" role="tablist" aria-label="Selecionar piloto">
                            {PLAYABLE_CHARACTERS.map((pilot) => {
                              const active = pilot.id === activePilot.id;
                              return (
                                <button
                                  key={pilot.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={active}
                                  aria-label={`Escolher ${pilot.name}`}
                                  onClick={() => engineRef.current?.selectPilot(pilot.id)}
                                  className="h-2.5 rounded-full border border-[#0F172A] transition-all cursor-pointer"
                                  style={{
                                    width: active ? 24 : 10,
                                    backgroundColor: active ? pilot.primaryColor : '#334155',
                                  }}
                                />
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Stylized cartoon 3-column stat bars (equal 258-pt total across all 4 pilots!) */}
                      <div className="grid grid-cols-3 gap-2.5 pt-2 border-t-2 border-[#0F172A]/80">
                        <CartoonStatBar
                          label={viewport.width < 640 ? 'Vel.' : 'Velocidade'}
                          displayValue={speedPts}
                          pct={speedPts}
                          color={activePilot.primaryColor}
                        />
                        <CartoonStatBar
                          label={viewport.width < 640 ? 'Arr.' : 'Arrancada'}
                          displayValue={accelPts}
                          pct={accelPts}
                          color={activePilot.primaryColor}
                        />
                        <CartoonStatBar
                          label="Drift"
                          displayValue={driftPts}
                          pct={driftPts}
                          color={activePilot.primaryColor}
                        />
                      </div>
                    </div>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => stepPilot(1)}
                  aria-label="Próximo piloto"
                  className="w-11 h-11 sm:h-full sm:min-h-[104px] shrink-0 rounded-2xl bg-gradient-to-b from-[#475C75] to-[#2F3F54] hover:brightness-110 active:translate-y-0.5 border-[3px] border-[#0F172A] shadow-[0_4px_0_#0F172A] active:shadow-[0_2px_0_#0F172A] text-white flex items-center justify-center transition-all cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6 stroke-[2.75]" />
                </button>
              </div>

              {hud.onlineRoom ? (
                <PawStartRaceButton
                  label={isHost ? 'Iniciar Online' : 'Aguardando...'}
                  disabled={!isHost}
                  onClick={() => engineRef.current?.startOnlineRace()}
                />
              ) : (
                <PawStartRaceButton
                  label="Correr"
                  onClick={() => engineRef.current?.startRace()}
                />
              )}
            </div>

            <div
              className={`mt-2 sm:mt-2.5 items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold text-[#94A3B8] ${
                isShortLandscape ? 'hidden' : 'flex'
              }`}
            >
              <span className="truncate">
                {hud.gamepadName
                  ? /xbox/i.test(hud.gamepadName)
                    ? `${hud.gamepadName}: Analógico Direção · RT/A Acel · LT/X Freio · RB/LB Drift · B/Y Nitro`
                    : `${hud.gamepadName}: Analógico Direção · R2/× Acel · L2/□ Freio · R1/L1 Drift · ○/△ Nitro`
                  : isTouchDevice
                    ? 'Toque nas setas para trocar piloto · Joystick e pedais na corrida'
                    : '←/→ Trocar piloto · WASD / Setas Dirigir · Shift Drift · E / Espaço Nitro · F Item · V Olhar trás'}
              </span>
              {hud.savedBestRace !== null && modeTab === 'solo' && (
                <span className="shrink-0 font-display font-bold text-[#FDE68A] tabular-nums">
                  Recorde: {formatTime(hud.savedBestRace)}
                </span>
              )}
            </div>
          </SelectCatDock>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          COUNTDOWN (3 - 2 - 1 - GO!) + ROCKET START GAUGE
      ────────────────────────────────────────────────────────────────── */}
      {hud && hud.countdownLabel && (
        <CountdownGoOverlay
          label={hud.countdownLabel}
          rocketGauge={hud.rocketGauge}
          rocketSweetSpot={hud.rocketSweetSpot}
        />
      )}

      {/* ─────────────────────────────────────────────────────────────────
          ACTIVE RACING HUD
      ────────────────────────────────────────────────────────────────── */}
      {hud && (hud.phase === 'racing' || hud.phase === 'countdown') && (
        <>
          {hudPrefs.showSpeedLines && <SpeedLinesOverlay subscribeBoost={subscribeBoost} />}
          <WaterSplashOverlay subscribeWaterSplash={subscribeWaterSplash} />

          {/* Avisos: topo central; em tela estreita descem para baixo dos painéis, sem cobri-los */}
          <div className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 max-w-[90vw] flex flex-col items-center gap-1.5 ${
              isShortLandscape
                ? 'top-[max(0.75rem,env(safe-area-inset-top))]'
                : 'top-[calc(300px+env(safe-area-inset-top))] sm:top-[190px] lg:top-4'
            }`}>
            <AlertCatBanner alert={hud.alert} wrongWay={hud.wrongWay} />
            {hud.phase === 'racing' && (
              <AdrenalineMicroHud
                slipstreamCharge={hud.slipstreamCharge}
                airTrickAvailable={hud.airTrickAvailable}
                onAirTrick={() => engineRef.current?.triggerAirTrick()}
              />
            )}
          </div>

          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between safe-hud-pad">
            {/* Top bar: Crown Position + Yarn/Can Lap + Cat Item Roulette | Cat-Ear Timer + Round Controls + FPS + Cat-Ear Minimap */}
            <div className="flex items-start justify-between gap-2 sm:gap-4">
              <div className="flex flex-col items-start gap-1.5 sm:gap-2">
                <div
                  className={`flex items-start gap-2 sm:gap-3 ${
                    isShortLandscape ? 'origin-top-left scale-[0.8]' : ''
                  }`}
                >
                  <PositionBadge
                    position={hud.position}
                    totalRacers={hud.totalRacers}
                    standings={hud.standings}
                  />
                  <LapBadge lap={hud.lap} totalLaps={hud.totalLaps} />

                  {!isNarrow && !isShortLandscape && itemSlot}

                  {hud.onlineRoom && (
                    <div className="hidden xl:flex items-center gap-1.5 mt-6 bg-[#1E293B]/92 border-2 border-[#0F172A] text-[#7DD3FC] rounded-full px-3.5 py-1.5 text-xs font-display font-bold shadow-lg">
                      <Globe className="w-3.5 h-3.5" />
                      <span>{hud.onlineRoom.code}</span>
                    </div>
                  )}
                </div>

                {/* Dynamic real-time race standings tower (hidden only on very short landscape phones so joystick stays unobstructed) */}
                {!isShortLandscape && (
                  <div className={isPortraitPhone ? 'origin-top-left scale-[0.86]' : ''}>
                    <LiveStandingsTower standings={hud.standings} />
                  </div>
                )}
              </div>

              <div className="flex flex-col items-end gap-1.5 sm:gap-2">
                <div className="flex items-start gap-1.5 sm:gap-2">
                  <div className={isShortLandscape ? 'hidden' : 'hidden md:flex flex-col items-end gap-1.5'}>
                    <TimerCatBadge
                      raceTime={hud.raceTime}
                      bestLap={hud.bestLapTime ?? hud.savedBestLap}
                    />
                    <div className="flex items-center gap-1.5">
                      <WeatherBadge weather={hud.weather} />
                      {hudPrefs.showFps && <FpsCatPill fps={hud.fps} />}
                    </div>
                  </div>

                  {isShortLandscape && itemSlot}

                  <div className="flex flex-col items-end gap-1.5">
                    <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 pt-1.5 sm:pt-2">
                      <TouchPauseButton
                        onClick={() => engineRef.current?.togglePause()}
                        ariaLabel="Pausar corrida (Esc)"
                      />
                      {isTouchDevice && canFullscreen && (
                        <FullscreenCatButton isFullscreen={isFullscreen} onClick={toggleFullscreen} />
                      )}
                      <RoundCatButton
                        onClick={() => engineRef.current?.setMuted(!hud.muted)}
                        ariaLabel={hud.muted ? 'Ativar som' : 'Silenciar som'}
                      >
                        <MuteIcon muted={hud.muted} className="w-4 h-4" />
                      </RoundCatButton>
                    </div>

                    {/* Onde o placar do cronômetro não cabe, fica só o tempo */}
                    <div className={`flex items-center gap-1.5 ${isShortLandscape ? '' : 'md:hidden'}`}>
                      {isShortLandscape && hudPrefs.showFps && <FpsCatPill fps={hud.fps} />}
                      <div className="px-2.5 py-1 rounded-full bg-[#1E293B]/92 border-2 border-[#0F172A] font-display font-extrabold text-sm leading-none tabular-nums text-white">
                        {formatTime(hud.raceTime)}
                      </div>
                    </div>
                  </div>
                </div>

                {isNarrow && !isShortLandscape && itemSlot}

                {hudPrefs.showMinimap && (
                  <div className={isShortLandscape ? 'hidden' : 'hidden md:block'}>
                    <Minimap path={hud.minimapPath} meta={hud.minimapMeta} blips={hud.minimapBlips} />
                  </div>
                )}
              </div>
            </div>

          {/* Bottom bar: Full Virtual Touch Controller (Mobile/Tablet or toggled on PC) OR Desktop Speedometer */}
          {showVirtualControls ? (
            <div className="relative flex items-end w-full">
              <div className="pointer-events-none absolute bottom-[150px] left-7 sm:bottom-2 sm:left-1/2 sm:-translate-x-1/2 z-10">
                <CompactTouchSpeedBadge
                  speedKmh={hud.speedKmh}
                  surface={hud.surface}
                desert={hud.trackId === 'deserto'}
                  driftTier={hud.driftTier}
                  nitroActive={hud.nitroActive}
                  nitroArmed={hud.nitroArmed}
                  subscribeSpeed={subscribeSpeed}
                />
              </div>
              <VirtualTouchControls
                nitro={hud.nitro}
                nitroActive={hud.nitroActive}
                nitroArmed={hud.nitroArmed}
                onSteerChange={handleTouchSteer}
                onControlChange={handleTouchControl}
                compact={isShortLandscape}
              />
            </div>
          ) : (
            <div className="flex items-end justify-end gap-4">
              {/* Dynamic Cat-Ear Speedometer + Fish Surface Pill + Animated Nitro Bottle */}
              <div className="pointer-events-auto">
                <SpeedometerNitroHud
                  speedKmh={hud.speedKmh}
                  nitro={hud.nitro}
                  nitroActive={hud.nitroActive}
                  nitroArmed={hud.nitroArmed}
                  driftTier={hud.driftTier}
                  surface={hud.surface}
                desert={hud.trackId === 'deserto'}
                  onToggleNitro={() => engineRef.current?.toggleNitro()}
                  subscribeSpeed={subscribeSpeed}
                />
              </div>
            </div>
          )}
          </div>
        </>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          ALL CONTROLS MODAL (opened from Pilot Select top button)
      ────────────────────────────────────────────────────────────────── */}
      {hud && hud.phase === 'select' && controlsModalOpen && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-[#0B0F17]/78 safe-hud-pad"
          onClick={() => setControlsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto mobile-scroll-y bg-gradient-to-b from-[#25354A] to-[#172230] border-[3px] border-[#0F172A] rounded-[26px] p-4 sm:p-6 shadow-[0_10px_0_rgba(10,14,24,0.9)] text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="bg-[#38BDF8] border-2 border-[#0F172A] rounded-xl p-2 text-[#0F172A] shadow-[0_3px_0_#0F172A]">
                  <Gamepad2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display font-extrabold text-2xl leading-none">Controles</h2>
                  <p className="text-xs text-white/65 mt-0.5">Atalhos no PC, PS5 / PS6 / Xbox e Celular/Tablet</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setControlsModalOpen(false)}
                aria-label="Fechar controles"
                className="bg-[#3B4B61] hover:bg-[#4E617D] border-2 border-[#0F172A] rounded-full p-2 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Platform Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0E1624] border-2 border-[#0F172A] rounded-2xl mb-4">
              {(
                [
                  { id: 'pc', label: 'PC', icon: Keyboard },
                  { id: 'gamepad', label: 'PS / Xbox', icon: Gamepad2 },
                  { id: 'touch', label: 'Celular / Tablet', icon: Smartphone },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = controlsModalTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setControlsModalTab(id)}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-display font-extrabold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#FACC15] text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            {controlsModalTab === 'pc' && (
              <div className="flex flex-col gap-3 text-xs">
                <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2.5">
                  <div className="flex items-center justify-between font-display font-extrabold mb-1.5">
                    <span className="text-[#34D399]">Sensibilidade da Direção (Teclado PC)</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round((hud.keyboardSensitivity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    step={5}
                    value={Math.round((hud.keyboardSensitivity ?? 1) * 100)}
                    onChange={(e) =>
                      engineRef.current?.setKeyboardSensitivity(Number(e.target.value) / 100)
                    }
                    className="w-full accent-[#34D399] cursor-pointer h-2.5 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    ['Acelerar / Largada Turbo', 'W ou ↑'],
                    ['Frear / Ré', 'S ou ↓'],
                    ['Virar Esquerda / Direita', 'A / D ou ← / →'],
                    ['Drift / Manobra 360° no ar', 'Shift'],
                    ['Usar Item de Gato', 'F, Q ou E'],
                    ['Nitro / Manobra no ar', 'Espaço, E ou N'],
                    ['Olhar para trás', 'V (segurar)'],
                    ['Trocar Piloto (Menu)', '← / → ou A / D'],
                    ['Pausar Corrida', 'Esc'],
                    ['Ativar / Silenciar Som', 'M'],
                  ].map(([action, keys]) => (
                    <div
                      key={action}
                      className="flex items-center justify-between gap-2 bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2.5"
                    >
                      <span className="text-white/75 font-semibold">{action}</span>
                      <span className="font-display font-extrabold text-[#FDE68A] whitespace-nowrap">{keys}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {controlsModalTab === 'gamepad' && (
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2 bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2">
                  <span className="text-white/80 font-semibold">Suporte a Controle (PS5, PS6, PS4 e Xbox)</span>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.setGamepadEnabled(!hud.ps5Enabled)}
                    className={`px-3 py-1 rounded-full border-2 border-[#0F172A] font-display font-extrabold cursor-pointer transition-all shrink-0 ${
                      hud.ps5Enabled ? 'bg-[#34D399] text-[#052E16]' : 'bg-[#334155] text-white/80'
                    }`}
                  >
                    {hud.ps5Enabled ? 'Ativado' : 'Desativado'}
                  </button>
                </div>
                <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2.5">
                  <div className="flex items-center justify-between font-display font-extrabold mb-1.5">
                    <span className="text-[#7DD3FC]">Sensibilidade do Analógico (Controle)</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round((hud.gamepadSensitivity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    step={5}
                    value={Math.round((hud.gamepadSensitivity ?? 1) * 100)}
                    onChange={(e) =>
                      engineRef.current?.setGamepadSensitivity(Number(e.target.value) / 100)
                    }
                    className="w-full accent-[#38BDF8] cursor-pointer h-2.5 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    ['Direção (Analógico)', 'Analógico Esq.'],
                    ['Direção (Digital)', 'Setas (D-Pad)'],
                    ['Acelerar / Largada Turbo', 'R2/× · RT/A'],
                    ['Frear / Ré', 'L2/□ · LT/X'],
                    ['Drift / Manobra 360°', 'R1/L1 · RB/LB'],
                    ['Usar Item de Gato', '△ · Y'],
                    ['Nitro', '○ · B'],
                    ['Olhar para trás', 'R3 / Share'],
                    ['Pausar / Iniciar', 'Options / Menu'],
                  ].map(([action, btn]) => (
                    <div
                      key={action}
                      className="flex items-center justify-between gap-2 bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2.5"
                    >
                      <span className="text-white/75 font-semibold">{action}</span>
                      <span className="font-display font-extrabold text-[#7DD3FC] whitespace-nowrap">{btn}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-white/55 text-center mt-0.5">
                  Funciona via USB ou Bluetooth (PlayStation · Xbox · XInput).
                </p>
              </div>
            )}

            {controlsModalTab === 'touch' && (
              <div className="flex flex-col gap-2 text-xs">
                {[
                  ['Direção', 'Joystick analógico no lado esquerdo da tela'],
                  ['Acelerar', 'Botão Acelerar (laranja) no lado direito'],
                  ['Frear / Ré', 'Botão Frear / Ré no lado direito'],
                  ['Drift', 'Segure o botão Drift durante curvas'],
                  ['Item de Gato', 'Toque no quadro de Item com orelhas de gato'],
                  ['Manobra 360°', 'Toque no alerta amarelo ao pular rampas'],
                  ['Nitro', 'Toque no botão Nitro quando estiver carregado'],
                  ['Pausar', 'Botão ESC no canto superior direito'],
                ].map(([action, desc]) => (
                  <div
                    key={action}
                    className="flex items-center justify-between gap-3 bg-[#111A27] border-2 border-[#0F172A] rounded-xl px-3 py-2.5"
                  >
                    <span className="font-display font-extrabold text-[#FDE68A] shrink-0">{action}</span>
                    <span className="text-white/80 text-right">{desc}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4">
              <PawMenuButton variant="primary" onClick={() => setControlsModalOpen(false)}>
                Entendi!
              </PawMenuButton>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          PAUSE MENU OVERLAY (ESC) — Tabbed: Jogo | Controle | Áudio
      ────────────────────────────────────────────────────────────────── */}
      {hud && hud.paused && (hud.phase === 'racing' || hud.phase === 'countdown') && (
        <div
          className={`absolute inset-0 z-30 flex items-center justify-center safe-hud-pad transition-colors duration-150 ${
            previewingBrightness ? 'bg-[#0B0F17]/10' : 'bg-[#0B0F17]/74'
          }`}
        >
          <div
            className={`w-full max-w-md max-h-[94dvh] flex flex-col transition-opacity duration-150 ${
              previewingBrightness ? 'opacity-85' : 'opacity-100'
            }`}
          >
            {!isShortLandscape && <SleepingCatPauseTopper />}
            <div className="overflow-y-auto mobile-scroll-y bg-gradient-to-b from-[#25354A] to-[#172230] border-[3px] border-[#0F172A] rounded-[26px] p-4 sm:p-6 pt-6 sm:pt-8 shadow-[0_10px_0_rgba(10,14,24,0.85)] text-white">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-extrabold text-3xl tracking-tight leading-none">
                    Pausado
                  </h2>
                  <p className="text-xs text-white/70 mt-1">
                    {hud.onlineRoom
                      ? 'Corrida online continua em andamento para os outros jogadores.'
                      : isTouchDevice
                        ? 'Toque em Continuar para voltar à corrida.'
                        : 'Pressione Esc para retomar imediatamente.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setMuted(!hud.muted)}
                  aria-label={hud.muted ? 'Ativar som' : 'Silenciar som'}
                  className="bg-[#3B4B61] hover:bg-[#4B5D76] border-2 border-[#0F172A] rounded-full p-2.5 shadow-md transition-colors cursor-pointer"
                >
                  {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>

              {/* Segmented Pause Tabs: Jogo | Configurações | Saúde */}
              <div className="mt-4 grid grid-cols-[1fr_auto_1fr] gap-1 p-1 bg-[#0E1624] border-2 border-[#0F172A] rounded-2xl">
                {(
                  [
                    { id: 'game', label: 'Jogo', icon: Play },
                    { id: 'settings', label: 'Configurações', icon: Settings },
                    { id: 'health', label: 'Saúde', icon: ShieldCheck },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = pauseTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPauseTab(id)}
                      className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-[11px] sm:text-xs font-display font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#FACC15] text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      <Icon className="max-sm:hidden w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>

              {pauseTab === 'game' && (
                <div className="mt-4 flex flex-col gap-3">
                  <PawMenuButton variant="primary" onClick={() => engineRef.current?.setPaused(false)}>
                    <Play className="w-4 h-4 fill-current" />
                    Continuar
                  </PawMenuButton>

                  {/* Quick Live-Preview Brightness Slider right on Pause home */}
                  <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl px-3.5 py-2.5">
                    <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1.5">
                      <span className="flex items-center gap-1.5 text-[#FDE68A]">
                        <Sun className="w-4 h-4" />
                        Brilho (prévia ao vivo)
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-white">
                          {Math.round((hud.brightness ?? 1) * 100)}%
                        </span>
                        {Math.round((hud.brightness ?? 1) * 100) !== 100 && (
                          <button
                            type="button"
                            onClick={() => engineRef.current?.setBrightness(1.0)}
                            className="text-[10px] font-display font-extrabold text-[#7DD3FC] hover:underline cursor-pointer"
                          >
                            100%
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={65}
                      max={145}
                      step={1}
                      value={Math.round((hud.brightness ?? 1) * 100)}
                      onPointerDown={() => setPreviewingBrightness(true)}
                      onTouchStart={() => setPreviewingBrightness(true)}
                      onChange={(e) => engineRef.current?.setBrightness(Number(e.target.value) / 100)}
                      className="w-full accent-[#FACC15] cursor-pointer h-2.5 rounded-lg"
                    />
                  </div>

                  {(!hud.onlineRoom || isHost) && (
                    <PawMenuButton variant="secondary" onClick={() => engineRef.current?.startRace()}>
                      <RotateCcw className="w-4 h-4" />
                      Reiniciar corrida
                    </PawMenuButton>
                  )}

                  <PawMenuButton variant="neutral" onClick={() => engineRef.current?.returnToSelect()}>
                    Voltar à seleção
                  </PawMenuButton>
                </div>
              )}

              {pauseTab === 'settings' && (
                <div className="mt-4 flex flex-col gap-3">
                  <SettingsPanel
                    variant="embedded"
                    activeTab={settingsTab}
                    onTabChange={setSettingsTab}
                    hud={hud}
                    hudPrefs={hudPrefs}
                    isTouchDevice={isTouchDevice}
                    showVirtualControls={showVirtualControls}
                    onBrightnessChange={(val) => engineRef.current?.setBrightness(val)}
                    onBrightnessPreviewStart={() => setPreviewingBrightness(true)}
                    onCameraDistanceChange={(mode) => engineRef.current?.setCameraDistance(mode)}
                    onPerformanceModeChange={handlePerformanceModeChange}
                    onMusicVolumeChange={(vol) => engineRef.current?.setMusicVolume(vol)}
                    onSfxVolumeChange={(vol) => engineRef.current?.setSfxVolume(vol)}
                    onToggleMuted={() => engineRef.current?.setMuted(!hud.muted)}
                    onGamepadEnabledChange={(en) => engineRef.current?.setGamepadEnabled(en)}
                    onRumbleEnabledChange={(en) => engineRef.current?.setRumbleEnabled(en)}
                    onSteeringAssistChange={(en) => engineRef.current?.setSteeringAssist(en)}
                    onGamepadSensitivityChange={(val) => engineRef.current?.setGamepadSensitivity(val)}
                    onKeyboardSensitivityChange={(val) => engineRef.current?.setKeyboardSensitivity(val)}
                    onToggleVirtualControls={togglePcVirtualControls}
                    onHudPrefChange={handleHudPrefChange}
                    onTrackHazardsChange={(patch) => engineRef.current?.setTrackHazards(patch)}
                    onResetAll={handleResetAllSettings}
                  />

                  <PawMenuButton variant="primary" onClick={() => engineRef.current?.setPaused(false)}>
                    <Play className="w-4 h-4 fill-current" />
                    Voltar à corrida
                  </PawMenuButton>
                </div>
              )}

              {pauseTab === 'health' && (
                <div className="mt-4 flex flex-col gap-3">
                  {(() => {
                    const hs = healthSnapshot ?? engineRef.current?.getHealthSnapshot() ?? null;
                    const tierLabel =
                      hs?.activeTier === 'high'
                        ? 'Alto'
                        : hs?.activeTier === 'balanced'
                          ? 'Equilibrado'
                          : 'Leve';
                    const webglLabel =
                      hs?.webglStatus === 'context_lost'
                        ? 'Recuperando WebGL'
                        : hs?.webglStatus === 'recovered'
                          ? 'WebGL restaurado'
                          : 'WebGL estável';
                    const categoryLabel: Record<string, string> = {
                      physics: 'Física',
                      render: 'Renderização',
                      assets: 'Ativos',
                      input: 'Controles',
                    };

                    return (
                      <>
                        {/* Engine Health Summary */}
                        <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3.5 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-xs font-display font-extrabold text-[#34D399]">
                              <Activity className="w-4 h-4 shrink-0" />
                              {webglLabel}
                            </span>
                            <span className="text-xs font-display font-bold text-white/85 tabular-nums whitespace-nowrap">
                              {hs ? `${hs.fpsAverage} FPS · ${hs.frameTimeMs.toFixed(1)} ms` : '-- FPS'}
                            </span>
                          </div>
                          <div className="text-[11px] text-white/70 font-semibold">
                            Patamar ativo: <span className="text-[#FDE68A]">{tierLabel}</span> · Correções automáticas:{' '}
                            <span className="text-white tabular-nums">{hs?.totalAutoFixes ?? 0}</span>
                          </div>
                        </div>

                        {/* Adaptive Quality Mode Selector */}
                        <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3">
                          <div className="text-[11px] font-display font-extrabold text-white/75 mb-2">
                            Modo de Desempenho Gráfico
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'auto', label: 'Auto' },
                                { id: 'high', label: 'Alto' },
                                { id: 'light', label: 'Leve' },
                              ] as Array<{ id: PerformanceMode; label: string }>
                            ).map((opt) => {
                              const active = (hs?.preferredMode ?? 'auto') === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    const updated = engineRef.current?.setPerformanceMode(opt.id);
                                    if (updated) setHealthSnapshot(updated);
                                  }}
                                  className={`py-2 rounded-xl text-xs font-display font-extrabold border-2 border-[#0F172A] transition-all cursor-pointer whitespace-nowrap ${
                                    active
                                      ? 'bg-[#38BDF8] text-[#0F172A] shadow-[0_2px_0_#0F172A]'
                                      : 'bg-[#1D2B3E] text-white/80 hover:text-white hover:bg-[#263850]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* On-Demand Audit & Optimize Action */}
                        <button
                          type="button"
                          onClick={() => {
                            const updated = engineRef.current?.runHealthAuditAndOptimize();
                            if (updated) setHealthSnapshot(updated);
                          }}
                          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-[3px] border-[#0F172A] bg-gradient-to-b from-[#34D399] to-[#059669] hover:brightness-105 text-[#052E16] font-display font-extrabold text-sm shadow-[0_4px_0_#0F172A] active:translate-y-0.5 transition-all cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          Verificar e Otimizar Agora
                        </button>

                        {hs?.lastAuditSummary && (
                          <div className="text-[11px] font-semibold text-[#7DD3FC] px-1">
                            {hs.lastAuditSummary}
                          </div>
                        )}

                        {/* Auto-Fix Log */}
                        <div className="bg-[#0F1826] border-2 border-[#0F172A] rounded-2xl p-3 max-h-36 overflow-y-auto">
                          {hs && hs.recentFixes.length > 0 ? (
                            <div className="flex flex-col gap-2">
                              {hs.recentFixes.slice(0, 6).map((fix) => (
                                <div
                                  key={fix.id}
                                  className="text-[11px] leading-snug border-b border-white/10 pb-1.5 last:border-b-0 last:pb-0"
                                >
                                  <span className="font-display font-extrabold text-[#FACC15]">
                                    {categoryLabel[fix.category] ?? fix.category}
                                  </span>
                                  <span className="text-white/45 mx-1.5">·</span>
                                  <span className="text-white/85">{fix.message}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-white/65 font-semibold text-center py-2">
                              Nenhum problema detectado — corrida operando normalmente.
                            </div>
                          )}
                        </div>

                        <PawMenuButton variant="primary" onClick={() => engineRef.current?.setPaused(false)}>
                          <Play className="w-4 h-4 fill-current" />
                          Voltar à corrida
                        </PawMenuButton>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Configurações: usadas na tela inicial e na seleção de piloto (cena 3D continua ao vivo) */}
      {hud && hud.phase === 'select' && menuSettingsOpen && (
        <div className="pointer-events-none absolute inset-0 z-[38]">
        <SettingsPanel
          variant="drawer"
          activeTab={settingsTab}
          onTabChange={setSettingsTab}
          hud={hud}
          hudPrefs={hudPrefs}
          isTouchDevice={isTouchDevice}
          showVirtualControls={showVirtualControls}
          onBrightnessChange={(val) => engineRef.current?.setBrightness(val)}
          onCameraDistanceChange={(mode) => engineRef.current?.setCameraDistance(mode)}
          onPerformanceModeChange={handlePerformanceModeChange}
          onMusicVolumeChange={(vol) => engineRef.current?.setMusicVolume(vol)}
          onSfxVolumeChange={(vol) => engineRef.current?.setSfxVolume(vol)}
          onToggleMuted={() => engineRef.current?.setMuted(!hud.muted)}
          onGamepadEnabledChange={(en) => engineRef.current?.setGamepadEnabled(en)}
          onRumbleEnabledChange={(en) => engineRef.current?.setRumbleEnabled(en)}
          onSteeringAssistChange={(en) => engineRef.current?.setSteeringAssist(en)}
          onGamepadSensitivityChange={(val) => engineRef.current?.setGamepadSensitivity(val)}
          onKeyboardSensitivityChange={(val) => engineRef.current?.setKeyboardSensitivity(val)}
          onToggleVirtualControls={togglePcVirtualControls}
          onHudPrefChange={handleHudPrefChange}
          onTrackHazardsChange={(patch) => engineRef.current?.setTrackHazards(patch)}
          onResetAll={handleResetAllSettings}
          onClose={() => setMenuSettingsOpen(false)}
        />
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          GOOGLE ACCOUNT ENTRY GATE & CLOUD PROFILE MODAL
      ────────────────────────────────────────────────────────────────── */}
      {!initError && showIdentityGate && (
        <GoogleGateModal
          mode="gate"
          authReady={authReady}
          isSignedIn={Boolean(authUser)}
          needsNameSetup={needsNameSetup}
          defaultDisplayName={
            cloudProfile?.displayName ||
            nickname ||
            sanitizeNickname(authUser?.displayName || '')
          }
          photoURL={sanitizePhotoUrl(authUser?.photoURL || cloudProfile?.photoURL || '')}
          profile={cloudProfile}
          authError={authError}
          busy={authBusy}
          onSignInGoogle={handleSignInGoogle}
          onSaveProfileName={handleSaveProfileName}
          onSignOut={handleSignOut}
          onPlayAsGuest={handlePlayAsGuest}
          onClose={closeIdentityGate}
        />
      )}

      {hud && profileModalOpen && (
        <GoogleGateModal
          mode="profile"
          authReady={authReady}
          isSignedIn={Boolean(authUser)}
          needsNameSetup={false}
          defaultDisplayName={cloudProfile?.displayName || nickname}
          photoURL={sanitizePhotoUrl(authUser?.photoURL || cloudProfile?.photoURL || '')}
          profile={cloudProfile}
          authError={authError}
          busy={authBusy}
          onSignInGoogle={handleSignInGoogle}
          onSaveProfileName={handleSaveProfileName}
          onSignOut={handleSignOut}
          onClose={() => setProfileModalOpen(false)}
        />
      )}

      {/* ─────────────────────────────────────────────────────────────────
          MENU ONLINE FASTEST-LAP LEADERBOARD MODAL
      ────────────────────────────────────────────────────────────────── */}
      {(!hud || hud.phase === 'select') && menuRankingOpen && (
        <div className="pointer-events-none absolute inset-0 z-[38]">
          <FastestLapLeaderboardPanel
            entries={rankingEntries}
            loading={leaderboardLoading}
            error={leaderboardError}
            currentUserId={authUser?.uid ?? null}
            nickname={cloudProfile?.displayName || nickname}
            onClose={() => setMenuRankingOpen(false)}
            variant="modal"
            local={showLocalRanking}
          />
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          FINISH / PODIUM RESULTS — 100% Unobstructed Center Trophy & Fireworks
          with Discrete Horizontal Bottom Standings Strip & Automatic Ranking Sync
      ────────────────────────────────────────────────────────────────── */}
      {hud && hud.phase === 'finished' && (() => {
        const bestLap = hud.bestLapTime;
        const canSubmitLap =
          bestLap !== null &&
          Number.isFinite(bestLap) &&
          bestLap >= MIN_VALID_LAP_SEC &&
          bestLap <= MAX_VALID_LAP_SEC;
        const currentWorldRecord = topLaps[0]?.bestLapSec ?? null;
        const isWorldRecordLap =
          Boolean(authUser) &&
          !leaderboardLoading &&
          canSubmitLap &&
          bestLap !== null &&
          (currentWorldRecord === null || bestLap <= currentWorldRecord + 0.001);

        const matchedRankIdx = authUser
          ? topLaps.findIndex((e) => e.userId === authUser.uid)
          : -1;
        const achievedRank = matchedRankIdx >= 0 ? matchedRankIdx + 1 : null;

        return (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between safe-hud-pad">
            {/* Slim Top Floating Victory Ribbon (keeps entire center trophy & fireworks sky 100% open!) */}
            <div className="flex items-start justify-between gap-2">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 sm:gap-3 bg-[#131D2B]/94 border-[2.5px] border-[#0F172A] rounded-2xl px-3 sm:px-4 py-1.5 sm:py-2 shadow-[0_5px_0_rgba(10,14,24,0.8)]">
                <div className="flex items-center gap-2">
                  <h2 className="font-display font-extrabold text-xl sm:text-2xl leading-none text-[#FACC15] drop-shadow-[0_2px_0_#0F172A]">
                    {hud.position}º lugar!
                  </h2>
                  {hud.raceSummary && <VictoryStarsBadge stars={hud.raceSummary.stars} />}
                  <span className="font-mono font-extrabold text-xs sm:text-sm text-white tabular-nums">
                    {formatTime(hud.raceTime)}
                  </span>
                </div>
                <div className="hidden min-[430px]:flex items-center gap-1.5 text-[11px] sm:text-xs font-display font-bold text-[#FDE68A] border-l border-white/15 pl-2.5 tabular-nums">
                  <span>Volta rápida: {formatTime(bestLap)}</span>
                </div>
                {isWorldRecordLap && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#FDE047] to-[#F59E0B] border border-[#0F172A] text-[#0F172A] text-[10px] font-display font-extrabold uppercase tracking-wide shadow-[0_2px_0_#0F172A]">
                    <Sparkles className="w-3 h-3" />
                    Recorde da pista!
                  </span>
                )}
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setVictoryRankingOpen((v) => !v)}
                  className={`border-[2.5px] border-[#0F172A] rounded-full px-3 sm:px-3.5 py-2 text-xs font-display font-extrabold flex items-center gap-1.5 shadow-[0_4px_0_#0F172A] active:translate-y-0.5 transition-all cursor-pointer whitespace-nowrap ${
                    victoryRankingOpen
                      ? 'bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#0F172A]'
                      : 'bg-gradient-to-b from-[#FDE047] to-[#D97706] text-[#0F172A]'
                  }`}
                >
                  <Trophy className="w-4 h-4 shrink-0" />
                  <span className="hidden min-[390px]:inline">Ranking Top 10</span>
                  {rankingEntries[0] && (
                    <span className="hidden md:inline font-mono text-[11px] bg-[#0F172A]/15 px-1.5 py-0.5 rounded-full tabular-nums">
                      #1 {formatTime(rankingEntries[0].bestLapSec)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Optional Right-Edge Top 10 Popover (never covers the center trophy!) */}
            {victoryRankingOpen && (
              <FastestLapLeaderboardPanel
                entries={rankingEntries}
                local={showLocalRanking}
                loading={leaderboardLoading}
                error={leaderboardError}
                currentUserId={authUser?.uid ?? null}
                nickname={cloudProfile?.displayName || nickname}
                onClose={() => setVictoryRankingOpen(false)}
                variant="side"
              />
            )}

            {/* Discrete Horizontal Bottom Strip — Lap Splits + Medals + Standings + Cloud Ranking + Actions */}
            <div className="pointer-events-auto w-full max-w-5xl mx-auto">
              <div
                className={`bg-[#131D2B]/94 border-[2.5px] border-[#0F172A] rounded-2xl shadow-[0_6px_0_rgba(10,14,24,0.85)] text-white ${
                  isShortLandscape ? 'px-2.5 py-1.5' : 'px-3 py-2 sm:px-4 sm:py-2.5'
                }`}
              >
                {/* Row 0: Lap Splits (V1/V2/V3) & Contextual Race Medals */}
                {hud.raceSummary && (
                  <VictorySummaryStrip summary={hud.raceSummary} compact={isShortLandscape} />
                )}

                {/* Row 1: Compact Horizontal Standings Chips */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {hud.standings.map((row) => (
                    <div
                      key={row.id}
                      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-xl border-2 text-xs min-w-0 ${
                        row.isPlayer
                          ? 'bg-gradient-to-r from-[#FEF3C7] to-[#FDE68A] border-[#0F172A] text-[#0F172A] font-extrabold'
                          : 'bg-[#0E1624]/90 border-[#0F172A] text-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display font-extrabold tabular-nums shrink-0">
                          {row.position}º
                        </span>
                        <CatAvatar name={row.name} color={row.color} size={20} className="shrink-0" />
                        <span className="truncate font-display font-bold">{row.name}</span>
                      </div>
                      <span
                        className={`text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                          row.isPlayer ? 'text-[#78350F]' : 'text-[#CBD5E1]'
                        }`}
                      >
                        {row.finishTime !== null ? formatTime(row.finishTime) : 'Na pista'}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Row 2: Automatic Online Ranking Feedback + Compact Action Buttons */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 border-t border-white/10 ${
                    isShortLandscape ? 'mt-1.5 pt-1.5' : 'mt-2 pt-2'
                  }`}
                >
                  {/* Automatic Cloud Sync Status (No Manual Save Button!) */}
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                    {autoSyncState === 'syncing' ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#0F172A]/80 border border-white/15 text-[#7DD3FC] text-xs font-display font-bold">
                        <span className="w-3 h-3 rounded-full border-2 border-[#7DD3FC]/35 border-t-[#7DD3FC] animate-spin shrink-0" />
                        <span>Sincronizando recorde com sua conta Google...</span>
                      </div>
                    ) : autoSyncState === 'new_record' ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#064E3B]/90 border-2 border-[#10B981] text-[#A7F3D0] text-xs font-display font-extrabold">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span className="tabular-nums">
                          Novo recorde salvo automaticamente ({formatTime(autoSyncPublishedLap ?? bestLap)})
                          {achievedRank ? ` · #${achievedRank} Online!` : ' no Ranking!'}
                        </span>
                      </div>
                    ) : autoSyncState === 'kept_previous' ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#0E1624]/90 border border-white/15 text-[#E2E8F0] text-xs font-display font-bold">
                        <Trophy className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                        <span className="tabular-nums">
                          Volta {formatTime(bestLap)} · Seu recorde:{' '}
                          <span className="text-[#FDE68A]">
                            {formatTime(autoSyncPublishedLap ?? cloudProfile?.bestLapSec ?? bestLap)}
                          </span>
                          {achievedRank ? ` (#${achievedRank} Online)` : ''}
                        </span>
                      </div>
                    ) : autoSyncState === 'error' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#FCA5A5]">
                          {autoSyncError || 'Falha ao sincronizar recorde.'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAutoSyncRetryNonce((n) => n + 1)}
                          className="px-2.5 py-1 rounded-lg border border-[#FACC15]/70 bg-[#1E293B] hover:bg-[#334155] text-[#FDE68A] text-[11px] font-display font-extrabold cursor-pointer"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#94A3B8] tabular-nums">
                        Volta rápida: {formatTime(bestLap)}
                      </span>
                    )}
                  </div>

                  {/* Race Action Buttons */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => engineRef.current?.returnToSelect()}
                      className="px-3 py-1.5 rounded-xl border-2 border-[#0F172A] bg-[#334155] hover:bg-[#475569] text-white font-display font-extrabold text-xs shadow-[0_3px_0_#0F172A] active:translate-y-0.5 transition-all whitespace-nowrap cursor-pointer"
                    >
                      Trocar piloto
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.startRace()}
                      className="px-3.5 py-1.5 rounded-xl border-2 border-[#0F172A] bg-gradient-to-b from-[#34D399] to-[#059669] hover:brightness-105 text-[#052E16] font-display font-extrabold text-xs shadow-[0_3px_0_#0F172A] active:translate-y-0.5 transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
                      Correr de novo
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
