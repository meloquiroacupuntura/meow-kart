import type * as THREE from 'three';

export type GamePhase = 'select' | 'countdown' | 'racing' | 'finished';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

/** Obstáculos da pista que podem ser desligados antes da corrida (true = ligado). */
export interface TrackHazardSettings {
  oil: boolean;
  water: boolean;
  yarn: boolean;
  /** Só no deserto: tempestade de areia */
  storm: boolean;
  /** Só no deserto: patas, pedras, chamas e vento */
  traps: boolean;
}

/** Pistas do jogo: a do vale (1) e a do deserto (2) */
export type TrackId = 'vale' | 'deserto';

export type SurfaceType = 'asphalt' | 'wood' | 'grass' | 'mud' | 'oil' | 'water' | 'boost';

export type WeatherKind = 'day' | 'night' | 'rain' | 'snow';

export interface CharacterStats {
  topSpeed: number; // max cruise speed in m/s
  acceleration: number; // forward acceleration in m/s^2
  handling: number; // steering responsiveness multiplier
  driftGrip: number; // drift charge rate multiplier
  weight: number; // collision knockback resistance
}

export type PilotId = 'pilot_1' | 'pilot_2' | 'pilot_3' | 'pilot_4';

export type AiArchetype = 'drafter' | 'drifter' | 'tactician' | 'charger';

export type CatItemKind = 'none' | 'yarn_homing' | 'catnip_shield' | 'turbo_fish' | 'milk_spill';

export interface RaceMedal {
  id: string;
  title: string;
  subtitle: string;
  tone: 'gold' | 'cyan' | 'emerald' | 'rose';
}

export interface RaceSummary {
  stars: 1 | 2 | 3;
  lapSplits: number[];
  bestLapIndex: number;
  medals: RaceMedal[];
  rocketStartHit: boolean;
  airTricks: number;
  slipstreams: number;
  itemHits: number;
  driftTurbos: number;
  cleanRace: boolean;
}

export interface CharacterSlot {
  id: PilotId;
  name: string;
  number: string;
  kartName: string;
  tagline: string;
  /**
   * Drop your custom GLB/GLTF file (character + kart combined) into:
   *   public/models/pilot_1.glb .. pilot_4.glb
   * The game loads it automatically and falls back to the built-in cartoon kart
   * whenever the file is not present yet.
   */
  modelUrl: string;
  /** Optional scale multiplier applied after auto-normalization. */
  modelScale?: number;
  /** Optional Y rotation (radians) if your GLB faces +X, -Z, etc. Default expects +Z or -Z forward. */
  modelYawOffset?: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  furColor: string;
  aiSkill: number;
  aiArchetype?: AiArchetype;
  preferredLane: number;
  stats: CharacterStats;
}

export interface KartInput {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  nitro: boolean;
  useItem?: boolean;
}

export interface TrackSample {
  s: number; // distance along track in meters
  t: number; // normalized [0, 1)
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  isBridge: boolean;
  isTunnel: boolean;
  isSpiral: boolean;
  isRamp: boolean;
  isJumpGap: boolean;
  hasLeftCurb: boolean;
  hasRightCurb: boolean;
  roadHalfWidth: number;
  leftWallInner?: number;
  rightWallInner?: number;
}

export interface HazardZone {
  id: string;
  type: 'mud' | 'oil' | 'water';
  s: number; // center distance along track
  lateral: number; // offset from center (m)
  length: number; // along track (m)
  width: number; // across track (m)
  position: THREE.Vector3;
  yaw: number;
  mesh: THREE.Mesh;
  enabled: boolean; // desligado = invisível e ignorado pela física e pelos bots
}

export interface BoostPad {
  id: string;
  s: number;
  lateral: number;
  length: number;
  width: number;
  strength: number;
  isLaunchPad?: boolean;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
}

export interface MinimapBlip {
  id: string;
  x: number; // normalized 0..1 on minimap
  y: number; // normalized 0..1 on minimap
  heading?: number; // world yaw in radians for directional arrow
  color: string;
  isPlayer: boolean;
}

export interface RaceStanding {
  id: string;
  name: string;
  number: string;
  color: string;
  position: number;
  gapMeters: number;
  isPlayer: boolean;
  finished: boolean;
  finishTime: number | null;
  bestLap: number | null;
}

export interface NitroPickup {
  id: string;
  s: number;
  lateral: number;
  position: THREE.Vector3;
  respawnTimer: number; // 0 = active
  mesh: THREE.Group;
}

export interface MinimapMeta {
  riverPath: Array<{ x: number; y: number }>;
  startPoint: { x: number; y: number };
  spiralPoint: { x: number; y: number };
  tunnelPoint: { x: number; y: number };
}

export type AlertKind =
  | 'turbo'
  | 'launch'
  | 'drift_blue'
  | 'drift_orange'
  | 'drift_purple'
  | 'nitro'
  | 'oil'
  | 'lap'
  | 'final_lap'
  | 'perfect_start'
  | 'respawn'
  | 'wrong_way'
  | 'yarn'
  | 'air_trick'
  | 'slipstream'
  | 'item_hit'
  | 'shield_block'
  | 'milk_slip'
  | 'turbo_fish'
  | 'rocket_stall';

export interface AlertEvent {
  id: number;
  kind: AlertKind;
  text: string;
  combo: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  paused: boolean;
  countdownValue: number; // 3, 2, 1, 0 ("GO!")
  countdownLabel: string;
  weather: WeatherKind;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  speedKmh: number;
  nitro: number; // 0..100
  nitroActive: boolean;
  nitroArmed: boolean;
  fps: number;
  driftTier: 0 | 1 | 2 | 3; // 0 none, 1 blue, 2 orange, 3 purple
  surface: SurfaceType;
  raceTime: number;
  currentLapTime: number;
  bestLapTime: number | null;
  savedBestLap: number | null;
  savedBestRace: number | null;
  wrongWay: boolean;
  airborne: boolean;
  boostBanner: string | null;
  alert: AlertEvent | null;
  comboCount: number;
  rocketGauge: number; // 0..1 during countdown
  rocketSweetSpot: boolean;
  slipstreamCharge: number; // 0..1 while drafting
  airTrickAvailable: boolean;
  heldItem: CatItemKind;
  rouletteItem: CatItemKind;
  rouletteActive: boolean;
  shieldActive: boolean;
  shieldRemaining: number; // 0..1
  speedLinesIntensity: number; // 0..1
  lapSplits: number[];
  raceSummary: RaceSummary | null;
  minimapPath: Array<{ x: number; y: number }>;
  minimapMeta: MinimapMeta;
  minimapBlips: MinimapBlip[];
  standings: RaceStanding[];
  muted: boolean;
  musicVolume: number;
  sfxVolume: number;
  ps5Enabled: boolean;
  brightness: number;
  gamepadSensitivity: number;
  keyboardSensitivity: number;
  cameraDistance: CameraDistanceMode;
  rumbleEnabled: boolean;
  steeringAssist: boolean;
  performanceMode: PerformanceMode;
  selectedPilotId: PilotId;
  difficulty: BotDifficulty;
  /** Escolha para a próxima largada: a da sala online ou, fora dela, a preferência local. */
  trackHazards: TrackHazardSettings;
  trackId: TrackId;
  pilotModelStatus: Record<PilotId, 'default' | 'loading' | 'custom' | 'error'>;
  gamepadName: string | null;
  onlineConnected: boolean;
  onlineSelfId: string | null;
  onlineRoom: {
    code: string;
    hostId: string;
    phase: 'lobby' | 'countdown' | 'racing' | 'finished';
    difficulty: BotDifficulty;
    players: Array<{
      id: string;
      name: string;
      pilotId: PilotId;
      color: string;
      slot: number;
    }>;
  } | null;
  publicRooms: Array<{
    code: string;
    trackId: TrackId;
    hostName: string;
    playerCount: number;
    maxPlayers: number;
    phase: 'lobby' | 'countdown' | 'racing' | 'finished';
    difficulty: BotDifficulty;
    createdAt: number;
  }>;
  onlineError: string | null;
}

export interface PersistedRecords {
  bestLap: number | null;
  bestRace: number | null;
  winsByPilot: Record<PilotId, number>;
}

export type CameraDistanceMode = 'close' | 'normal' | 'far';

export type PerformanceMode = 'auto' | 'high' | 'light';

export type PerformanceTier = 'high' | 'balanced' | 'light';

export type DiagnosticCategory = 'physics' | 'render' | 'assets' | 'input';

export interface AutoFixEvent {
  id: number;
  category: DiagnosticCategory;
  message: string;
  timestamp: number;
}

export interface EngineHealthSnapshot {
  preferredMode: PerformanceMode;
  activeTier: PerformanceTier;
  fpsAverage: number;
  frameTimeMs: number;
  webglStatus: 'ok' | 'recovered' | 'context_lost';
  totalAutoFixes: number;
  recentFixes: AutoFixEvent[];
  lastAuditAt: number | null;
  lastAuditSummary: string | null;
}

