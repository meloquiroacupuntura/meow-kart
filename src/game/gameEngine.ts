import { CinematicPipeline } from './cinematicPipeline';
import { bakeCloudCube } from './skyClouds';
import { upgradeSurfaceMaps, WetRoadReflection, createSoftDot } from './visualUpgrades';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAX_SPEED_KMH, PLAYABLE_CHARACTERS, SPEED_KMH_SCALE } from './characters';
import { SoundEngine } from './audio';
import {
  buildProceduralKart,
  disposeKartRig,
  loadCustomKartModel,
  updateCatDriverAnimation,
  type CatDriverAnimInput,
  type KartVisualRig,
} from './kartBuilder';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildTrack, savePreferredTrack } from './trackCatalog';
import { FINISH_S, type TrackData } from './trackCore';
import { loadAndPlaceGlbTrees, type LoadedTreeForest } from './treeLoader';
import {
  loadAndPlaceSceneryProps,
  PODIUM_FOURTH_SPOT,
  PODIUM_STEPS,
  TROPHY_HEIGHT,
  TROPHY_STAND_TOP_Y,
  type LoadedSceneryProps,
} from './sceneryPropsLoader';
import {
  PILOTS_PACK_URLS,
  prefetchGlbPack,
  preloadAllGamePacks,
  promoteGlbPriority,
  setGlbQueueRacingMode,
  subscribePackDownloadProgress,
  type GlbPriority,
} from './glbQueue';
import {
  MultiplayerClient,
  type PublicRoomSummary,
  type RemoteKartState,
  type RoomState,
} from './netClient';
import { detectMobileOrTablet, EngineWatchdog, type PerformanceBudget } from './engineWatchdog';
import {
  CAT_ITEM_CYCLE,
  createCatnipShieldMesh,
  createHomingYarnMesh,
  createMilkSpillMesh,
  disposeObject3DTree,
  evaluateRaceSummary,
  rollWeightedCatItem,
  type MilkSpillHazard,
  type TrackItemBoxSystem,
  type YarnProjectile,
} from './catItems';
import { createTrackItemBoxes } from './catItemBox';
import type {
  AiArchetype,
  AlertEvent,
  AlertKind,
  BotDifficulty,
  CameraDistanceMode,
  CatItemKind,
  EngineHealthSnapshot,
  GamePhase,
  HudSnapshot,
  KartInput,
  MinimapBlip,
  PerformanceMode,
  PersistedRecords,
  PilotId,
  RaceStanding,
  RaceSummary,
  SurfaceType,
  TrackId,
  TrackHazardSettings,
  WeatherKind,
} from './types';
import { DEFAULT_TRACK_HAZARDS, loadTrackHazards, saveTrackHazards } from './trackHazards';

const STORAGE_KEY = 'meow_grand_prix_records_v1';
const AUDIO_PREFS_KEY = 'meow_kart_audio_prefs_v1';
const PS5_PREF_KEY = 'meow_kart_ps5_enabled_v1';
const DISPLAY_HANDLING_PREFS_KEY = 'meow_kart_display_handling_v1';
export interface AssetLoadingState {
  progress: number; // 0..100
  stageLabel: string;
  ready: boolean;
  error: string | null;
}

const TOTAL_LAPS = 3;
const MAX_PARTICLES = 140;
const MAX_SPARKS = 100;
const MAX_SKIDMARKS = 200;
/** Direção do sol no céu e de onde vem a luz: no deserto ele está mais baixo, com sombras longas */
const SUN_BY_TRACK: Record<TrackId, THREE.Vector3> = {
  vale: new THREE.Vector3(0.46, 0.52, 0.72).normalize(),
  deserto: new THREE.Vector3(0.66, 0.36, 0.66).normalize(),
};
const VALE_SUN_OFFSET = new THREE.Vector3(48, 72, 52);
const DESERT_SUN_OFFSET = new THREE.Vector3(66, 50, 66);
const STORM_DAY = new THREE.Color(0xc98f4e);
const STORM_NIGHT = new THREE.Color(0x3a2b1e);
const MAX_NITRO = 50; // Halved nitro reserve for sharper, tactical bursts
const YARN_RADIUS = 2.7;
const ITEM_BOX_RESPAWN = 6; // s até a caixa de itens coletada voltar

// Pre-allocated module-level math helpers (ZERO GC allocations in render/physics loop!)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _catAnimInput: CatDriverAnimInput = {
  steerAngle: 0,
  driftDir: 0,
  driftTier: 0,
  forwardVel: 0,
  speedNorm: 0,
  accelerating: false,
  braking: false,
  boostActive: false,
  nitroActive: false,
  airborne: false,
  vy: 0,
  suspVel: 0,
  oilSpinning: false,
  roughSurface: false,
  celebration: 0,
  animTime: 0,
};
const _vec3C = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _forwardZ = new THREE.Vector3(0, 0, 1);
const _scaleVec = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _flatQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

interface RacerState {
  id: string;
  name: string;
  number: string;
  color: string;
  isPlayer: boolean;
  rig: KartVisualRig;
  position: THREE.Vector3;
  // True 2D world velocity for natural Mario Kart-style lateral drift & surface grip
  vx: number;
  vz: number;
  heading: number; // radians (0 = +Z)
  speed: number; // signed forward speed component (m/s)
  vy: number; // vertical velocity for jumps
  airborne: boolean;
  steerAngle: number; // smoothed front wheel steering radians
  smoothedSteer: number; // progressive smoothed steering [-1..1] for silky PC & gamepad response
  driftDir: -1 | 0 | 1;
  lastDriftDir: -1 | 0 | 1;
  driftExitTimer: number;
  driftHopBuffer: number; // grace window (s) when pressing Drift slightly before steering
  lastDriftButton: boolean;
  driftCharge: number; // seconds
  driftTier: 0 | 1 | 2 | 3;
  driftSlipVisual: number;
  /** Ângulo de derrapagem (rad): a carroceria aponta para dentro da curva, com inércia */
  driftSlip: number;
  driftSlipVel: number;
  driftYawRate: number;
  driftTime: number;
  driftFlickTimer: number;
  driftBonusTimer: number;
  /** Rampa de velocidade do turbo: alvo (m/s) e tempo restante (s) */
  surgeTarget: number;
  surgeTimer: number;
  driftPulseTimer: number;
  driftPulseDuration: number;
  driftPulseColor: number;
  driftBoostColor: number;
  driftSquash: number;
  boostRecoil: number;
  celebrationTimer: number;
  lastRank: number;
  lastSkidEmit: number;
  nitro: number; // 0..100
  nitroActive: boolean;
  boostTimer: number;
  boostBonus: number;
  oilSpinTimer: number;
  spinVisualAngle: number;
  bumpRoll: number;
  waterSfxCooldown: number;
  surface: SurfaceType;
  wheelSpin: number;
  // Suspension spring-damper
  suspOffset: number;
  suspVel: number;
  /** Tempo restante do pulinho visual de entrada no drift */
  driftHopT?: number;
  pitchVisual: number;
  rollVisual: number;
  // Race progress
  trackS: number;
  lastS: number;
  lap: number;
  checkpointMask: number; // bits 0,1,2 for 25%, 50%, 75%
  totalProgress: number;
  currentLapStart: number;
  bestLap: number | null;
  finished: boolean;
  finishTime: number | null;
  // Stats & AI
  topSpeed: number;
  acceleration: number;
  handling: number;
  driftGrip: number;
  weight: number;
  aiSkill: number;
  aiArchetype: AiArchetype;
  aiLane: number;
  aiLaneTimer: number;
  aiAggroTimer: number;
  aiAggroCooldown: number;
  aiItemCooldown: number;
  hitCooldown: number;
  wrongWay: boolean;
  // AAA Adrenaline & Cat Items state
  heldItem: CatItemKind;
  rouletteTimer: number;
  rouletteStep: number;
  roulettePreview: CatItemKind;
  shieldTimer: number;
  shieldMesh: THREE.Group | null;
  airTrickDone: boolean;
  airTrickSpin: number;
  airTrickPendingBoost: boolean;
  slipstreamCharge: number;
  slipstreamCooldown: number;
  stallTimer: number;
  lapSplits: number[];
  // Respawn disappear/reappear state
  respawnTimer: number;
  invulnTimer: number;
  respawnTargetS: number;
  stuckTimer: number;
  // Online remote interpolation & host-synced bots
  isRemote?: boolean;
  isOnlineBot?: boolean;
  remoteTarget?: RemoteKartState | null;
}

interface ParticleData {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  active: boolean;
}

interface SparkData {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: number;
  life: number;
  maxLife: number;
  lengthScale: number;
  widthScale: number;
  gravity: number;
  active: boolean;
}

type GiantYarnState = 'idle' | 'falling' | 'bouncing' | 'rolling';

interface FallingYarnInstance {
  ballGroup: THREE.Group;
  warningGroup: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  shadowDisc: THREE.Mesh;
  state: GiantYarnState;
  cooldown: number;
  timer: number;
  targetS: number;
  targetLat: number;
  basePos: THREE.Vector3;
  rightVec: THREE.Vector3;
  upVec: THREE.Vector3;
  pos: THREE.Vector3;
  vy: number;
  bounceCount: number;
  rollDir: number;
  lateralOffset: number;
  scale: number;
}

const recordsKey = (track: TrackId): string => (track === 'vale' ? STORAGE_KEY : `${STORAGE_KEY}_${track}`);

function loadRecords(track: TrackId): PersistedRecords {
  try {
    const raw = localStorage.getItem(recordsKey(track));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedRecords>;
      return {
        bestLap: typeof parsed.bestLap === 'number' ? parsed.bestLap : null,
        bestRace: typeof parsed.bestRace === 'number' ? parsed.bestRace : null,
        winsByPilot: {
          pilot_1: parsed.winsByPilot?.pilot_1 ?? 0,
          pilot_2: parsed.winsByPilot?.pilot_2 ?? 0,
          pilot_3: parsed.winsByPilot?.pilot_3 ?? 0,
          pilot_4: parsed.winsByPilot?.pilot_4 ?? 0,
        },
      };
    }
  } catch {
    // ignore storage errors
  }
  return { bestLap: null, bestRace: null, winsByPilot: { pilot_1: 0, pilot_2: 0, pilot_3: 0, pilot_4: 0 } };
}

function saveRecords(rec: PersistedRecords, track: TrackId): void {
  try {
    localStorage.setItem(recordsKey(track), JSON.stringify(rec));
  } catch {
    // ignore storage errors
  }
}

// Roteiro da câmera na cena final (segundos desde a chegada)
const VICTORY_PODIUM_SEC = 5.5; // começa a ir do pódio para a taça
const VICTORY_TROPHY_IN_SEC = 8.3; // chegou na taça
const VICTORY_CLOSEUP_SEC = 12.5; // close da taça fechado
const VICTORY_TROPHY_OUT_SEC = 15.5; // começa a voltar
const VICTORY_END_SEC = 18.8; // de volta ao pódio, onde fica
const DRIFT_HOP_TIME = 0.28;

/**
 * AJUSTE FINO da direção e do drift. As taxas (1/s) entram em exp(-taxa * dt), então o
 * comportamento é o mesmo em qualquer FPS: taxa maior = resposta mais rápida.
 */
const HANDLING = {
  // Direção
  steerBite: 0.46, // quanto o volante já vira no primeiro quadro (0..1)
  steerReverseBite: 0.65, // idem, ao inverter o lado
  steerRamp: 21, // subida até o volante cheio
  steerReverseRamp: 28,
  steerReturn: 30, // volta ao centro ao soltar
  analogResponse: 46, // seguimento do analógico e do toque
  turnRate: 2.74, // giro máximo fora do drift (rad/s), vezes o handling do gato
  highSpeedCalm: 0.004, // quanto o giro diminui por m/s acima de 24
  highSpeedCalmMax: 0.1,

  // Aderência
  gripAsphalt: 23.5, // maior = o kart segue mais o bico
  gripStraight: 26, // com o volante solto
  gripCounterExit: 28, // saindo do drift para o outro lado
  gripDrift: 13.5,
  corneringSlide: 0.3, // 0 = anda em trilhos; 1 = escorrega com toda a inércia
  corneringSlideMax: 4.5, // m/s

  // Drift
  driftMinSpeedEnter: 7, // m/s para entrar
  driftMinSpeedHold: 4.5, // m/s para manter (menor, para não ligar e desligar)
  driftArcNeutral: 1.28, // giro sem direcional (rad/s, vezes o handling)
  driftArcInside: 2.2, // virando para dentro
  driftArcCounter: 0.3, // contraesterçando
  driftArcTighten: 0.35, // giro extra para dentro depois de driftTightenTime
  driftTightenTime: 1.8,
  driftYawResponse: 13, // rapidez com que o giro acompanha o direcional
  driftAngle: 0.42, // ângulo da carroceria sem direcional (rad)
  driftAngleInside: 0.2, // a mais, virando para dentro
  driftAngleCounter: 0.22, // a menos, contraesterçando
  driftAngleTighten: 0.08,
  driftSpring: 85, // mola do ângulo durante o drift
  driftSpringDamping: 16.6,
  driftExitSpring: 110, // mola da volta ao centro
  driftExitSpringDamping: 19,
  driftVisualResponse: 18, // atraso do modelo em relação ao ângulo real
  driftSlide: 0.055, // deslize para fora, em fração da velocidade
  driftSlideInside: 0.095,
  driftSlideCounter: 0.02,
  driftSlideMax: 3, // m/s
  driftCruiseRate: 5, // acelerando no drift, rapidez com que recupera a velocidade de curva
  driftSwapHold: 1.1, // s segurando o lado oposto até o drift trocar de lado

  // Turbo (saída do drift, vácuo, manobra e peixe): ganha velocidade em rampa, sem salto
  surgeRate: 12,
  surgeTime: 0.35, // s
} as const;

export class MeowGrandPrixEngine {
  private cinema: CinematicPipeline | null = null;
  private wetRoad: WetRoadReflection | null = null;
  /** Um mapa de ambiente por clima, gerado uma única vez durante o carregamento. */
  private skyEnvByWeather = new Map<WeatherKind, THREE.WebGLRenderTarget>();
  /** Um exemplar oculto de cada item: mantém os shaders vivos entre um uso e outro. */
  private itemPrototypes = new THREE.Group();
  private prewarming = false;
  private sunDirection = new THREE.Vector3();
  private baseFogDensity = 0.00165;
  private readonly baseFogColor = new THREE.Color();
  private stormNotice: string | null = null;
  private trackSwap: Promise<void> = Promise.resolve();
  private moonDirection = new THREE.Vector3(-0.42, 0.44, 0.79).normalize();
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private isMobileOrTablet: boolean;
  private textures: ProceduralTextureSet;
  private track: TrackData;
  private sound = new SoundEngine();
  private hemiLight!: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private skyDome!: THREE.Mesh;
  private skyUniforms!: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uNightFactor: { value: number };
    uOvercastFactor: { value: number };
    uGolden: { value: number };
    uDust: { value: number };
    uLinearOut: { value: number };
    uEnvPass: { value: number };
    uClouds: { value: THREE.CubeTexture | null };
  };
  private cloudCubes: { fair: THREE.WebGLCubeRenderTarget; overcast: THREE.WebGLCubeRenderTarget } | null = null;
  private weather: WeatherKind = 'day';
  private goBannerTimer = 0;
  private rainLines: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;
  private snowPoints: THREE.Points | null = null;
  private snowPositions: Float32Array | null = null;
  private snowSeeds: Float32Array | null = null;
  private glbForest: LoadedTreeForest | null = null;
  private glbSceneryProps: LoadedSceneryProps | null = null;
  private useLeanAssetsFlag = false;
  private backgroundAssetsStarted = false;

  private phase: GamePhase = 'select';
  private paused = false;
  private difficulty: BotDifficulty = 'medium';
  /** Preferência salva deste jogador (a sala online pode usar outra). */
  private preferredHazards: TrackHazardSettings = loadTrackHazards();
  /** O que está valendo na pista agora; durante a corrida, fica o valor da largada. */
  private activeHazards: TrackHazardSettings = DEFAULT_TRACK_HAZARDS;
  private selectedPilotId: PilotId = 'pilot_1';
  private pilotModelStatus: Record<PilotId, 'default' | 'loading' | 'custom' | 'error'> = {
    pilot_1: 'custom',
    pilot_2: 'custom',
    pilot_3: 'custom',
    pilot_4: 'custom',
  };
  private customModelFoundAtUrl: Partial<Record<PilotId, string>> = {
    pilot_1: PLAYABLE_CHARACTERS[0].modelUrl,
    pilot_2: PLAYABLE_CHARACTERS[1].modelUrl,
    pilot_3: PLAYABLE_CHARACTERS[2].modelUrl,
    pilot_4: PLAYABLE_CHARACTERS[3].modelUrl,
  };
  private rebuildGen = 0;
  private pilotRigPool = new Map<PilotId, { rig: KartVisualRig; status: 'default' | 'custom' | 'error' }>();
  private pilotRigInFlight = new Map<
    PilotId,
    Promise<{ rig: KartVisualRig; status: 'default' | 'custom' | 'error' }>
  >();
  private pooledRigsSet = new Set<KartVisualRig>();

  private racers: RacerState[] = [];
  private playerIndex = 0;

  // Input state
  private keys = new Set<string>();
  private touchInput: KartInput = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  };
  private gamepadName: string | null = null;
  private gamepadEnabled = true;
  private touchSteer = 0; // -1..1 from virtual touch joystick (left = +, right = -)
  private analogSteer = 0; // -1..1 combined analog steering (gamepad or virtual joystick)
  private analogThrottle = 0; // 0..1 progressive R2/RT throttle or 1 for digital press
  private analogBrake = 0; // 0..1 progressive L2/LT brake or 1 for digital press
  private activeSteerSource: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';
  private gamepadLookBack = false;
  private brightness = 1.0; // 0.65..1.45 live 3D exposure multiplier
  private weatherBaseExposure = 1.08;
  private weatherBaseHemiIntensity = 1.25;
  private weatherBaseSunIntensity = 2.55;
  private gamepadSensitivity = 1.0; // 0.6..1.5 steering responsiveness
  private keyboardSensitivity = 1.0; // 0.6..1.5 steering responsiveness
  private cameraDistance: CameraDistanceMode = 'normal';
  private rumbleEnabled = true;
  private steeringAssist = true;
  private lastGamepadOptions = false;
  private activeGamepadIndex: number | null = null;
  private nitroToggled = false;
  private lastPlayerThrottle = false;
  private anyBotRamming = false;
  private smoothedSpeedKmh = 0;
  private speedListener: ((speedKmh: number, isLit: boolean, boostIntensity: number) => void) | null = null;

  // Online multiplayer client
  private net: MultiplayerClient;
  private onlineConnected = false;
  private onlineSelfId: string | null = null;
  private onlineRoom: RoomState | null = null;
  private publicRooms: PublicRoomSummary[] = [];
  private onlineError: string | null = null;
  private playerNickname = 'Piloto';

  // Race timing & dopamine combo state
  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private raceTime = 0;
  private boostBanner: string | null = null;
  private boostBannerTimer = 0;
  private activeAlert: AlertEvent | null = null;
  private alertSeq = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private cameraShake = 0;
  private camYawSmoothed = 0;
  private camBankSmoothed = 0;
  private orbitAngle = 0;
  private showcaseInitialized = false;
  private animTime = 0;
  private records: PersistedRecords;

  // Pre-allocated collision FX pair buffers (zero allocations per frame!)
  private fxPairA = new Int16Array(32);
  private fxPairB = new Int16Array(32);

  // Camera damping
  private camPos = new THREE.Vector3(24, 9, 100);
  private camLook = new THREE.Vector3(-12, 3, 92);

  // Optimized single-draw-call InstancedMesh pools for cel-shaded puffy smoke clouds, razor-sharp anime sparks & discreet dark rubber skids
  private particleMesh!: THREE.InstancedMesh;
  private particleGeo = new THREE.SphereGeometry(0.36, 10, 8);
  private particleMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private particles: ParticleData[] = [];
  private particleCursor = 0;

  private sparkMesh!: THREE.InstancedMesh;
  private sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
  private sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private sparks: SparkData[] = [];
  private sparkCursor = 0;

  private skidMesh!: THREE.InstancedMesh;
  private skidTex!: THREE.CanvasTexture;
  private skidGeo = new THREE.PlaneGeometry(0.56, 2.35);
  private skidMat!: THREE.MeshBasicMaterial;
  private skidCursor = 0;
  private lastAppliedFov = 62;

  // AAA Mario Kart 8 Systems: Cat Item Boxes, Projectiles, Milk Spills, Water Screen Splash & Race Telemetry
  private itemBoxSystem!: TrackItemBoxSystem;
  private yarnProjectiles: YarnProjectile[] = [];
  private milkSpills: MilkSpillHazard[] = [];
  private projectileSeq = 0;
  private rocketGauge = 0;
  private rocketSweetSpot = false;
  private rocketOverrevTime = 0;
  private speedLinesIntensity = 0;
  private waterSplashIntensity = 0;
  private waterSplashListener: ((intensity: number) => void) | null = null;
  private loadingProgressState: AssetLoadingState = {
    progress: 0,
    stageLabel: 'Baixando pilotos e pista 3D...',
    ready: false,
    error: null,
  };
  private loadingProgressListener: ((state: AssetLoadingState) => void) | null = null;
  private lastGamepadItem = false;
  private raceSummary: RaceSummary | null = null;
  private raceTelemetry = {
    rocketStartHit: false,
    airTricks: 0,
    slipstreams: 0,
    itemHits: 0,
    shieldBlocks: 0,
    driftTurbos: 0,
    hardHits: 0,
  };

  // Giant falling dodgeable yarn balls dynamic hazards (4 staggered instances)
  private giantYarns: FallingYarnInstance[] = [];
  private yarnWoolTextures: THREE.CanvasTexture[] = [];

  // Victory podium fireworks burst system (active while phase === 'finished')
  private fireworksPoints: THREE.Points | null = null;
  private fireworksTexture: THREE.CanvasTexture | null = null;
  private fireworksFlashLight: THREE.PointLight | null = null;
  private fireworksFlashIntensity = 0;
  private fireworksPos: Float32Array | null = null;
  private fireworksVel: Float32Array | null = null;
  private fireworksCol: Float32Array | null = null;
  private fireworksLife: Float32Array | null = null;
  private fireworksMaxLife: Float32Array | null = null;
  private fireworksDrag: Float32Array | null = null;
  private fireworksGravity: Float32Array | null = null;
  private fireworkBurstTimer = 0;
  private fireworkSoundCooldown = 0;
  private fireworkCursor = 0;
  private fireworkRockets: Array<{
    active: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    fuse: number;
    trailTimer: number;
    colorA: number;
    colorB: number;
    pattern: 0 | 1 | 2 | 3;
  }> = [];
  private victoryElapsed = 0;
  /** Corredores na ordem da classificação final; preenchido ao montar o pódio. */
  private podiumRacers: RacerState[] = [];

  // Live FPS counter (updated every >= 0.5s)
  private fpsFrameCount = 0;
  private fpsAccumTime = 0;
  private currentFps = 60;

  // Loop management
  private frameId = 0;
  private lastTimestamp = 0;
  private smoothedDt = 1 / 60;
  private lastHudEmit = 0;
  private disposed = false;
  private contextLost = false;
  private watchdog: EngineWatchdog;
  private perfBudget: PerformanceBudget;
  private particleThrottleCursor = 0;
  private sparkThrottleCursor = 0;
  private shadowFrameCounter = 0;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    private trackId: TrackId
  ) {
    this.records = loadRecords(trackId);
    this.sunDirection.copy(SUN_BY_TRACK[trackId]);
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Software WebGL detection (never user agent!)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.isMobileOrTablet = detectMobileOrTablet();
    const useLeanAssets = this.isSoftwareGl || this.isMobileOrTablet;

    this.watchdog = new EngineWatchdog(this.isSoftwareGl, this.isMobileOrTablet);
    this.perfBudget = this.watchdog.getBudget();

    this.renderer = new THREE.WebGLRenderer({
      // Com o pós-processamento ligado o MSAA já acontece no alvo HDR; na tela seria custo dobrado
      antialias: !this.isSoftwareGl && this.perfBudget.tier === 'light',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    // Crisp Retina pixelRatio cap (up to 1.85-2.0x on phones/tablets) with zero blur
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, this.perfBudget.maxPixelRatio) * this.perfBudget.renderScale
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.perfBudget.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Scene + crisp vibrant championship daylight atmosphere fog blending into sunlit horizon
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87c7f8);
    this.scene.fog = new THREE.FogExp2(0xbfe2fc, 0.00165);

    // Vibrant Outdoor Championship Daylight Sky Dome
    // (cerulean zenith -> clear azure mid -> warm sunlit horizon, golden sun + Mie corona, fluffy drifting cumulus clouds)
    this.skyUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDirection },
      uGolden: { value: 0 },
      uDust: { value: 0 },
      uNightFactor: { value: 0 },
      uOvercastFactor: { value: 0 },
      uLinearOut: { value: 0 },
      uEnvPass: { value: 0 },
      uClouds: { value: null },
    };
    this.bakeClouds();

    const skyGeo = new THREE.SphereGeometry(420, 28, 20);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform float uNightFactor;
        uniform float uOvercastFactor;
        uniform float uGolden;
        uniform float uDust;
        uniform float uLinearOut;
        uniform float uEnvPass;
        uniform samplerCube uClouds;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // 1. Vibrant daylight sky blended toward overcast storm/snow or moonlit indigo night
          vec3 dayZenith  = vec3(0.130, 0.330, 0.720);
          vec3 dayMid     = vec3(0.360, 0.600, 0.900);
          vec3 dayHorizon = vec3(0.850, 0.895, 0.950);
          // Fim de tarde dourado do deserto
          dayZenith  = mix(dayZenith,  vec3(0.255, 0.400, 0.640), uGolden);
          dayMid     = mix(dayMid,     vec3(0.760, 0.690, 0.590), uGolden);
          dayHorizon = mix(dayHorizon, vec3(0.985, 0.800, 0.540), uGolden);

          vec3 overcastZenith  = vec3(0.28, 0.34, 0.42);
          vec3 overcastMid     = vec3(0.46, 0.53, 0.62);
          vec3 overcastHorizon = vec3(0.66, 0.72, 0.80);

          vec3 nightZenith  = vec3(0.015, 0.032, 0.095);
          vec3 nightMid     = vec3(0.042, 0.075, 0.185);
          vec3 nightHorizon = vec3(0.11, 0.16, 0.30);

          vec3 zenithCol  = mix(mix(dayZenith, overcastZenith, uOvercastFactor), nightZenith, uNightFactor);
          vec3 midSkyCol  = mix(mix(dayMid, overcastMid, uOvercastFactor), nightMid, uNightFactor);
          vec3 horizonCol = mix(mix(dayHorizon, overcastHorizon, uOvercastFactor), nightHorizon, uNightFactor);

          vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.32, h));
          col = mix(col, zenithCol, smoothstep(0.22, 0.90, h));

          float sunDot = max(dot(dir, uSunDir), 0.0);

          // Daylight warm haze & sun disc (faded when overcast or night)
          float dayVis = (1.0 - uNightFactor) * (1.0 - uOvercastFactor * 0.85);
          col += vec3(0.28, 0.22, 0.12) * pow(sunDot, 5.0) * (1.0 - h * 0.35) * dayVis;
          col += vec3(0.14, 0.13, 0.10) * pow(1.0 - h, 5.0) * 0.55 * dayVis;
          float sunDisc = smoothstep(0.9984, 0.9991, sunDot);
          float sunGlowInner = pow(sunDot, 72.0) * 0.85;
          float sunGlowOuter = pow(sunDot, 14.0) * 0.28;
          col += vec3(1.00, 0.92, 0.72) * sunGlowInner * dayVis;
          col += vec3(1.00, 0.86, 0.62) * sunGlowOuter * dayVis;
          col = mix(col, vec3(1.00, 0.98, 0.90) * 1.25, sunDisc * dayVis);

          // Moonlit glowing full moon & stars during night mode
          if (uNightFactor > 0.01 && dir.y > 0.02) {
            vec3 moonDir = normalize(vec3(-0.42, 0.44, 0.79));
            float moonDot = max(dot(dir, moonDir), 0.0);
            float moonDisc = smoothstep(0.9974, 0.9981, moonDot);
            float moonHalo = pow(moonDot, 42.0) * 0.65 + pow(moonDot, 10.0) * 0.18;
            col += vec3(0.68, 0.80, 1.0) * moonHalo * uNightFactor;
            col = mix(col, vec3(0.96, 0.97, 1.00) * 1.18, moonDisc * uNightFactor);

            // Crisp twinkling night stars
            vec2 starUv = floor((dir.xz / (dir.y + 0.32)) * 185.0);
            float sRnd = hash21(starUv);
            if (sRnd > 0.9935) {
              float twinkle = 0.55 + 0.45 * sin(uTime * 2.8 + sRnd * 900.0);
              float starFade = smoothstep(0.06, 0.32, dir.y);
              col += vec3(0.88, 0.93, 1.0) * twinkle * starFade * uNightFactor * 1.35;
            }
          }

          // 3. Nuvens volumosas pré-calculadas, girando bem devagar com o vento
          if (dir.y > 0.0) {
            float a = uTime * 0.0035;
            float ca = cos(a), sa = sin(a);
            vec4 cl = textureCube(uClouds, vec3(ca * dir.x - sa * dir.z, dir.y, sa * dir.x + ca * dir.z));

            vec3 dayBase = vec3(0.62, 0.69, 0.79);
            vec3 dayLit  = vec3(1.00, 0.985, 0.955);
            vec3 ovBase  = vec3(0.36, 0.40, 0.46);
            vec3 ovLit   = vec3(0.72, 0.76, 0.81);
            vec3 ntBase  = vec3(0.045, 0.06, 0.12);
            vec3 ntLit   = vec3(0.25, 0.30, 0.44);

            vec3 cloudBase = mix(mix(dayBase, ovBase, uOvercastFactor), ntBase, uNightFactor);
            vec3 cloudLit  = mix(mix(dayLit, ovLit, uOvercastFactor), ntLit, uNightFactor);
            vec3 cloudCol = mix(cloudBase, cloudLit, smoothstep(0.12, 0.92, cl.r));
            // Contorno dourado nas bordas perto do sol
            cloudCol += vec3(1.0, 0.86, 0.62) * cl.g * pow(sunDot, 8.0) * 0.55 * dayVis;
            cloudCol = mix(cloudCol, cloudCol * vec3(1.06, 0.88, 0.68), uGolden * dayVis);
            // Perto do horizonte a nuvem se mistura com a névoa do ar
            cloudCol = mix(horizonCol, cloudCol, smoothstep(0.02, 0.30, dir.y));
            col = mix(col, cloudCol, cl.a * mix(0.96, 0.85, uNightFactor));
          }

          // Smooth ground-horizon blend below eye level
          if (dir.y < 0.0) {
            vec3 groundBlend = mix(vec3(0.56, 0.56, 0.53), vec3(0.06, 0.08, 0.12), uNightFactor);
            col = mix(horizonCol, groundBlend, clamp(-dir.y * 4.5, 0.0, 1.0));
          }

          // Dentro da tempestade o céu some atrás da areia
          col = mix(col, vec3(0.78, 0.565, 0.335) * (1.0 - 0.72 * uNightFactor), uDust);

          if (uLinearOut > 0.5) {
            // Saída HDR linear: o sol passa de 1.0 e alimenta bloom, raios e reflexos
            col = pow(max(col, 0.0), vec3(2.2)) * 1.18;
            col += vec3(6.0, 5.0, 3.4) * smoothstep(0.9984, 0.9991, sunDot) * (1.0 - uNightFactor) * (1.0 - uOvercastFactor);
          }
          // A luz ambiente vem deste céu: sem equilibrar o branco, ela tinge a pista de azul-esverdeado
          if (uEnvPass > 0.5) {
            col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), 0.7 * (1.0 - uNightFactor * 0.6));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.position.set(14, 0, 12);
    this.scene.add(this.skyDome);

    // Studio RoomEnvironment PMREM reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera (far plane widened so the 420m sky dome never clips)
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.4, 780);

    // Vibrant Outdoor Championship Daylight Lighting: sky-blue zenith + lush meadow bounce + golden sun key
    this.hemiLight = new THREE.HemisphereLight(0xa5dcff, 0x457838, 1.38);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff6e3, 2.72);
    this.sunLight.position.set(55, 88, 65);
    this.sunLight.castShadow = !this.isSoftwareGl && this.perfBudget.enableShadows;
    const shadowRes = this.isSoftwareGl ? 512 : this.isMobileOrTablet ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.radius = 2.5;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 190;
    const d = 46;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.055;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x9ad4ff, 0.72);
    this.rimLight.position.set(-70, 40, -60);
    this.scene.add(this.rimLight);

    // Procedural textures & Meow Kart 3D world — full-res sharp textures & 8x anisotropy on mobile/tablet!
    const maxAniso = this.isSoftwareGl
      ? 1
      : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures = createProceduralTextures(maxAniso, this.isSoftwareGl);
    this.track = buildTrack(this.trackId, this.scene, this.textures, useLeanAssets);
    this.upgradeTrackSurfaces();

    // Pre-position camera on the starting grid showcase angle immediately so frame 0 is NEVER at (0,0,0) inside the spiral tower
    {
      const finishSample = this.track.getSampleAtS(FINISH_S);
      const heroPos = finishSample.point
        .clone()
        .addScaledVector(finishSample.tangent, -6)
        .addScaledVector(finishSample.right, -3.8);
      const heroHeading = Math.atan2(finishSample.tangent.x, finishSample.tangent.z);
      this.orbitAngle = heroHeading + 0.54;
      const radius = 8.2;
      this.camPos.set(
        heroPos.x + Math.sin(this.orbitAngle) * radius,
        heroPos.y + 3.45,
        heroPos.z + Math.cos(this.orbitAngle) * radius
      );
      this.camLook.set(heroPos.x, heroPos.y + 0.55, heroPos.z);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = 50;
      this.lastAppliedFov = 50;
      this.camera.updateProjectionMatrix();
    }

    // Restore persisted audio, PS5 gamepad, display brightness & handling sensitivity preferences
    try {
      const savedAudio = localStorage.getItem(AUDIO_PREFS_KEY);
      if (savedAudio) {
        const parsed = JSON.parse(savedAudio) as { music?: number; sfx?: number };
        if (typeof parsed.music === 'number') this.sound.setMusicVolume(parsed.music);
        if (typeof parsed.sfx === 'number') this.sound.setSfxVolume(parsed.sfx);
      }
      const savedPs5 = localStorage.getItem(PS5_PREF_KEY);
      if (savedPs5 === '0') this.gamepadEnabled = false;

      const savedDisplay = localStorage.getItem(DISPLAY_HANDLING_PREFS_KEY);
      if (savedDisplay) {
        const parsed = JSON.parse(savedDisplay) as {
          brightness?: number;
          gamepadSensitivity?: number;
          keyboardSensitivity?: number;
          cameraDistance?: CameraDistanceMode;
          rumbleEnabled?: boolean;
          steeringAssist?: boolean;
          performanceMode?: PerformanceMode;
        };
        if (typeof parsed.brightness === 'number' && Number.isFinite(parsed.brightness)) {
          this.brightness = THREE.MathUtils.clamp(parsed.brightness, 0.65, 1.45);
        }
        if (typeof parsed.gamepadSensitivity === 'number' && Number.isFinite(parsed.gamepadSensitivity)) {
          this.gamepadSensitivity = THREE.MathUtils.clamp(parsed.gamepadSensitivity, 0.6, 1.5);
        }
        if (typeof parsed.keyboardSensitivity === 'number' && Number.isFinite(parsed.keyboardSensitivity)) {
          this.keyboardSensitivity = THREE.MathUtils.clamp(parsed.keyboardSensitivity, 0.6, 1.5);
        }
        if (parsed.cameraDistance === 'close' || parsed.cameraDistance === 'normal' || parsed.cameraDistance === 'far') {
          this.cameraDistance = parsed.cameraDistance;
        }
        if (typeof parsed.rumbleEnabled === 'boolean') {
          this.rumbleEnabled = parsed.rumbleEnabled;
        }
        if (typeof parsed.steeringAssist === 'boolean') {
          this.steeringAssist = parsed.steeringAssist;
        }
        if (parsed.performanceMode === 'auto' || parsed.performanceMode === 'high' || parsed.performanceMode === 'light') {
          const perfRes = this.watchdog.setPerformanceMode(parsed.performanceMode);
          this.perfBudget = perfRes.budget;
          this.applyPerformanceBudget();
        }
      }
    } catch {
      // ignore storage errors
    }

    // Optimized InstancedMesh pools + Cat Item Boxes + giant falling yarn balls + weather + victory fireworks
    this.initPools();
    this.itemBoxSystem = createTrackItemBoxes(
      this.track.totalLength,
      (s) => this.track.getSampleAtS(s),
      this.textures.contactShadow,
      this.track.itemRows
    );
    this.scene.add(this.itemBoxSystem.group);
    this.initGiantYarnBall();
    this.applyTrackHazards(this.preferredHazards);
    this.initWeatherEffects();
    this.initFireworks();
    const shieldProto = createCatnipShieldMesh();
    shieldProto.visible = true;
    this.itemPrototypes.add(createHomingYarnMesh(), createMilkSpillMesh(), shieldProto);
    this.itemPrototypes.visible = false;
    this.scene.add(this.itemPrototypes);
    this.useLeanAssetsFlag = useLeanAssets;
    this.applyWeather('day');

    // Heavy 3D GLB streaming (pilots, scenery props, trees) is deferred until
    // App calls beginAssetStreaming() right after the Google Login Gate clears.

    // Initialize WebSocket multiplayer client
    this.net = new MultiplayerClient({
      onStatusChange: (connected, selfId) => {
        this.onlineConnected = connected;
        this.onlineSelfId = selfId;
        this.emitHud(true);
      },
      onRoomState: (room) => {
        this.onlineRoom = room;
        this.difficulty = room?.difficulty ?? this.difficulty;
        if (this.phase === 'select') {
          this.applyTrackHazards(this.nextRaceHazards());
          if (room) void this.swapTrack(room.trackId);
        }
        this.onlineError = null;
        if (room && (this.phase === 'countdown' || this.phase === 'racing')) {
          this.reconcileOnlineRoomMidRace(room);
        }
        this.emitHud(true);
      },
      onPublicRoomsUpdate: (rooms) => {
        this.publicRooms = rooms;
        this.emitHud(true);
      },
      onRaceStart: (room) => {
        this.onlineRoom = room;
        this.difficulty = room.difficulty ?? this.difficulty;
        this.onlineError = null;
        this.paused = false;
        this.nitroToggled = false;
        this.smoothedSpeedKmh = 0;
        this.speedListener?.(0, false, 0);
        this.sound.unlock();
        const raceHazards = room.hazards;
        const raceSeed = room.raceStartAt ?? 1;
        void this.swapTrack(room.trackId).then(async () => {
          // A mesma semente dá o mesmo clima e a mesma tempestade a todos da sala
          this.applyWeather(this.pickRandomWeather((raceSeed % 997) / 997));
          await this.rebuildRacers(true);
          this.track.events?.reset(raceSeed);
          this.stormNotice = null;
          this.applyTrackHazards(raceHazards);
          this.resetTransientVisuals();
          this.phase = 'countdown';
          this.countdownTimer = 3.2;
          this.goBannerTimer = 0;
          this.lastCountdownBeep = 4;
          this.raceTime = 0;
          this.boostBanner = null;
          this.boostBannerTimer = 0;
          this.activeAlert = null;
          this.comboCount = 0;
          this.comboTimer = 0;
          this.resetFireworks();
          this.glbSceneryProps?.setVictoryMode?.(false);
          this.sound.setFinalLap(false);
          this.sound.setMusicPlaying(true);
          this.emitHud(true);
        });
      },
      onRemoteKartState: (playerId, state) => {
        const remote = this.racers.find((r) => r.isRemote && r.id === playerId);
        if (remote) {
          remote.remoteTarget = state;
        }
      },
      onRemoteBotsState: (states) => {
        if (this.isOnlineHost()) return;
        for (let i = 0; i < states.length; i++) {
          const entry = states[i];
          const botRacer = this.racers.find((r) => r.isRemote && r.id === entry.botId);
          if (botRacer) {
            botRacer.remoteTarget = entry.state;
          }
        }
      },
      onPickupTaken: (pickupId) => {
        const pk = this.track.nitroPickups.find((p) => p.id === pickupId);
        if (pk && pk.respawnTimer <= 0) {
          pk.respawnTimer = 8.5;
          pk.mesh.visible = false;
          return;
        }
        const box = this.itemBoxSystem.boxes.find((b) => b.id === pickupId);
        if (box && box.respawnTimer <= 0) {
          box.respawnTimer = ITEM_BOX_RESPAWN;
          box.group.visible = false;
        }
      },
      onError: (message) => {
        this.onlineError = message;
        this.emitHud(true);
      },
    });

    // Bind events
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);

    // Start loop
    this.lastTimestamp = performance.now();
    this.emitHud(true);
    this.tick(this.lastTimestamp);
  }

  private upgradeTrackSurfaces(): void {
    if (this.isSoftwareGl && !this.watchdog.isForced()) return;
    upgradeSurfaceMaps(this.track.groundGroup);
    this.wetRoad = new WetRoadReflection(this.track.asphaltMaterial);
  }

  /** Escolha de pista. Online, só o dono da sala muda, e a troca chega a todos. */
  public selectTrack(id: TrackId): void {
    if (this.phase !== 'select') return;
    if (this.onlineRoom) {
      if (this.isOnlineHost()) this.net.setRoomTrack(id);
      return;
    }
    savePreferredTrack(id);
    void this.swapTrack(id);
  }

  /** Troca só o mundo da pista: pilotos, sons e a conexão online continuam vivos. */
  private swapTrack(id: TrackId): Promise<void> {
    this.trackSwap = this.trackSwap.then(async () => {
      if (this.disposed || id === this.trackId) return;
      this.loadingProgressState = { progress: 0, stageLabel: 'Montando a pista...', ready: false, error: null };
      this.emitLoadingProgress({ progress: 12 });
      this.emitHud(true);
      // Deixa a tela de carregamento aparecer antes do trabalho pesado
      await new Promise((res) => window.setTimeout(res, 40));
      if (this.disposed) return;

      this.removeTrackWorld();
      this.trackId = id;
      this.records = loadRecords(id);
      this.track = buildTrack(id, this.scene, this.textures, this.useLeanAssetsFlag);
      this.upgradeTrackSurfaces();
      this.itemBoxSystem = createTrackItemBoxes(
        this.track.totalLength,
        (s) => this.track.getSampleAtS(s),
        this.textures.contactShadow,
        this.track.itemRows
      );
      this.scene.add(this.itemBoxSystem.group);
      this.sunDirection.copy(SUN_BY_TRACK[id]);
      this.skyEnvByWeather.forEach((t) => t.dispose());
      this.skyEnvByWeather.clear();
      this.bakeClouds();
      this.resetGiantYarnBall();
      this.resetTransientVisuals();
      this.applyTrackHazards(this.nextRaceHazards());
      this.applyWeather('day');
      this.emitLoadingProgress({ progress: 40, stageLabel: 'Montando cenário 3D da pista...' });

      if (this.backgroundAssetsStarted) {
        await Promise.all([this.rebuildRacers(false), this.mountTrackModels(() => {})]);
        if (this.disposed) return;
        this.emitLoadingProgress({ progress: 78, stageLabel: 'Aquecendo gráficos e climas...' });
        await this.prewarmGpu((frac) => this.emitLoadingProgress({ progress: 78 + frac * 20 })).catch((err) =>
          console.warn('[MeowKart] GPU prewarm warning:', err)
        );
      }
      if (this.disposed) return;
      this.emitLoadingProgress({ progress: 100, stageLabel: 'Tudo pronto!', ready: true, error: null });
      this.emitHud(true);
    });
    return this.trackSwap;
  }

  private removeTrackWorld(): void {
    this.clearActiveItemEntities();
    this.scene.remove(this.itemBoxSystem.group);
    this.itemBoxSystem.dispose();
    if (this.glbForest) this.scene.remove(this.glbForest.group);
    this.glbForest?.dispose();
    this.glbForest = null;
    if (this.glbSceneryProps) this.scene.remove(this.glbSceneryProps.group);
    this.glbSceneryProps?.dispose();
    this.glbSceneryProps = null;
    this.wetRoad?.dispose();
    this.wetRoad = null;
    this.track.pawBoostSystem.dispose();
    this.scene.remove(this.track.groundGroup);
    const shared = new Set<unknown>(Object.values(this.textures));
    this.track.groundGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.geometry) return;
      mesh.geometry.dispose();
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture && !shared.has(value)) value.dispose();
        }
        mat.dispose();
      }
    });
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.watchdog.markWebglContextLost();
    console.warn('[MeowKart] WebGL context lost — pausing render until restored.');
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.skyEnvByWeather.forEach((t) => t.dispose());
    this.skyEnvByWeather.clear();
    this.bakeClouds();
    this.applyWeather(this.weather);
    const res = this.watchdog.markWebglContextRestored();
    this.perfBudget = res.budget;
    this.applyPerformanceBudget();
    this.handleResize();
  };

  private applyPerformanceBudget(): void {
    const budget = this.watchdog.getBudget();
    this.perfBudget = budget;
    this.syncCinema();
    const targetPr = Math.min(window.devicePixelRatio || 1, budget.maxPixelRatio) * budget.renderScale;
    if (Math.abs(this.renderer.getPixelRatio() - targetPr) > 0.02) {
      this.renderer.setPixelRatio(targetPr);
      const w = this.container.clientWidth || window.innerWidth;
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.renderer.setSize(w, h, false);
    }
    const wantShadows = !this.isSoftwareGl && budget.enableShadows;
    if (this.renderer.shadowMap.enabled !== wantShadows) {
      this.renderer.shadowMap.enabled = wantShadows;
      this.sunLight.castShadow = wantShadows;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.rainLines && this.rainPositions) {
      const totalLines = this.rainPositions.length / 6;
      const activeLines = Math.max(40, Math.round(totalLines * budget.weatherDensityScale));
      this.rainLines.geometry.setDrawRange(0, activeLines * 2);
    }
    if (this.snowPoints && this.snowPositions) {
      const totalFlakes = this.snowPositions.length / 3;
      const activeFlakes = Math.max(60, Math.round(totalFlakes * budget.weatherDensityScale));
      this.snowPoints.geometry.setDrawRange(0, activeFlakes);
    }
  }

  private initPools(): void {
    // Particle InstancedMesh (smoke, mud, water, grass, wool dust)
    this.particleMesh = new THREE.InstancedMesh(this.particleGeo, this.particleMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    _mat4.makeScale(0, 0, 0);
    _color.setHex(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color);
      this.particles.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: 0xffffff,
        life: 0,
        maxLife: 0.5,
        startScale: 1,
        endScale: 0.1,
        gravity: 0,
        active: false,
      });
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Directional additive glowing spark streak pool (Mario Kart-style drift sparks & boost arcs!)
    this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, MAX_SPARKS);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkMesh.setMatrixAt(i, _mat4);
      this.sparkMesh.setColorAt(i, _color);
      this.sparks.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: 0xffffff,
        life: 0,
        maxLife: 0.35,
        lengthScale: 1,
        widthScale: 1,
        gravity: -14,
        active: false,
      });
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.sparkMesh);

    // Feathered dual-rib tire skidmark texture (smooth tapered ends + glowing color tint support!)
    const sc = document.createElement('canvas');
    sc.width = 64;
    sc.height = 128;
    const sctx = sc.getContext('2d')!;
    sctx.clearRect(0, 0, 64, 128);
    const vGrad = sctx.createLinearGradient(0, 0, 0, 128);
    vGrad.addColorStop(0, 'rgba(255,255,255,0)');
    vGrad.addColorStop(0.18, 'rgba(255,255,255,0.92)');
    vGrad.addColorStop(0.82, 'rgba(255,255,255,0.92)');
    vGrad.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = vGrad;
    sctx.fillRect(6, 0, 18, 128);
    sctx.fillRect(28, 0, 8, 128);
    sctx.fillRect(40, 0, 18, 128);
    this.skidTex = new THREE.CanvasTexture(sc);
    this.skidTex.colorSpace = THREE.SRGBColorSpace;
    this.skidMat = new THREE.MeshBasicMaterial({
      map: this.skidTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    // Skidmark InstancedMesh (persistent tinted drift tire trails on asphalt)
    this.skidMesh = new THREE.InstancedMesh(this.skidGeo, this.skidMat, MAX_SKIDMARKS);
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidMesh.frustumCulled = false;
    _color.setHex(0x161922);
    for (let i = 0; i < MAX_SKIDMARKS; i++) {
      this.skidMesh.setMatrixAt(i, _mat4);
      this.skidMesh.setColorAt(i, _color);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    if (this.skidMesh.instanceColor) this.skidMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.skidMesh);
  }

  private initGiantYarnBall(): void {
    // 4 vibrant giant falling yarn balls across the track simultaneously!
    const palettes = [
      {
        base: '#DC2626',
        stripeA: '#FB7185',
        stripeB: '#991B1B',
        accentA: '#FDE047',
        accentB: '#B91C1C',
        emissive: 0x3b0712,
        bands: [0xef4444, 0xfb7185, 0xdc2626, 0xfca5a5, 0xfbbf24, 0xef4444],
        tail: 0xfb7185,
        ring: 0xfb7185,
      },
      {
        base: '#EA580C',
        stripeA: '#F59E0B',
        stripeB: '#9A3412',
        accentA: '#FEF08A',
        accentB: '#C2410C',
        emissive: 0x3a1404,
        bands: [0xf97316, 0xfbbf24, 0xea580c, 0xfdba74, 0xfef08a, 0xf97316],
        tail: 0xfbbf24,
        ring: 0xfb923c,
      },
      {
        base: '#7C3AED',
        stripeA: '#C084FC',
        stripeB: '#4C1D95',
        accentA: '#FDE047',
        accentB: '#6D28D9',
        emissive: 0x220a45,
        bands: [0x8b5cf6, 0xd8b4fe, 0x7c3aed, 0xa78bfa, 0xf0abfc, 0x8b5cf6],
        tail: 0xd8b4fe,
        ring: 0xc084fc,
      },
      {
        base: '#CA8A04',
        stripeA: '#FDE047',
        stripeB: '#854D0E',
        accentA: '#FFFFFF',
        accentB: '#A16207',
        emissive: 0x382403,
        bands: [0xeab308, 0xfef08a, 0xf59e0b, 0xfde047, 0xfb923c, 0xeab308],
        tail: 0xfef08a,
        ring: 0xfde047,
      },
    ];

    const bandTilts: Array<[number, number, number]> = [
      [0.2, 0.0, 0.0],
      [1.1, 0.6, 0.4],
      [-0.85, 1.2, -0.3],
      [0.5, -1.0, 0.9],
      [1.55, 0.2, 1.3],
      [-1.3, -0.7, 0.5],
    ];

    this.giantYarns = [];
    this.yarnWoolTextures = [];

    palettes.forEach((pal, slotIdx) => {
      // Procedural knitted wool albedo texture for each giant yarn ball
      const yc = document.createElement('canvas');
      yc.width = 256;
      yc.height = 256;
      const yctx = yc.getContext('2d')!;
      yctx.fillStyle = pal.base;
      yctx.fillRect(0, 0, 256, 256);
      for (let i = -256; i < 512; i += 14) {
        yctx.strokeStyle = i % 28 === 0 ? pal.stripeA : pal.stripeB;
        yctx.lineWidth = 6;
        yctx.beginPath();
        yctx.moveTo(i, 0);
        yctx.lineTo(i + 180, 256);
        yctx.stroke();
      }
      for (let i = -256; i < 512; i += 18) {
        yctx.strokeStyle = i % 36 === 0 ? pal.accentA : pal.accentB;
        yctx.lineWidth = 3.5;
        yctx.beginPath();
        yctx.moveTo(i + 220, 0);
        yctx.lineTo(i, 256);
        yctx.stroke();
      }
      const woolTex = new THREE.CanvasTexture(yc);
      woolTex.colorSpace = THREE.SRGBColorSpace;
      woolTex.wrapS = THREE.RepeatWrapping;
      woolTex.wrapT = THREE.RepeatWrapping;
      woolTex.repeat.set(2, 2);
      this.yarnWoolTextures.push(woolTex);

      const ballGroup = new THREE.Group();
      ballGroup.visible = false;

      const coreMat = new THREE.MeshStandardMaterial({
        map: woolTex,
        roughness: 0.88,
        metalness: 0.02,
        emissive: pal.emissive,
        emissiveIntensity: 0.35,
      });
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(YARN_RADIUS * 0.92, 24, 18), coreMat);
      coreMesh.frustumCulled = false;
      ballGroup.add(coreMesh);

      const bandGeo = new THREE.TorusGeometry(YARN_RADIUS * 0.88, 0.33, 10, 28);
      bandTilts.forEach(([rx, ry, rz], idx) => {
        const bandMat = new THREE.MeshStandardMaterial({
          color: pal.bands[idx % pal.bands.length],
          roughness: 0.85,
          metalness: 0.02,
        });
        const band = new THREE.Mesh(bandGeo, bandMat);
        band.rotation.set(rx, ry, rz);
        band.frustumCulled = false;
        ballGroup.add(band);
      });

      // Playful loose trailing yarn strand
      const tailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(YARN_RADIUS * 0.8, 0.25, 0),
        new THREE.Vector3(YARN_RADIUS * 1.25, 0.65, 0.55),
        new THREE.Vector3(YARN_RADIUS * 1.55, 0.08, 1.05),
        new THREE.Vector3(YARN_RADIUS * 1.85, -0.5, 0.6),
      ]);
      const tailMesh = new THREE.Mesh(
        new THREE.TubeGeometry(tailCurve, 14, 0.17, 7, false),
        new THREE.MeshStandardMaterial({ color: pal.tail, roughness: 0.84, metalness: 0.02 })
      );
      tailMesh.frustumCulled = false;
      ballGroup.add(tailMesh);
      this.scene.add(ballGroup);

      // Asphalt telegraph warning ring + growing dark shadow disc
      const warningGroup = new THREE.Group();
      warningGroup.visible = false;

      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(YARN_RADIUS * 1.15, 28),
        new THREE.MeshBasicMaterial({
          map: this.textures.contactShadow,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -5,
          polygonOffsetUnits: -5,
        })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.08;
      warningGroup.add(shadowDisc);

      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(YARN_RADIUS * 1.02, YARN_RADIUS * 1.32, 32),
        new THREE.MeshBasicMaterial({
          color: pal.ring,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
        })
      );
      outerRing.rotation.x = -Math.PI / 2;
      outerRing.position.y = 0.11;
      warningGroup.add(outerRing);

      const innerRing = new THREE.Mesh(
        new THREE.RingGeometry(YARN_RADIUS * 0.48, YARN_RADIUS * 0.65, 28),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
        })
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.12;
      warningGroup.add(innerRing);

      this.scene.add(warningGroup);

      this.giantYarns.push({
        ballGroup,
        warningGroup,
        outerRing,
        innerRing,
        shadowDisc,
        state: 'idle',
        cooldown: 1.4 + slotIdx * 2.0,
        timer: 0,
        targetS: 0,
        targetLat: 0,
        basePos: new THREE.Vector3(),
        rightVec: new THREE.Vector3(1, 0, 0),
        upVec: new THREE.Vector3(0, 1, 0),
        pos: new THREE.Vector3(),
        vy: 0,
        bounceCount: 0,
        rollDir: 1,
        lateralOffset: 0,
        scale: 1,
      });
    });
  }

  private resetGiantYarnBall(): void {
    for (let i = 0; i < this.giantYarns.length; i++) {
      const y = this.giantYarns[i];
      y.state = 'idle';
      y.cooldown = 1.4 + i * 2.0;
      y.timer = 0;
      y.bounceCount = 0;
      y.scale = 1;
      y.ballGroup.visible = false;
      y.warningGroup.visible = false;
      y.outerRing.visible = true;
      y.innerRing.visible = true;
    }
  }

  private createFireworkGlowTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = size / 2;
      const grad = ctx.createRadialGradient(half, half, 1, half, half, half);
      grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
      grad.addColorStop(0.22, 'rgba(255,255,245,0.95)');
      grad.addColorStop(0.5, 'rgba(255,240,200,0.45)');
      grad.addColorStop(1.0, 'rgba(255,220,160,0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  private initFireworks(): void {
    const count = this.isSoftwareGl || this.isMobileOrTablet ? 960 : 1800;
    this.fireworksPos = new Float32Array(count * 3);
    this.fireworksVel = new Float32Array(count * 3);
    this.fireworksCol = new Float32Array(count * 3);
    this.fireworksLife = new Float32Array(count);
    this.fireworksMaxLife = new Float32Array(count);
    this.fireworksDrag = new Float32Array(count);
    this.fireworksGravity = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.fireworksPos[i * 3 + 1] = -999;
      this.fireworksLife[i] = 0;
      this.fireworksMaxLife[i] = 1;
      this.fireworksDrag[i] = 1.1;
      this.fireworksGravity[i] = 9.8;
    }
    this.fireworkRockets = Array.from({ length: 8 }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      fuse: 0,
      trailTimer: 0,
      colorA: 0xfacc15,
      colorB: 0xffffff,
      pattern: 0 as 0 | 1 | 2 | 3,
    }));

    this.fireworksTexture = this.createFireworkGlowTexture();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.fireworksPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.fireworksCol, 3));
    const mat = new THREE.PointsMaterial({
      size: this.isMobileOrTablet ? 1.95 : 2.15,
      map: this.fireworksTexture,
      alphaTest: 0.02,
      vertexColors: true,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.fireworksPoints = new THREE.Points(geo, mat);
    this.fireworksPoints.frustumCulled = false;
    this.fireworksPoints.visible = false;
    this.scene.add(this.fireworksPoints);

    const pf = this.track.podiumFocus;
    const fwdX = Math.sin(pf.yaw);
    const fwdZ = Math.cos(pf.yaw);
    this.fireworksFlashLight = new THREE.PointLight(0xffdf7a, 0, 96, 1.3);
    this.fireworksFlashLight.position.set(pf.x + fwdX * 6, pf.y + 24, pf.z + fwdZ * 6);
    this.scene.add(this.fireworksFlashLight);
  }

  private resetFireworks(): void {
    if (!this.fireworksPoints || !this.fireworksPos || !this.fireworksLife) return;
    this.fireworksPoints.visible = false;
    this.fireworkBurstTimer = 0;
    this.fireworkSoundCooldown = 0;
    this.fireworksFlashIntensity = 0;
    if (this.fireworksFlashLight) this.fireworksFlashLight.intensity = 0;
    for (let i = 0; i < this.fireworkRockets.length; i++) {
      this.fireworkRockets[i].active = false;
    }
    for (let i = 0; i < this.fireworksLife.length; i++) {
      this.fireworksLife[i] = 0;
      this.fireworksPos[i * 3 + 1] = -999;
    }
    (this.fireworksPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private emitFireworkSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    life: number,
    drag = 1.15,
    gravity = 9.2
  ): void {
    if (
      !this.fireworksPos ||
      !this.fireworksVel ||
      !this.fireworksCol ||
      !this.fireworksLife ||
      !this.fireworksMaxLife ||
      !this.fireworksDrag ||
      !this.fireworksGravity
    ) {
      return;
    }
    const total = this.fireworksLife.length;
    const idx = this.fireworkCursor % total;
    this.fireworkCursor = (this.fireworkCursor + 1) % total;
    const i3 = idx * 3;
    this.fireworksPos[i3] = x;
    this.fireworksPos[i3 + 1] = y;
    this.fireworksPos[i3 + 2] = z;
    this.fireworksVel[i3] = vx;
    this.fireworksVel[i3 + 1] = vy;
    this.fireworksVel[i3 + 2] = vz;
    this.fireworksCol[i3] = r;
    this.fireworksCol[i3 + 1] = g;
    this.fireworksCol[i3 + 2] = b;
    this.fireworksLife[idx] = life;
    this.fireworksMaxLife[idx] = life;
    this.fireworksDrag[idx] = drag;
    this.fireworksGravity[idx] = gravity;
  }

  private launchFireworkRocket(): void {
    const slot = this.fireworkRockets.find((rk) => !rk.active);
    if (!slot) {
      this.spawnFireworkBurst();
      return;
    }
    const pf = this.track.podiumFocus;
    const cosY = Math.cos(pf.yaw);
    const sinY = Math.sin(pf.yaw);
    const palette = [0xfacc15, 0xfb7185, 0x38bdf8, 0x34d399, 0xc084fc, 0xfb923c, 0xfef08a, 0x22d3ee];
    const sidePick = Math.random();
    // Frame left, right, and high-center sky BEHIND the giant golden trophy relative to podium yaw
    const localX =
      sidePick < 0.36
        ? -14.5 - Math.random() * 12
        : sidePick < 0.72
          ? 14.5 + Math.random() * 12
          : (Math.random() - 0.5) * 16;
    const localZ = -7.5 - Math.random() * 12;
    const startLx = localX * 0.55;
    const velLx = (localX * 0.45) / 0.65 + (Math.random() - 0.5) * 3.5;
    const velLz = (Math.random() - 0.5) * 3.5;

    slot.active = true;
    slot.x = pf.x + startLx * cosY + localZ * sinY;
    slot.y = pf.y + 3.2;
    slot.z = pf.z - startLx * sinY + localZ * cosY;
    slot.vx = velLx * cosY + velLz * sinY;
    slot.vy = 24 + Math.random() * 11;
    slot.vz = -velLx * sinY + velLz * cosY;
    slot.fuse = 0.52 + Math.random() * 0.38;
    slot.trailTimer = 0;
    slot.colorA = palette[Math.floor(Math.random() * palette.length)];
    slot.colorB = palette[Math.floor(Math.random() * palette.length)];
    slot.pattern = (Math.floor(Math.random() * 4) % 4) as 0 | 1 | 2 | 3;
  }

  private spawnFireworkBurst(
    originX?: number,
    originY?: number,
    originZ?: number,
    forcedColA?: number,
    forcedColB?: number,
    forcedPattern?: 0 | 1 | 2 | 3
  ): void {
    if (!this.fireworksPos || !this.fireworksLife) return;
    const pf = this.track.podiumFocus;
    const cosY = Math.cos(pf.yaw);
    const sinY = Math.sin(pf.yaw);
    const randLx = (Math.random() - 0.5) * 34;
    const randLz = -6 + (Math.random() - 0.5) * 14;
    const cx = originX ?? pf.x + randLx * cosY + randLz * sinY;
    const cy = originY ?? pf.y + 17 + Math.random() * 16;
    const cz = originZ ?? pf.z - randLx * sinY + randLz * cosY;
    const palette = [0xfacc15, 0xfb7185, 0x38bdf8, 0x34d399, 0xc084fc, 0xfb923c, 0xffffff, 0x22d3ee];
    const hexA = forcedColA ?? palette[Math.floor(Math.random() * palette.length)];
    const hexB = forcedColB ?? palette[Math.floor(Math.random() * palette.length)];
    const colA = new THREE.Color(hexA);
    const colB = new THREE.Color(hexB);
    const colWhite = new THREE.Color(0xfffbeb);
    const pattern = forcedPattern ?? ((Math.floor(Math.random() * 4) % 4) as 0 | 1 | 2 | 3);

    const lean = this.isSoftwareGl || this.isMobileOrTablet;
    const sparksPerBurst = lean ? 62 : 108;

    if (pattern === 0) {
      // 1. Dense Chrysanthemum Starburst + glittering white core
      for (let i = 0; i < sparksPerBurst; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const isCore = i < Math.floor(sparksPerBurst * 0.22);
        const speed = isCore ? 4.5 + Math.random() * 5.2 : 10.5 + Math.random() * 12.5;
        const c = isCore ? colWhite : i % 3 === 0 ? colB : colA;
        this.emitFireworkSpark(
          cx,
          cy,
          cz,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 3.2,
          Math.sin(phi) * Math.sin(theta) * speed,
          c.r,
          c.g,
          c.b,
          1.25 + Math.random() * 0.85,
          1.25,
          8.8
        );
      }
    } else if (pattern === 1) {
      // 2. Golden Willow Cascade (long draping shimmering gold rain around trophy!)
      const goldMain = new THREE.Color(0xffe066);
      const goldWarm = new THREE.Color(0xf59e0b);
      for (let i = 0; i < sparksPerBurst; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 7.5 + Math.random() * 9.5;
        const c = i % 4 === 0 ? colWhite : i % 2 === 0 ? goldMain : goldWarm;
        this.emitFireworkSpark(
          cx,
          cy,
          cz,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 4.8,
          Math.sin(phi) * Math.sin(theta) * speed,
          c.r,
          c.g,
          c.b,
          1.85 + Math.random() * 1.05,
          1.75,
          6.4
        );
      }
    } else if (pattern === 2) {
      // 3. Double-Ring Crown (vibrant outer neon ring + inner contrasting starburst)
      const ringCount = Math.floor(sparksPerBurst * 0.6);
      const tilt = (Math.random() - 0.5) * 0.65;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2 + Math.random() * 0.08;
        const speed = 13.5 + Math.random() * 2.4;
        const rx = Math.cos(ang) * speed;
        const ry = Math.sin(ang) * speed * cosT;
        const rz = Math.sin(ang) * speed * sinT;
        this.emitFireworkSpark(
          cx,
          cy,
          cz,
          rx,
          ry + 2.8,
          rz,
          colA.r,
          colA.g,
          colA.b,
          1.35 + Math.random() * 0.65,
          1.15,
          8.2
        );
      }
      for (let i = ringCount; i < sparksPerBurst; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 6.5 + Math.random() * 5.5;
        this.emitFireworkSpark(
          cx,
          cy,
          cz,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 2.8,
          Math.sin(phi) * Math.sin(theta) * speed,
          colB.r,
          colB.g,
          colB.b,
          1.15 + Math.random() * 0.55,
          1.2,
          9.0
        );
      }
    } else {
      // 4. Multi-Color Festive Fan Bouquet
      for (let i = 0; i < sparksPerBurst; i++) {
        const spread = ((i / sparksPerBurst) - 0.5) * Math.PI * 1.35 + (Math.random() - 0.5) * 0.25;
        const speed = 11.5 + Math.random() * 11.0;
        const c = colA.setHex(palette[i % palette.length]);
        this.emitFireworkSpark(
          cx,
          cy,
          cz,
          Math.sin(spread) * speed,
          Math.cos(spread) * speed * 0.92 + 5.2,
          (Math.random() - 0.5) * 7.5,
          c.r,
          c.g,
          c.b,
          1.35 + Math.random() * 0.75,
          1.35,
          8.6
        );
      }
    }

    if (this.fireworksFlashLight) {
      this.fireworksFlashLight.color.setHex(hexA);
      this.fireworksFlashLight.position.set(
        cx * 0.4 + (pf.x + sinY * 5) * 0.6,
        Math.min(cy, pf.y + 26),
        cz * 0.4 + (pf.z + cosY * 5) * 0.6
      );
      this.fireworksFlashIntensity = 260;
    }
    if (this.fireworkSoundCooldown <= 0) {
      this.sound.playFireworkPop();
      this.fireworkSoundCooldown = 0.17;
    }
  }

  private updateFireworks(dt: number): void {
    if (
      !this.fireworksPoints ||
      !this.fireworksPos ||
      !this.fireworksVel ||
      !this.fireworksCol ||
      !this.fireworksLife ||
      !this.fireworksMaxLife ||
      !this.fireworksDrag ||
      !this.fireworksGravity
    ) {
      return;
    }
    if (this.phase !== 'finished') {
      if (this.fireworksPoints.visible) this.resetFireworks();
      return;
    }
    this.fireworksPoints.visible = true;
    if (this.fireworkSoundCooldown > 0) this.fireworkSoundCooldown -= dt;

    // Frequent festive multi-rocket volleys lighting up the victory sky
    this.fireworkBurstTimer -= dt;
    if (this.fireworkBurstTimer <= 0) {
      this.launchFireworkRocket();
      if (Math.random() < 0.72) this.launchFireworkRocket();
      if (Math.random() < 0.34) this.spawnFireworkBurst();
      this.fireworkBurstTimer = 0.24 + Math.random() * 0.28;
    }

    // Step rising rockets & emit sparkling golden ascent trails
    for (let rIdx = 0; rIdx < this.fireworkRockets.length; rIdx++) {
      const rk = this.fireworkRockets[rIdx];
      if (!rk.active) continue;
      rk.fuse -= dt;
      rk.vy -= 9.5 * dt;
      rk.x += rk.vx * dt;
      rk.y += rk.vy * dt;
      rk.z += rk.vz * dt;
      rk.trailTimer -= dt;
      if (rk.trailTimer <= 0) {
        rk.trailTimer = 0.028;
        this.emitFireworkSpark(
          rk.x,
          rk.y,
          rk.z,
          (Math.random() - 0.5) * 1.6,
          -2.5 - Math.random() * 1.8,
          (Math.random() - 0.5) * 1.6,
          1.0,
          0.9,
          0.55,
          0.36 + Math.random() * 0.16,
          1.4,
          4.0
        );
      }
      if (rk.fuse <= 0 || rk.vy <= 2.5) {
        rk.active = false;
        this.spawnFireworkBurst(rk.x, rk.y, rk.z, rk.colorA, rk.colorB, rk.pattern);
      }
    }

    // Decay celebratory sky flash light reflecting off the golden trophy
    if (this.fireworksFlashLight) {
      this.fireworksFlashIntensity = THREE.MathUtils.damp(this.fireworksFlashIntensity, 0, 6.5, dt);
      this.fireworksFlashLight.intensity = this.fireworksFlashIntensity;
    }

    const total = this.fireworksLife.length;
    const frames60 = dt * 60; // o apagar das faíscas dura o mesmo em qualquer FPS
    const fadeStep = Math.pow(0.91, frames60);
    for (let i = 0; i < total; i++) {
      const life = this.fireworksLife[i];
      const i3 = i * 3;
      if (life <= 0) {
        this.fireworksPos[i3 + 1] = -999;
        continue;
      }
      const nextLife = life - dt;
      this.fireworksLife[i] = nextLife;
      if (nextLife <= 0) {
        this.fireworksPos[i3 + 1] = -999;
        continue;
      }
      const dragFactor = Math.max(0.5, 1 - dt * this.fireworksDrag[i]);
      this.fireworksVel[i3] *= dragFactor;
      this.fireworksVel[i3 + 1] = this.fireworksVel[i3 + 1] * dragFactor - this.fireworksGravity[i] * dt;
      this.fireworksVel[i3 + 2] *= dragFactor;
      this.fireworksPos[i3] += this.fireworksVel[i3] * dt;
      this.fireworksPos[i3 + 1] += this.fireworksVel[i3 + 1] * dt;
      this.fireworksPos[i3 + 2] += this.fireworksVel[i3 + 2] * dt;

      const fade = Math.max(0, nextLife / this.fireworksMaxLife[i]);
      if (fade < 0.42) {
        // Gentle glittering twinkle fadeout
        const s = fadeStep * (i % 3 === 0 ? 1 + 0.033 * frames60 * Math.sin(this.animTime * 28 + i) : 1);
        this.fireworksCol[i3] *= s;
        this.fireworksCol[i3 + 1] *= s;
        this.fireworksCol[i3 + 2] *= s;
      }
    }
    (this.fireworksPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.fireworksPoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  private clearSkidmarks(): void {
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SKIDMARKS; i++) {
      this.skidMesh.setMatrixAt(i, _mat4);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidCursor = 0;
  }

  private clearParticles(): void {
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particleCursor = 0;

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, _mat4);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.sparkCursor = 0;
  }

  private resetTransientVisuals(): void {
    this.clearSkidmarks();
    this.clearParticles();
    this.resetGiantYarnBall();
    this.itemBoxSystem?.resetAll();
    this.clearActiveItemEntities();
    this.cameraShake = 0;
    this.camBankSmoothed = 0;
    this.nitroToggled = false;
    this.rocketGauge = 0;
    this.rocketSweetSpot = false;
    this.rocketOverrevTime = 0;
    this.speedLinesIntensity = 0;
    this.waterSplashIntensity = 0;
    this.waterSplashListener?.(0);
    this.raceSummary = null;
    this.raceTelemetry = {
      rocketStartHit: false,
      airTricks: 0,
      slipstreams: 0,
      itemHits: 0,
      shieldBlocks: 0,
      driftTurbos: 0,
      hardHits: 0,
    };
    this.racers.forEach((r) => {
      r.respawnTimer = 0;
      r.invulnTimer = 0;
      r.respawnTargetS = 0;
      r.driftPulseTimer = 0;
      r.driftBoostColor = 0xfacc15;
      r.driftSquash = 0;
      r.boostRecoil = 0;
      r.celebrationTimer = 0;
      r.lastSkidEmit = 0;
      r.heldItem = 'none';
      r.rouletteTimer = 0;
      r.rouletteStep = 0;
      r.roulettePreview = 'none';
      r.shieldTimer = 0;
      if (r.shieldMesh) r.shieldMesh.visible = false;
      r.airTrickDone = false;
      r.airTrickSpin = 0;
      r.airTrickPendingBoost = false;
      r.slipstreamCharge = 0;
      r.slipstreamCooldown = 0;
      r.stallTimer = 0;
      r.lapSplits = [];
      r.rig.root.visible = true;
      r.rig.bodyPivot.scale.set(1, 1, 1);
      r.rig.driftVfx.starLeft.visible = false;
      r.rig.driftVfx.starRight.visible = false;
      r.rig.driftVfx.pulseRing.visible = false;
    });
    this.track.nitroPickups.forEach((pk) => {
      pk.respawnTimer = 0;
      pk.mesh.visible = true;
    });
  }

  private clearActiveItemEntities(): void {
    for (let i = 0; i < this.yarnProjectiles.length; i++) {
      const p = this.yarnProjectiles[i];
      this.scene.remove(p.mesh);
      disposeObject3DTree(p.mesh);
    }
    this.yarnProjectiles = [];
    for (let i = 0; i < this.milkSpills.length; i++) {
      const m = this.milkSpills[i];
      this.scene.remove(m.mesh);
      disposeObject3DTree(m.mesh);
    }
    this.milkSpills = [];
  }

  public triggerUseItem(): void {
    if (this.phase !== 'racing' || this.paused) return;
    const player = this.racers[this.playerIndex];
    if (!player || player.finished || player.respawnTimer > 0) return;
    this.useRacerItem(player);
  }

  public triggerAirTrick(): void {
    if (this.phase !== 'racing' || this.paused) return;
    const player = this.racers[this.playerIndex];
    if (!player || player.finished || player.respawnTimer > 0) return;
    this.tryPerformAirTrick(player);
  }

  private tryPerformAirTrick(r: RacerState): boolean {
    if (!r.airborne || r.airTrickDone) return false;
    const proj = this.track.projectToTrack(r.position, r.trackS);
    if (r.position.y - proj.sample.point.y < 0.72) return false;
    r.airTrickDone = true;
    r.airTrickSpin = Math.PI * 2;
    r.airTrickPendingBoost = true;
    r.celebrationTimer = Math.max(r.celebrationTimer, 1.3);
    r.suspVel = Math.max(r.suspVel, 2.2);
    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      this.spawnSpark(
        r.position.x + Math.cos(ang) * 0.9,
        r.position.y + 0.65,
        r.position.z + Math.sin(ang) * 0.9,
        Math.cos(ang) * 8.5,
        3.2 + Math.random() * 2.5,
        Math.sin(ang) * 8.5,
        k % 2 === 0 ? 0xfacc15 : 0x38bdf8,
        0.34,
        1.45,
        0.9,
        -10
      );
    }
    if (r.isPlayer) {
      this.sound.playAirTrick();
      this.rumble(0.24, 0.35, 95);
      this.showBanner('MANOBRA 360°!', 1.05, 'air_trick', this.comboCount + 1);
    }
    return true;
  }

  private useRacerItem(r: RacerState): boolean {
    // Allow snappy early lock if player taps Use Item while roulette is spinning!
    if (r.rouletteTimer > 0.08 && r.heldItem === 'none') {
      r.rouletteTimer = 0.02;
      return false;
    }
    if (r.heldItem === 'none') return false;
    const item = r.heldItem;
    r.heldItem = 'none';
    r.roulettePreview = 'none';

    if (item === 'turbo_fish') {
      r.oilSpinTimer = 0;
      r.boostTimer = Math.max(r.boostTimer, 1.75);
      r.boostBonus = Math.max(r.boostBonus, 22);
      r.nitro = Math.min(MAX_NITRO, r.nitro + MAX_NITRO * 0.35);
      r.driftBoostColor = 0xf59e0b;
      r.boostRecoil = 0.18;
      r.celebrationTimer = Math.max(r.celebrationTimer, 1.35);
      this.startSurge(r, Math.max(r.speed, r.topSpeed) + 14);
      if (r.isPlayer) {
        this.cameraShake = Math.max(this.cameraShake, 0.24);
        this.rumble(0.42, 0.5, 130);
        this.triggerDopamineBoost(r, 'turbo_fish', 'PEIXE-TURBO!', true, 1.25, 0xf59e0b);
      }
      this.emitHud(true);
      return true;
    }

    if (item === 'catnip_shield') {
      r.shieldTimer = 6.5;
      if (!r.shieldMesh) {
        r.shieldMesh = createCatnipShieldMesh();
        r.rig.root.add(r.shieldMesh);
      }
      r.shieldMesh.visible = true;
      if (r.isPlayer) {
        this.sound.playShieldActivate();
        this.rumble(0.22, 0.28, 90);
        this.showBanner('ESCUDO CATNIP!', 1.15, 'shield_block', this.comboCount);
      }
      this.emitHud(true);
      return true;
    }

    if (item === 'milk_spill') {
      const proj = this.track.projectToTrack(r.position, r.trackS);
      const spillS = (proj.sample.s - 3.4 + this.track.totalLength) % this.track.totalLength;
      const spSample = this.track.getSampleAtS(spillS);
      const pos = new THREE.Vector3()
        .copy(spSample.point)
        .addScaledVector(spSample.right, THREE.MathUtils.clamp(proj.lateral, -spSample.roadHalfWidth + 1.8, spSample.roadHalfWidth - 1.8));
      pos.y += 0.036;
      const mesh = createMilkSpillMesh();
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.milkSpills.push({
        id: ++this.projectileSeq,
        ownerId: r.id,
        s: spillS,
        lateral: proj.lateral,
        ttl: 18,
        armTimer: 0.72,
        position: pos,
        mesh,
      });
      if (r.isPlayer) {
        this.sound.playMilkSplash();
        this.showBanner('POÇA DE LEITE!', 0.95, 'milk_slip', 0);
      }
      this.emitHud(true);
      return true;
    }

    if (item === 'yarn_homing') {
      // Target the closest racer immediately ahead in race standings!
      let target: RacerState | null = null;
      let bestProgressDelta = Infinity;
      for (let i = 0; i < this.racers.length; i++) {
        const cand = this.racers[i];
        if (cand === r || cand.finished || cand.respawnTimer > 0) continue;
        const delta = cand.totalProgress - r.totalProgress;
        if (delta > 0.002 && delta < bestProgressDelta) {
          bestProgressDelta = delta;
          target = cand;
        }
      }
      const proj = this.track.projectToTrack(r.position, r.trackS);
      const startS = (proj.sample.s + 3.2) % this.track.totalLength;
      const spSample = this.track.getSampleAtS(startS);
      const pos = new THREE.Vector3()
        .copy(spSample.point)
        .addScaledVector(spSample.right, proj.lateral);
      pos.y += 0.95;
      const mesh = createHomingYarnMesh();
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.yarnProjectiles.push({
        id: ++this.projectileSeq,
        ownerId: r.id,
        targetId: target ? target.id : null,
        s: startS,
        lateral: proj.lateral,
        speed: Math.max(64, Math.abs(r.speed) + 32),
        ttl: 6.8,
        position: pos,
        mesh,
      });
      if (r.isPlayer) {
        this.sound.playYarnLaunch();
        this.rumble(0.28, 0.22, 85);
        this.showBanner(target ? `BOLA DE LÃ → ${target.name.toUpperCase()}!` : 'BOLA DE LÃ LANÇADA!', 1.1, 'item_hit', 0);
      } else if (target?.isPlayer) {
        this.sound.playYarnLaunch();
        this.showBanner('CUIDADO: BOLA DE LÃ VINDO!', 1.0, 'yarn', 0);
      }
      this.emitHud(true);
      return true;
    }

    return false;
  }

  private startSurge(r: RacerState, targetSpeed: number): void {
    r.surgeTarget = r.surgeTimer > 0 ? Math.max(r.surgeTarget, targetSpeed) : targetSpeed;
    r.surgeTimer = HANDLING.surgeTime;
  }

  /** Zera direção e drift, inclusive as molas (um valor inválido nelas não se corrige sozinho). */
  private resetDriftState(r: RacerState): void {
    r.smoothedSteer = 0;
    r.driftDir = 0;
    r.driftHopBuffer = 0;
    r.lastDriftButton = false;
    r.driftCharge = 0;
    r.driftTier = 0;
    r.driftSlip = 0;
    r.driftSlipVel = 0;
    r.driftSlipVisual = 0;
    r.driftYawRate = 0;
    r.driftTime = 0;
    r.surgeTimer = 0;
  }

  /**
   * Unified arcade spin-out & deceleration punishment for Homing Yarn, Milk Spill, Oil & Giant Yarn.
   * Cancels active drift/boost/nitro, brakes cleanly, and spins the chassis visibly without trapping the kart!
   */
  private applyHazardSpinout(
    r: RacerState,
    duration: number,
    speedKeepMult: number,
    spinRevolutions: number
  ): void {
    r.oilSpinTimer = Math.max(r.oilSpinTimer, duration);
    const spinDir = Math.random() < 0.5 ? 1 : -1;
    r.spinVisualAngle += spinDir * Math.PI * 2 * spinRevolutions;
    r.vx *= speedKeepMult;
    r.vz *= speedKeepMult;
    r.speed *= speedKeepMult;
    r.driftDir = 0;
    r.driftCharge = 0;
    r.driftTier = 0;
    r.boostTimer = 0;
    r.surgeTimer = 0;
    r.nitroActive = false;
    if (r.isPlayer) {
      this.nitroToggled = false;
    }
    r.suspVel = THREE.MathUtils.clamp(r.suspVel - 3.2, -6.0, 5.0);
  }

  private applyTrackEventHit(r: RacerState, hit: 'pata' | 'pedra' | 'fogo' | 'anel'): void {
    if (hit === 'anel') {
      r.boostTimer = Math.max(r.boostTimer, 1.1);
      r.boostBonus = Math.max(r.boostBonus, 16);
      r.nitro = Math.min(MAX_NITRO, r.nitro + 8);
      if (r.isPlayer) this.triggerDopamineBoost(r, 'air_trick', 'ANEL DO SOL!', true, 1.15, 0xffc638);
      return;
    }
    if (this.consumeRacerShield(r, 'ESCUDO PROTEGEU!')) return;
    const [duration, keep, spins, banner] = (
      { pata: [0.7, 0.55, 0.5, 'PATADA DA ESFINGE!'], pedra: [1.1, 0.4, 1, 'PEDRA ROLANTE!'], fogo: [0.55, 0.68, 0.5, 'CHAMUSCOU O PELO!'] } as const
    )[hit];
    this.applyHazardSpinout(r, duration, keep, spins);
    if (!r.isPlayer) return;
    this.raceTelemetry.hardHits += 1;
    this.cameraShake = Math.max(this.cameraShake, 0.36);
    this.sound.playCollision(0.7);
    this.rumble(0.6, 0.4, 220);
    this.comboCount = 0;
    this.comboTimer = 0;
    this.showBanner(banner, 1.1, 'oil', 0);
  }

  private updateTrackEvents(dt: number): void {
    const events = this.track.events;
    if (!events) return;
    const player = this.racers[this.playerIndex];
    const racing = this.phase === 'racing';
    events.update(racing ? this.raceTime : 0, dt, player?.trackS ?? 0);
    if (racing && player && !player.finished && events.notice && events.notice !== this.stormNotice) {
      this.showBanner(events.notice, 1.8, 'oil', 0);
    }
    this.stormNotice = events.notice;
    this.skyUniforms.uDust.value = Math.min(0.94, events.haze * 1.1);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = this.baseFogDensity + events.haze * 0.03;
    fog.color.copy(this.baseFogColor).lerp(this.weather === 'night' ? STORM_NIGHT : STORM_DAY, Math.min(1, events.haze * 1.6));
  }

  private consumeRacerShield(r: RacerState, reasonLabel: string): boolean {
    if (r.shieldTimer <= 0) return false;
    r.shieldTimer = 0;
    if (r.shieldMesh) r.shieldMesh.visible = false;
    r.hitCooldown = Math.max(r.hitCooldown, 0.75);
    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      this.spawnSpark(
        r.position.x + Math.cos(ang) * 1.1,
        r.position.y + 0.9,
        r.position.z + Math.sin(ang) * 1.1,
        Math.cos(ang) * 8,
        2.5 + Math.random() * 3,
        Math.sin(ang) * 8,
        k % 2 === 0 ? 0x34d399 : 0xa7f3d0,
        0.34,
        1.35,
        0.9,
        -10
      );
    }
    if (r.isPlayer) {
      this.raceTelemetry.shieldBlocks += 1;
      this.sound.playShieldBreak();
      this.cameraShake = Math.max(this.cameraShake, 0.14);
      this.rumble(0.28, 0.32, 95);
      this.showBanner(reasonLabel, 1.15, 'shield_block', this.comboCount + 1);
    }
    return true;
  }

  private updateCatItemSystems(dt: number): void {
    this.itemBoxSystem?.update(dt, this.animTime);

    const totalLen = this.track.totalLength;
    const isRacing = this.phase === 'racing';

    // 1. Racer Item Box pickups, Roulette spin & Shield Bubble animation
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      if (r.shieldTimer > 0) {
        r.shieldTimer = Math.max(0, r.shieldTimer - dt);
        if (r.shieldMesh) {
          r.shieldMesh.visible = r.shieldTimer > 0;
          const r1 = r.shieldMesh.getObjectByName('ring1');
          const r2 = r.shieldMesh.getObjectByName('ring2');
          if (r1) r1.rotation.z += dt * 3.4;
          if (r2) r2.rotation.z -= dt * 2.8;
          const blink = r.shieldTimer < 1.3 ? 0.55 + Math.sin(this.animTime * 24) * 0.45 : 1;
          r.shieldMesh.scale.setScalar(0.96 + Math.sin(this.animTime * 6) * 0.04 * blink);
        }
      } else if (r.shieldMesh && r.shieldMesh.visible) {
        r.shieldMesh.visible = false;
      }

      if (!isRacing || r.isRemote || r.finished || r.respawnTimer > 0) continue;

      // Active roulette countdown
      if (r.rouletteTimer > 0) {
        r.rouletteTimer -= dt;
        const nextStep = Math.floor((1.15 - Math.max(0, r.rouletteTimer)) / 0.11);
        if (nextStep !== r.rouletteStep) {
          r.rouletteStep = nextStep;
          r.roulettePreview = CAT_ITEM_CYCLE[nextStep % CAT_ITEM_CYCLE.length];
          if (r.isPlayer) {
            this.sound.playItemRouletteTick(nextStep);
          }
        }
        if (r.rouletteTimer <= 0) {
          const rolled = rollWeightedCatItem(r.lastRank, this.racers.length);
          r.heldItem = rolled;
          r.roulettePreview = rolled;
          r.aiItemCooldown =
            r.aiArchetype === 'tactician'
              ? 1.1 + Math.random() * 1.4
              : 1.8 + Math.random() * 2.4;
          if (r.isPlayer) {
            this.sound.playItemLock();
            this.emitHud(true);
          }
        }
      }

      // Item box pickup collision
      if (r.heldItem === 'none' && r.rouletteTimer <= 0 && this.itemBoxSystem) {
        for (let bIdx = 0; bIdx < this.itemBoxSystem.boxes.length; bIdx++) {
          const box = this.itemBoxSystem.boxes[bIdx];
          if (box.respawnTimer > 0) continue;
          const dx = r.position.x - box.position.x;
          const dz = r.position.z - box.position.z;
          const dy = Math.abs(r.position.y - (box.position.y - 1.48));
          if (dy < 3.6 && dx * dx + dz * dz < 7.8) {
            box.respawnTimer = ITEM_BOX_RESPAWN;
            box.group.visible = false;
            if (this.onlineRoom) this.net.sendPickupTaken(box.id);
            r.rouletteTimer = 1.15;
            r.rouletteStep = -1;
            r.roulettePreview = CAT_ITEM_CYCLE[0];
            for (let k = 0; k < 10; k++) {
              const ang = (k / 10) * Math.PI * 2;
              this.spawnSpark(
                box.position.x,
                box.position.y,
                box.position.z,
                Math.cos(ang) * 7.5,
                2.5 + Math.random() * 3.5,
                Math.sin(ang) * 7.5,
                k % 2 === 0 ? 0xfacc15 : 0x38bdf8,
                0.35,
                1.25,
                0.85,
                -11
              );
            }
            if (r.isPlayer) {
              this.sound.playItemRouletteTick(0);
              this.rumble(0.22, 0.28, 75);
              this.emitHud(true);
            }
            break;
          }
        }
      }

      // Smart AI item deployment!
      if (!r.isPlayer && r.heldItem !== 'none') {
        r.aiItemCooldown -= dt;
        if (r.aiItemCooldown <= 0) {
          const shouldFire =
            r.heldItem === 'turbo_fish' ||
            r.heldItem === 'catnip_shield' ||
            r.heldItem === 'milk_spill' ||
            (r.heldItem === 'yarn_homing' && r.lastRank > 1);
          if (shouldFire) {
            this.useRacerItem(r);
          } else {
            r.aiItemCooldown = 1.6;
          }
        }
      }
    }

    // 2. Update Homing Yarn Ball projectiles
    for (let i = this.yarnProjectiles.length - 1; i >= 0; i--) {
      const p = this.yarnProjectiles[i];
      p.ttl -= dt;
      p.s = (p.s + p.speed * dt) % totalLen;

      // Steer laterally toward locked target if still valid
      let targetRacer: RacerState | null = null;
      if (p.targetId) {
        targetRacer = this.racers.find((rc) => rc.id === p.targetId && !rc.finished && rc.respawnTimer <= 0) ?? null;
      }
      if (targetRacer) {
        const tProj = this.track.projectToTrack(targetRacer.position, targetRacer.trackS);
        p.lateral = THREE.MathUtils.damp(p.lateral, tProj.lateral, 9.5, dt);
      }

      const sample = this.track.getSampleAtS(p.s);
      const maxLat = Math.max(2.5, sample.roadHalfWidth - 1.4);
      p.lateral = THREE.MathUtils.clamp(p.lateral, -maxLat, maxLat);
      p.position.copy(sample.point).addScaledVector(sample.right, p.lateral);
      p.position.y += 0.92;
      p.mesh.position.copy(p.position);
      p.mesh.rotation.x += dt * 11;
      p.mesh.rotation.y += dt * 6;

      let hit = false;
      for (let rIdx = 0; rIdx < this.racers.length; rIdx++) {
        const victim = this.racers[rIdx];
        if (victim.id === p.ownerId || victim.isRemote || victim.respawnTimer > 0 || victim.finished) continue;
        const dx = victim.position.x - p.position.x;
        const dz = victim.position.z - p.position.z;
        const dy = Math.abs(victim.position.y - (p.position.y - 0.92));
        if (dy < 3.8 && dx * dx + dz * dz < 10.2) {
          hit = true;
          const ownerIsPlayer = this.racers[this.playerIndex]?.id === p.ownerId;
          if (!this.consumeRacerShield(victim, 'ESCUDO BLOQUEOU A LÃ!')) {
            this.applyHazardSpinout(victim, 1.22, 0.44, 1.5);
            victim.bumpRoll = (Math.random() < 0.5 ? 1 : -1) * 0.28;
            if (victim.isPlayer) {
              this.raceTelemetry.hardHits += 1;
              this.comboCount = 0;
              this.comboTimer = 0;
              this.sound.playCollision(0.95);
              this.cameraShake = Math.max(this.cameraShake, 0.36);
              this.rumble(0.7, 0.6, 220);
              this.showBanner('ACERTADO POR BOLA DE LÃ!', 1.3, 'yarn', 0);
            } else if (ownerIsPlayer) {
              this.raceTelemetry.itemHits += 1;
              this.sound.playBoost(false, this.comboCount + 1);
              this.showBanner(`ACERTOU ${victim.name.toUpperCase()}!`, 1.2, 'item_hit', this.comboCount + 1);
            }
          }
          for (let k = 0; k < 16; k++) {
            const ang = (k / 16) * Math.PI * 2;
            this.spawnParticle(
              p.position.x,
              p.position.y,
              p.position.z,
              Math.cos(ang) * 10,
              3.2 + Math.random() * 4.5,
              Math.sin(ang) * 10,
              k % 2 === 0 ? 0xf43f5e : 0xfda4af,
              0.46,
              1.15,
              0.14,
              -12
            );
          }
          break;
        }
      }

      if (hit || p.ttl <= 0) {
        this.scene.remove(p.mesh);
        disposeObject3DTree(p.mesh);
        this.yarnProjectiles.splice(i, 1);
      }
    }

    // 3. Update Milk Spill traps
    for (let i = this.milkSpills.length - 1; i >= 0; i--) {
      const m = this.milkSpills[i];
      m.ttl -= dt;
      if (m.armTimer > 0) m.armTimer -= dt;

      let triggered = false;
      for (let rIdx = 0; rIdx < this.racers.length; rIdx++) {
        const victim = this.racers[rIdx];
        if (victim.isRemote || victim.airborne || victim.respawnTimer > 0 || victim.finished) continue;
        if (m.armTimer > 0 && victim.id === m.ownerId) continue;
        const dx = victim.position.x - m.position.x;
        const dz = victim.position.z - m.position.z;
        const dy = Math.abs(victim.position.y - m.position.y);
        if (dy < 3.0 && dx * dx + dz * dz < 7.2) {
          triggered = true;
          const ownerIsPlayer = this.racers[this.playerIndex]?.id === m.ownerId && !victim.isPlayer;
          if (!this.consumeRacerShield(victim, 'ESCUDO BLOQUEOU LEITE!')) {
            this.applyHazardSpinout(victim, 1.15, 0.50, 1.25);
            victim.bumpRoll = (Math.random() < 0.5 ? 1 : -1) * 0.22;
            if (victim.isPlayer) {
              this.raceTelemetry.hardHits += 1;
              this.comboCount = 0;
              this.comboTimer = 0;
              this.sound.playMilkSplash();
              this.cameraShake = Math.max(this.cameraShake, 0.28);
              this.rumble(0.55, 0.45, 180);
              this.showBanner('ESCORREGOU NO LEITE!', 1.2, 'milk_slip', 0);
            } else if (ownerIsPlayer) {
              this.raceTelemetry.itemHits += 1;
              this.showBanner(`${victim.name.toUpperCase()} ESCORREGOU!`, 1.15, 'item_hit', this.comboCount + 1);
            }
          }
          for (let k = 0; k < 14; k++) {
            const ang = (k / 14) * Math.PI * 2;
            this.spawnParticle(
              m.position.x,
              m.position.y + 0.3,
              m.position.z,
              Math.cos(ang) * 7.2,
              2.8 + Math.random() * 3.0,
              Math.sin(ang) * 7.2,
              0xf8fafc,
              0.42,
              0.98,
              0.14,
              -12
            );
          }
          break;
        }
      }

      if (triggered || m.ttl <= 0) {
        this.scene.remove(m.mesh);
        disposeObject3DTree(m.mesh);
        this.milkSpills.splice(i, 1);
      }
    }
  }

  private spawnParticle(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    gravity = 0
  ): void {
    const scale = this.perfBudget.particleBudgetScale;
    if (scale < 0.99) {
      this.particleThrottleCursor = (this.particleThrottleCursor + 1) % 20;
      if (this.particleThrottleCursor / 20 >= scale) return;
    }
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const p = this.particles[idx];
    const colorChanged = p.color !== colorHex;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.color = colorHex;
    p.pos.set(px, py, pz);
    p.vel.set(vx, vy, vz);
    if (colorChanged) {
      _color.setHex(colorHex);
      this.particleMesh.setColorAt(idx, _color);
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private spawnSpark(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    maxLife: number,
    lengthScale = 1.0,
    widthScale = 1.0,
    gravity = -14
  ): void {
    const scale = this.perfBudget.particleBudgetScale;
    if (scale < 0.99) {
      this.sparkThrottleCursor = (this.sparkThrottleCursor + 1) % 20;
      if (this.sparkThrottleCursor / 20 >= scale) return;
    }
    const idx = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    const sp = this.sparks[idx];
    const colorChanged = sp.color !== colorHex;
    sp.active = true;
    sp.life = 0;
    sp.maxLife = maxLife;
    sp.lengthScale = lengthScale;
    sp.widthScale = widthScale;
    sp.gravity = gravity;
    sp.color = colorHex;
    sp.pos.set(px, py, pz);
    sp.vel.set(vx, vy, vz);
    if (colorChanged) {
      _color.setHex(colorHex);
      this.sparkMesh.setColorAt(idx, _color);
      if (this.sparkMesh.instanceColor) {
        this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private stampSkidmark(
    x: number,
    y: number,
    z: number,
    heading: number,
    rightX: number,
    rightZ: number,
    lateralOffset: number,
    upVec: THREE.Vector3,
    colorHex = 0x161922
  ): void {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % MAX_SKIDMARKS;
    _vec3A.set(x + rightX * lateralOffset, y + 0.065, z + rightZ * lateralOffset);
    _vec3B.set(0, 1, 0);
    _quat.setFromUnitVectors(_vec3B, upVec);
    _yawQuat.setFromAxisAngle(_vec3B, heading);
    _quat.multiply(_yawQuat).multiply(_flatQuat);
    _scaleVec.set(1, 1, 1);
    _mat4.compose(_vec3A, _quat, _scaleVec);
    this.skidMesh.setMatrixAt(idx, _mat4);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    _color.setHex(colorHex);
    this.skidMesh.setColorAt(idx, _color);
    if (this.skidMesh.instanceColor) {
      this.skidMesh.instanceColor.needsUpdate = true;
    }
  }

  public selectPilot(pilotId: PilotId): void {
    if (this.selectedPilotId === pilotId) return;
    this.sound.unlock();
    this.sound.playUiSelect();
    this.selectedPilotId = pilotId;
    const slot = PLAYABLE_CHARACTERS.find((c) => c.id === pilotId);
    if (this.customModelFoundAtUrl[pilotId] && !this.pilotRigPool.has(pilotId)) {
      this.pilotModelStatus[pilotId] = 'loading';
    }
    const currentPlayer = this.racers[this.playerIndex];
    if (this.phase === 'select' && currentPlayer) {
      this.orbitAngle = currentPlayer.heading + 0.54;
    }
    if (this.onlineRoom && slot) {
      this.net.updatePlayer(this.playerNickname, pilotId, slot.primaryColor);
    }
    void this.rebuildRacers();
    this.emitHud(true);
  }

  public setNickname(name: string): void {
    this.playerNickname = name.trim().slice(0, 18) || 'Piloto';
    const slot = PLAYABLE_CHARACTERS.find((c) => c.id === this.selectedPilotId) ?? PLAYABLE_CHARACTERS[0];
    if (this.onlineRoom) {
      this.net.updatePlayer(this.playerNickname, this.selectedPilotId, slot.primaryColor);
    }
  }

  public setDifficulty(diff: BotDifficulty): void {
    if (this.onlineRoom) {
      if (this.onlineRoom.hostId !== this.onlineSelfId) return;
      this.difficulty = diff;
      this.net.setRoomDifficulty(diff);
      this.emitHud(true);
      return;
    }
    this.difficulty = diff;
    this.emitHud(true);
  }

  private nextRaceHazards(): TrackHazardSettings {
    return this.onlineRoom?.hazards ?? this.preferredHazards;
  }

  /** Só alterna `visible`/`enabled`: nada é recriado nem recompilado. */
  private applyTrackHazards(next: TrackHazardSettings): void {
    this.activeHazards = next;
    for (let i = 0; i < this.track.hazards.length; i++) {
      const hz = this.track.hazards[i];
      hz.enabled = hz.type === 'oil' ? next.oil : hz.type === 'water' ? next.water : true;
      hz.mesh.visible = hz.enabled;
    }
    this.track.events?.configure(next);
    if (!next.yarn) this.resetGiantYarnBall();
  }

  /** Na seleção vale na hora; durante a corrida, só na próxima largada. Online, só o dono da sala altera. */
  public setTrackHazards(patch: Partial<TrackHazardSettings>): void {
    if (this.onlineRoom && !this.isOnlineHost()) return;
    this.preferredHazards = { ...this.preferredHazards, ...patch };
    saveTrackHazards(this.preferredHazards);
    if (this.onlineRoom) {
      this.onlineRoom.hazards = { ...this.onlineRoom.hazards, ...patch };
      this.net.setRoomHazards(this.onlineRoom.hazards);
    }
    if (this.phase === 'select') this.applyTrackHazards(this.nextRaceHazards());
    this.emitHud(true);
  }

  public getHealthSnapshot(): EngineHealthSnapshot {
    return this.watchdog.getSnapshot();
  }

  public setPerformanceMode(mode: PerformanceMode): EngineHealthSnapshot {
    const res = this.watchdog.setPerformanceMode(mode);
    this.perfBudget = res.budget;
    this.applyPerformanceBudget();
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
    return this.watchdog.getSnapshot();
  }

  public runHealthAuditAndOptimize(): EngineHealthSnapshot {
    let fixedCount = 0;

    // 1. Audit all racers for NaN, out-of-bounds, invalid timers, or invalid nitro/laps
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      if (this.sanitizeRacerState(r, null, 0)) {
        fixedCount += 1;
      }
      if (!Number.isFinite(r.nitro) || r.nitro < 0 || r.nitro > MAX_NITRO) {
        r.nitro = THREE.MathUtils.clamp(Number.isFinite(r.nitro) ? r.nitro : MAX_NITRO * 0.5, 0, MAX_NITRO);
        this.watchdog.recordAutoFix('physics', `Reserva de nitro de ${r.name} normalizada.`);
        fixedCount += 1;
      }
      if (!Number.isFinite(r.lap) || r.lap < 1) {
        r.lap = 1;
        this.watchdog.recordAutoFix('physics', `Contador de voltas de ${r.name} restaurado.`);
        fixedCount += 1;
      }
    }

    // 2. Audit giant yarn ball obstacles
    let yarnBroken = false;
    for (let i = 0; i < this.giantYarns.length; i++) {
      const y = this.giantYarns[i];
      if (!Number.isFinite(y.pos.x) || !Number.isFinite(y.pos.y) || !Number.isFinite(y.pos.z)) {
        yarnBroken = true;
        break;
      }
    }
    if (yarnBroken) {
      this.resetGiantYarnBall();
      this.watchdog.recordAutoFix('physics', 'Posição dos novelos gigantes corrigida automaticamente.');
      fixedCount += 1;
    }

    // 3. Audit nitro pickups respawn timers
    for (let i = 0; i < this.track.nitroPickups.length; i++) {
      const p = this.track.nitroPickups[i];
      if (!Number.isFinite(p.respawnTimer) || p.respawnTimer < 0 || p.respawnTimer > 15) {
        p.respawnTimer = 0;
        p.mesh.visible = true;
        this.watchdog.recordAutoFix('assets', 'Coletável de nitro travado foi reativado na pista.');
        fixedCount += 1;
      }
    }

    // 4. Clear stale stuck keyboard keys if paused or window unfocused
    if ((this.paused || !document.hasFocus()) && this.keys.size > 0) {
      this.clearAllInputs();
      this.watchdog.recordAutoFix('input', 'Teclas presas em memória foram limpas automaticamente.');
      fixedCount += 1;
    }

    // 5. Audit race timer & camera vectors
    if (!Number.isFinite(this.raceTime) || this.raceTime < 0) {
      this.raceTime = 0;
      this.watchdog.recordAutoFix('physics', 'Cronômetro da corrida corrigido.');
      fixedCount += 1;
    }
    if (!Number.isFinite(this.camPos.x) || !Number.isFinite(this.camLook.x)) {
      const player = this.racers[this.playerIndex];
      if (player) {
        this.camPos.set(player.position.x, player.position.y + 4.5, player.position.z - 9.5);
        this.camLook.copy(player.position);
      }
      this.watchdog.recordAutoFix('render', 'Câmera principal realinhada automaticamente.');
      fixedCount += 1;
    }

    // 6. Re-apply optimal adaptive rendering budget & resize cleanly
    this.applyPerformanceBudget();
    this.handleResize();

    const summary =
      fixedCount === 0
        ? '6 subsistemas verificados · nenhum erro encontrado e renderização otimizada.'
        : `6 subsistemas verificados · ${fixedCount} ${fixedCount === 1 ? 'ajuste aplicado' : 'ajustes aplicados'} automaticamente.`;
    this.watchdog.recordManualAudit(summary);
    return this.watchdog.getSnapshot();
  }

  private recoverRacerToTrack(r: RacerState, reason: string, dedupeKey: string): void {
    const safeS = Number.isFinite(r.trackS)
      ? ((r.trackS % this.track.totalLength) + this.track.totalLength) % this.track.totalLength
      : FINISH_S;
    const sample = this.track.getSampleAtS(safeS);
    r.position.copy(sample.point);
    r.position.y += 0.14;
    r.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    const resumeSpeed = this.phase === 'racing' ? 16 : 0;
    r.vx = Math.sin(r.heading) * resumeSpeed;
    r.vz = Math.cos(r.heading) * resumeSpeed;
    r.vy = 0;
    r.speed = resumeSpeed;
    r.airborne = false;
    this.resetDriftState(r);
    r.oilSpinTimer = 0;
    r.stuckTimer = 0;
    r.respawnTimer = 0;
    r.invulnTimer = Math.max(r.invulnTimer, 1.0);
    r.trackS = sample.s;
    r.lastS = sample.s;
    r.rig.root.position.copy(r.position);
    r.rig.root.rotation.set(0, r.heading, 0);
    r.rig.root.visible = true;
    if (r.isPlayer) {
      this.camYawSmoothed = r.heading;
    }
    this.watchdog.recordAutoFix('physics', reason, dedupeKey);
  }

  private sanitizeRacerState(r: RacerState, input: KartInput | null, dt: number): boolean {
    if (r.isRemote) return false;

    const invalidPos =
      !Number.isFinite(r.position.x) ||
      !Number.isFinite(r.position.y) ||
      !Number.isFinite(r.position.z);
    const invalidVel =
      !Number.isFinite(r.vx) ||
      !Number.isFinite(r.vz) ||
      !Number.isFinite(r.vy) ||
      !Number.isFinite(r.heading) ||
      !Number.isFinite(r.speed);

    if (invalidPos || invalidVel) {
      this.recoverRacerToTrack(
        r,
        `Coordenadas ou velocidade inválidas em ${r.name} recuperadas na pista.`,
        `nan_${r.id}`
      );
      return true;
    }

    // Out-of-bounds altitude safety guard (fell through floor or launched out of world)
    if (r.respawnTimer <= 0 && (r.position.y < -9 || r.position.y > 48)) {
      this.recoverRacerToTrack(
        r,
        `${r.name} escapou dos limites verticais e foi reposicionado suavemente.`,
        `oob_${r.id}`
      );
      return true;
    }

    // Silent stuck-kart detection while actively racing & pressing throttle
    if (
      this.phase === 'racing' &&
      !r.finished &&
      r.respawnTimer <= 0 &&
      !r.airborne &&
      r.oilSpinTimer <= 0 &&
      input &&
      input.accelerate &&
      !input.brake &&
      Math.hypot(r.vx, r.vz) < 1.35
    ) {
      r.stuckTimer += dt;
      if (r.stuckTimer >= 2.35) {
        this.recoverRacerToTrack(
          r,
          `${r.name} detectado preso em barreira e recolocado na linha central.`,
          `stuck_${r.id}`
        );
        return true;
      }
    } else if (dt > 0) {
      r.stuckTimer = Math.max(0, r.stuckTimer - dt * 2.5);
    }

    return false;
  }

  public connectOnline(): void {
    this.net.connect();
  }

  public createOnlineRoom(name?: string, code?: string): void {
    if (name) this.playerNickname = name.trim().slice(0, 18) || 'Piloto';
    const slot = PLAYABLE_CHARACTERS.find((c) => c.id === this.selectedPilotId) ?? PLAYABLE_CHARACTERS[0];
    this.onlineError = null;
    this.net.createRoom(this.playerNickname, this.selectedPilotId, slot.primaryColor, code, this.difficulty, this.preferredHazards, this.trackId);
  }

  public joinOnlineRoom(code: string, name?: string): void {
    if (name) this.playerNickname = name.trim().slice(0, 18) || 'Piloto';
    const slot = PLAYABLE_CHARACTERS.find((c) => c.id === this.selectedPilotId) ?? PLAYABLE_CHARACTERS[0];
    this.onlineError = null;
    this.net.joinRoom(code, this.playerNickname, this.selectedPilotId, slot.primaryColor, this.preferredHazards, this.trackId);
  }

  public leaveOnlineRoom(): void {
    this.net.leaveRoom();
    this.onlineRoom = null;
    this.onlineError = null;
    if (this.phase === 'select') this.applyTrackHazards(this.preferredHazards);
    this.emitHud(true);
  }

  public startOnlineRace(): void {
    this.sound.unlock();
    this.sound.setMusicPlaying(true);
    this.net.startRace();
  }

  public setMuted(muted: boolean): void {
    this.sound.unlock();
    this.sound.setMuted(muted);
    this.emitHud(true);
  }

  private persistAudioPrefs(): void {
    try {
      localStorage.setItem(
        AUDIO_PREFS_KEY,
        JSON.stringify({
          music: this.sound.getMusicVolume(),
          sfx: this.sound.getSfxVolume(),
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  public setMusicVolume(vol: number): void {
    this.sound.unlock();
    this.sound.setMusicVolume(vol);
    this.persistAudioPrefs();
    this.emitHud(true);
  }

  public setSfxVolume(vol: number): void {
    this.sound.unlock();
    this.sound.setSfxVolume(vol);
    this.persistAudioPrefs();
    this.emitHud(true);
  }

  public setGamepadEnabled(enabled: boolean): void {
    this.gamepadEnabled = enabled;
    if (!enabled) {
      this.analogSteer = this.touchSteer;
      this.analogThrottle = 0;
      this.analogBrake = 0;
      this.gamepadLookBack = false;
      this.gamepadName = null;
      this.activeGamepadIndex = null;
    }
    try {
      localStorage.setItem(PS5_PREF_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    this.emitHud(true);
  }

  private persistDisplayAndHandlingPrefs(): void {
    try {
      localStorage.setItem(
        DISPLAY_HANDLING_PREFS_KEY,
        JSON.stringify({
          brightness: Number(this.brightness.toFixed(2)),
          gamepadSensitivity: Number(this.gamepadSensitivity.toFixed(2)),
          keyboardSensitivity: Number(this.keyboardSensitivity.toFixed(2)),
          cameraDistance: this.cameraDistance,
          rumbleEnabled: this.rumbleEnabled,
          steeringAssist: this.steeringAssist,
          performanceMode: this.watchdog.getSnapshot().preferredMode,
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  private applyBrightness(): void {
    const b = this.brightness;
    this.renderer.toneMappingExposure = this.weatherBaseExposure * b;
    // Gently lift ambient fill when raising brightness in darker climates (night/rain)
    // and deepen softly when lowering brightness so colors stay rich rather than washed out.
    const isDarkWeather = this.weather === 'night' || this.weather === 'rain';
    const hemiMult =
      b >= 1.0
        ? 1.0 + (b - 1.0) * (isDarkWeather ? 0.55 : 0.18)
        : 0.72 + b * 0.28;
    const sunMult =
      b >= 1.0
        ? 1.0 + (b - 1.0) * (isDarkWeather ? 0.35 : 0.12)
        : 0.78 + b * 0.22;
    this.hemiLight.intensity = this.weatherBaseHemiIntensity * hemiMult;
    this.sunLight.intensity = this.weatherBaseSunIntensity * sunMult;
  }

  public setBrightness(val: number): void {
    if (!Number.isFinite(val)) return;
    this.brightness = THREE.MathUtils.clamp(val, 0.65, 1.45);
    this.applyBrightness();
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
  }

  public setCameraDistance(mode: CameraDistanceMode): void {
    if (mode !== 'close' && mode !== 'normal' && mode !== 'far') return;
    this.cameraDistance = mode;
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
  }

  public setRumbleEnabled(enabled: boolean): void {
    this.rumbleEnabled = enabled;
    this.persistDisplayAndHandlingPrefs();
    if (enabled) {
      this.rumble(0.28, 0.22, 90);
    }
    this.emitHud(true);
  }

  public setSteeringAssist(enabled: boolean): void {
    this.steeringAssist = enabled;
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
  }

  public setGamepadSensitivity(val: number): void {
    if (!Number.isFinite(val)) return;
    this.gamepadSensitivity = THREE.MathUtils.clamp(val, 0.6, 1.5);
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
  }

  public setKeyboardSensitivity(val: number): void {
    if (!Number.isFinite(val)) return;
    this.keyboardSensitivity = THREE.MathUtils.clamp(val, 0.6, 1.5);
    this.persistDisplayAndHandlingPrefs();
    this.emitHud(true);
  }

  public resetDisplayAndHandlingPrefs(): void {
    this.brightness = 1.0;
    this.cameraDistance = 'normal';
    this.rumbleEnabled = true;
    this.steeringAssist = true;
    this.gamepadEnabled = true;
    this.gamepadSensitivity = 1.0;
    this.keyboardSensitivity = 1.0;
    const perfRes = this.watchdog.setPerformanceMode('auto');
    this.perfBudget = perfRes.budget;
    this.applyPerformanceBudget();
    this.sound.setMuted(false);
    this.sound.setMusicVolume(0.4);
    this.sound.setSfxVolume(0.78);
    this.persistAudioPrefs();
    try {
      localStorage.setItem(PS5_PREF_KEY, '1');
    } catch {
      // ignore storage errors
    }
    this.applyBrightness();
    this.persistDisplayAndHandlingPrefs();
    this.setTrackHazards(DEFAULT_TRACK_HAZARDS);
    this.emitHud(true);
  }

  public setTouchControl(control: keyof KartInput, active: boolean): void {
    this.touchInput[control] = active;
    if (active) this.sound.unlock();
  }

  public setTouchSteer(value: number): void {
    const clamped = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    this.touchSteer = clamped;
    if (Math.abs(clamped) > 0.08) this.sound.unlock();
  }

  public toggleNitro(): void {
    this.sound.unlock();
    const player = this.racers[this.playerIndex];
    if (!player || this.phase !== 'racing' || this.paused) return;
    if (this.nitroToggled) {
      this.nitroToggled = false;
    } else if (player.nitro > 0.5) {
      this.nitroToggled = true;
    }
    this.emitHud(true);
  }

  public triggerNitroPulse(): void {
    this.toggleNitro();
  }

  private emitLoadingProgress(patch: Partial<AssetLoadingState>): void {
    const nextProgress =
      typeof patch.progress === 'number'
        ? Math.max(this.loadingProgressState.progress, Math.min(100, Math.round(patch.progress)))
        : this.loadingProgressState.progress;
    this.loadingProgressState = {
      ...this.loadingProgressState,
      ...patch,
      progress: patch.error ? this.loadingProgressState.progress : nextProgress,
    };
    this.loadingProgressListener?.({ ...this.loadingProgressState });
  }

  public setLoadingProgressListener(cb: ((state: AssetLoadingState) => void) | null): void {
    this.loadingProgressListener = cb;
    if (cb) {
      cb({ ...this.loadingProgressState });
    }
  }

  public retryAssetStreaming(): void {
    if (this.disposed) return;
    this.backgroundAssetsStarted = false;
    this.loadingProgressState = {
      progress: 4,
      stageLabel: 'Reconectando download 3D...',
      ready: false,
      error: null,
    };
    this.loadingProgressListener?.({ ...this.loadingProgressState });
    this.beginAssetStreaming();
  }

  public beginAssetStreaming(): void {
    if (this.backgroundAssetsStarted || this.disposed) return;
    this.backgroundAssetsStarted = true;

    let downloadFrac = 0;
    let heroMounted = 0;
    let propsMounted = 0;
    let treesMounted = 0;
    let extraPilotsMounted = 0;
    let shadersCompiled = 0;

    const recomputeAndEmit = (stageLabel?: string) => {
      if (this.disposed) return;
      // Weighted real progress:
      // 50% parallel pack downloads | 12% hero pilot | 14% scenery props | 12% trees | 8% other 3 pilots | 4% shader warmup
      const pct =
        downloadFrac * 50 +
        heroMounted * 12 +
        (propsMounted / 6) * 14 +
        (treesMounted / 5) * 12 +
        (extraPilotsMounted / 3) * 8 +
        shadersCompiled * 4;
      this.emitLoadingProgress({
        progress: Math.min(99, pct),
        ...(stageLabel ? { stageLabel } : {}),
      });
    };

    const unsubDownload = subscribePackDownloadProgress((frac) => {
      downloadFrac = Math.max(downloadFrac, frac);
      recomputeAndEmit(downloadFrac < 0.99 ? 'Baixando pilotos e pista 3D...' : 'Montando pilotos e cenário 3D...');
    });

    const load = (async () => {
      try {
        // 1. Download BOTH compact WebP+Meshopt packs (all 4 pilots + full 3D world) IN PARALLEL!
        const { pilotsOk, worldOk } = await preloadAllGamePacks();
        unsubDownload();
        if (this.disposed) return;

        if (!pilotsOk && !worldOk) {
          this.backgroundAssetsStarted = false;
          this.emitLoadingProgress({
            stageLabel: 'Falha ao baixar modelos 3D',
            ready: false,
            error: 'Não foi possível carregar os modelos 3D. Verifique sua conexão e tente novamente.',
          });
          return;
        }

        downloadFrac = 1;
        recomputeAndEmit('Montando pilotos e cenário 3D...');

        // 2. Immediately build the hero pilot FIRST so it appears right on the start podium!
        const heroJob = this.rebuildRacers(false)
          .then(() => {
            heroMounted = 1;
            recomputeAndEmit('Montando cenário 3D da pista...');
          })
          .catch((err) => {
            console.warn('[MeowKart] Initial racer build warning:', err);
            heroMounted = 1;
            recomputeAndEmit();
          });

        // 3. Simultaneously instantiate scenery props + forest from the already-cached world pack!
        const modelsJob = this.mountTrackModels((props, trees) => {
          propsMounted = Math.max(propsMounted, props);
          treesMounted = Math.max(treesMounted, trees);
          recomputeAndEmit();
        });

        await heroJob;
        if (this.disposed) return;

        // 4. Pre-warm the other 3 playable pilots from RAM/Cache so character switching & race start are instant!
        const remainingPilotsJob = this.prewarmRemainingPilots((doneCount) => {
          extraPilotsMounted = Math.max(extraPilotsMounted, Math.min(3, doneCount));
          recomputeAndEmit('Preparando os 4 pilotos...');
        }).catch((err) => {
          console.warn('[MeowKart] Pilot prewarm warning:', err);
          extraPilotsMounted = 3;
          recomputeAndEmit();
        });

        await Promise.allSettled([modelsJob, remainingPilotsJob]);
        if (this.disposed) return;

        // 5. Async WebGL shader pre-compilation so the first frame & race start have ZERO shader hitch!
        this.emitLoadingProgress({ stageLabel: 'Finalizando iluminação...', progress: 96 });
        try {
          await this.prewarmGpu((frac) => {
            shadersCompiled = frac;
            recomputeAndEmit('Aquecendo gráficos e climas...');
          });
        } catch (err) {
          console.warn('[MeowKart] GPU prewarm warning:', err);
        }

        shadersCompiled = 1;
        if (!this.disposed) {
          this.emitLoadingProgress({
            progress: 100,
            stageLabel: 'Tudo pronto!',
            ready: true,
            error: null,
          });
        }
      } catch (err) {
        unsubDownload();
        console.warn('[MeowKart] Asset streaming warning:', err);
        if (!this.disposed) {
          this.emitLoadingProgress({
            progress: 100,
            stageLabel: 'Tudo pronto!',
            ready: true,
            error: null,
          });
        }
      }
    })();
    // Uma troca de pista pedida durante o carregamento espera ele terminar
    this.trackSwap = this.trackSwap.then(() => load);
  }

  /** Carrega os modelos 3D da pista atual; se ela for trocada no meio, descarta o que chegar. */
  private async mountTrackModels(onStep: (props: number, trees: number) => void): Promise<void> {
    const track = this.track;
    const stale = () => this.disposed || this.track !== track;
    let props = 0;
    let trees = 0;
    const step = (nextProps: number, nextTrees: number) => {
      props = Math.max(props, Math.min(6, nextProps));
      trees = Math.max(trees, Math.min(5, nextTrees));
      onStep(props, trees);
    };

    const propsJob = loadAndPlaceSceneryProps(
      track.sceneryProps,
      this.renderer,
      this.useLeanAssetsFlag,
      this.textures.contactShadow,
      (mounted) => step(mounted, 0)
    ).then(async (loaded) => {
      if (stale()) return loaded.dispose();
      this.glbSceneryProps = loaded;
      this.scene.add(loaded.group);
      await loaded.readyPromise;
    });
    const forestJob = loadAndPlaceGlbTrees(
      track.treeSpots,
      this.renderer,
      this.useLeanAssetsFlag,
      this.textures.contactShadow,
      (mounted) => step(0, mounted)
    ).then(async (forest) => {
      if (stale()) return forest.dispose();
      this.glbForest = forest;
      this.scene.add(forest.group);
      await forest.readyPromise;
    });

    const results = await Promise.allSettled([propsJob, forestJob]);
    for (const res of results) {
      if (res.status === 'rejected') console.warn('[MeowKart] Failed to load track models:', res.reason);
    }
    step(6, 5);
  }

  /** O navegador só libera áudio após um clique: o botão Jogar chama isto antes da corrida. */
  public unlockAudio(): void {
    this.sound.unlock();
  }

  /**
   * Desenha tudo o que o jogo pode mostrar (4 pilotos, itens, chuva, neve, noite, reflexos,
   * fogos) durante a tela de load. Assim nenhum shader, textura ou malha estreia na corrida.
   */
  private async prewarmGpu(onStep: (frac: number) => void): Promise<void> {
    if (this.contextLost) return;
    const r = this.renderer;
    const startWeather = this.weather;
    const pause = () => new Promise<void>((res) => window.setTimeout(res, 0));
    this.prewarming = true;

    const extras = new THREE.Group();
    this.pilotRigPool.forEach(({ rig }) => {
      if (!rig.root.parent) extras.add(rig.root);
    });
    this.scene.add(extras);

    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
    });

    try {
      // Compila em paralelo, para o MESMO alvo em que a cena é desenhada
      r.setRenderTarget(this.cinema ? this.cinema.sceneTarget : null);
      const compiled = r.compileAsync(this.scene, this.camera);
      r.setRenderTarget(null);
      await Promise.race([compiled, new Promise((res) => window.setTimeout(res, 15000))]);
      onStep(0.4);
      if (this.disposed) return;

      const px = new Uint8Array(4);
      const gl = r.getContext();
      const look = this.camera.getWorldDirection(new THREE.Vector3());
      const kinds: WeatherKind[] = this.isSoftwareGl ? ['day'] : this.trackId === 'deserto' ? ['night', 'day'] : ['night', 'rain', 'snow', 'day'];
      for (let i = 0; i < kinds.length; i++) {
        this.applyWeather(kinds[i]);
        // applyWeather esconde o que não é do clima; aqui queremos tudo visível
        for (const o of hidden) o.visible = true;
        r.shadowMap.needsUpdate = true;
        this.drawFrame(1 / 60);
        // Olhando para o sol: aquece também o passe de raios de luz
        this.cinema?.render(this.scene, this.camera, look, 1, 1 / 60, 0, r.toneMappingExposure);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // espera a GPU terminar de verdade
        onStep(0.4 + (0.6 * (i + 1)) / kinds.length);
        await pause();
        if (this.disposed) return;
      }
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      while (extras.children.length) extras.remove(extras.children[0]);
      this.scene.remove(extras);
      if (!this.disposed) this.applyWeather(startWeather);
      // O jogador pode ter mudado os obstáculos durante o load: vale a escolha atual, não a de antes
      this.applyTrackHazards(this.activeHazards);
      r.shadowMap.needsUpdate = true;
      this.lastTimestamp = performance.now();
      this.prewarming = false;
    }
  }

  public startRace(): void {
    this.beginAssetStreaming();
    if (this.onlineRoom && this.onlineRoom.hostId === this.onlineSelfId) {
      this.startOnlineRace();
      return;
    }
    this.paused = false;
    this.nitroToggled = false;
    this.smoothedSpeedKmh = 0;
    this.speedListener?.(0, false, 0);
    this.waterSplashIntensity = 0;
    this.waterSplashListener?.(0);
    this.sound.unlock();
    this.applyWeather(this.pickRandomWeather());
    void this.rebuildRacers(true).then(() => {
      this.track.events?.reset(Math.random() * 1e9);
      this.stormNotice = null;
      this.applyTrackHazards(this.nextRaceHazards());
      this.resetTransientVisuals();
      this.phase = 'countdown';
      this.countdownTimer = 3.2;
      this.goBannerTimer = 0;
      this.lastCountdownBeep = 4;
      this.raceTime = 0;
      this.boostBanner = null;
      this.boostBannerTimer = 0;
      this.activeAlert = null;
      this.comboCount = 0;
      this.comboTimer = 0;
      this.resetFireworks();
      this.glbSceneryProps?.setVictoryMode?.(false);
      this.sound.setFinalLap(false);
      this.sound.setMusicPlaying(true);
      this.emitHud(true);
    });
  }

  public setSpeedListener(
    cb: ((speedKmh: number, isLit: boolean, boostIntensity: number) => void) | null
  ): void {
    this.speedListener = cb;
    if (cb) {
      const player = this.racers[this.playerIndex];
      const isLit = Boolean(player && (player.nitroActive || player.boostTimer > 0));
      cb(this.smoothedSpeedKmh, isLit, isLit ? 0.65 : 0);
    }
  }

  public setWaterSplashListener(cb: ((intensity: number) => void) | null): void {
    this.waterSplashListener = cb;
    if (cb) {
      cb(this.waterSplashIntensity);
    }
  }

  public setPaused(next: boolean): void {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    if (this.paused === next) return;
    this.paused = next;
    if (next) {
      this.clearAllInputs();
      this.sound.setMusicPlaying(false);
      this.sound.updateContinuous(false, 0, false, 0, false, 'asphalt');
    } else {
      this.sound.setMusicPlaying(true);
      this.lastTimestamp = performance.now();
    }
    this.emitHud(true);
  }

  public togglePause(): void {
    this.setPaused(!this.paused);
  }

  public getPersistedRecords(): PersistedRecords {
    return {
      bestLap: this.records.bestLap,
      bestRace: this.records.bestRace,
      winsByPilot: { ...this.records.winsByPilot },
    };
  }

  /** A conta na nuvem guarda só os tempos da pista 1. */
  public applyCloudRecords(cloud: PersistedRecords): void {
    if (this.trackId !== 'vale') return;
    const mergeFaster = (a: number | null, b: number | null): number | null => {
      if (a !== null && b !== null) return Math.min(a, b);
      return a ?? b;
    };
    this.records = {
      bestLap: mergeFaster(this.records.bestLap, cloud.bestLap),
      bestRace: mergeFaster(this.records.bestRace, cloud.bestRace),
      winsByPilot: {
        pilot_1: Math.max(this.records.winsByPilot.pilot_1, cloud.winsByPilot.pilot_1 ?? 0),
        pilot_2: Math.max(this.records.winsByPilot.pilot_2, cloud.winsByPilot.pilot_2 ?? 0),
        pilot_3: Math.max(this.records.winsByPilot.pilot_3, cloud.winsByPilot.pilot_3 ?? 0),
        pilot_4: Math.max(this.records.winsByPilot.pilot_4, cloud.winsByPilot.pilot_4 ?? 0),
      },
    };
    saveRecords(this.records, this.trackId);
    this.emitHud(true);
  }

  public returnToSelect(): void {
    this.paused = false;
    this.goBannerTimer = 0;
    this.clearAllInputs();
    this.resetGiantYarnBall();
    this.resetFireworks();
    this.glbSceneryProps?.setVictoryMode?.(false);
    // Vindo da cena final, a câmera corta direto para o piloto em vez de atravessar o pódio
    if (this.phase === 'finished') this.showcaseInitialized = false;
    this.phase = 'select';
    this.applyTrackHazards(this.nextRaceHazards());
    this.applyWeather('day');
    this.sound.setFinalLap(false);
    this.sound.setMusicPlaying(false);
    this.sound.updateContinuous(false, 0, false, 0, false, 'asphalt', false);
    if (this.onlineRoom && this.isOnlineHost()) {
      this.net.returnToLobby();
    }
    void this.rebuildRacers(false).then(() => {
      const player = this.racers[this.playerIndex];
      if (player) {
        this.orbitAngle = player.heading + 0.54;
      }
      this.emitHud(true);
    });
  }

  private isOnlineHost(): boolean {
    return Boolean(this.onlineRoom && this.onlineSelfId && this.onlineRoom.hostId === this.onlineSelfId);
  }

  /**
   * Handles mid-race disconnect bot takeover & host migration seamlessly in place
   * without resetting any kart positions, laps, or 3D rigs!
   */
  private reconcileOnlineRoomMidRace(room: RoomState): void {
    const amHost = Boolean(this.onlineSelfId && room.hostId === this.onlineSelfId);
    const bots = room.bots ?? [];

    // 1. Convert any disconnected human racer into its assigned takeover bot in place
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      if (b.replacedPlayerId) {
        const existing = this.racers.find((r) => r.id === b.replacedPlayerId);
        if (existing) {
          const charInfo = PLAYABLE_CHARACTERS.find((c) => c.id === b.pilotId) ?? PLAYABLE_CHARACTERS[0];
          existing.id = b.id;
          existing.name = b.name;
          existing.isOnlineBot = true;
          existing.aiSkill = charInfo.aiSkill;
          existing.aiLane = charInfo.preferredLane;
          if (amHost) {
            this.promoteRemoteRacerToLocalAi(existing);
          } else {
            existing.isRemote = true;
          }
          this.watchdog.recordAutoFix(
            'physics',
            `Bot assumiu automaticamente o kart de ${b.name} após desconexão.`,
            `takeover_${b.id}`
          );
        }
      }
    }

    // 2. If this client became the new host mid-race, take over local AI simulation of ALL room bots!
    if (amHost) {
      for (let i = 0; i < this.racers.length; i++) {
        const r = this.racers[i];
        if (r.isOnlineBot && r.isRemote) {
          this.promoteRemoteRacerToLocalAi(r);
        }
      }
    }
  }

  private promoteRemoteRacerToLocalAi(r: RacerState): void {
    r.isRemote = false;
    r.remoteTarget = null;
    const proj = this.track.projectToTrack(r.position, r.trackS);
    r.trackS = proj.sample.s;
    r.lastS = proj.sample.s;
    const spd = Math.max(0, Number.isFinite(r.speed) ? r.speed : 0);
    r.vx = Math.sin(r.heading) * spd;
    r.vz = Math.cos(r.heading) * spd;
    r.vy = 0;
    r.airborne = false;
    r.stuckTimer = 0;
    // Sync checkpoint mask with current lap progress so next lap trigger works cleanly
    const normS = ((r.trackS - FINISH_S) % this.track.totalLength + this.track.totalLength) % this.track.totalLength / this.track.totalLength;
    if (normS >= 0.25) r.checkpointMask |= 1;
    if (normS >= 0.5) r.checkpointMask |= 2;
    if (normS >= 0.75) r.checkpointMask |= 4;
  }

  private clearAllInputs(): void {
    this.keys.clear();
    this.touchInput.accelerate = false;
    this.touchInput.brake = false;
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.drift = false;
    this.touchInput.nitro = false;
    this.touchSteer = 0;
    this.nitroToggled = false;
    this.analogSteer = 0;
  }

  private handleWindowBlur = (): void => {
    this.clearAllInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAllInputs();
    }
  };

  private detectGamepadLabel(gp: Gamepad): string {
    const id = gp.id || '';
    if (/ps6|playstation\s*6|dualsense\s*2/i.test(id)) return 'Controle PS6';
    if (/dualsense|ps5|playstation\s*5/i.test(id)) return 'Controle PS5';
    if (/xbox|xinput|microsoft|045e|series\s*[xs]|one\s*controller|360/i.test(id)) {
      return 'Controle Xbox';
    }
    if (/dualshock|ps4|playstation|sony|054c/i.test(id)) return 'Controle PlayStation';
    return 'Controle conectado';
  }

  private getActiveGamepad(): Gamepad | null {
    if (!this.gamepadEnabled) return null;
    const pads = navigator.getGamepads?.();
    if (!pads) return null;
    if (this.activeGamepadIndex !== null) {
      const current = pads[this.activeGamepadIndex];
      if (current && current.connected) return current;
    }
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) {
        this.activeGamepadIndex = p.index;
        return p;
      }
    }
    return null;
  }

  private handleGamepadConnected = (e: GamepadEvent): void => {
    this.activeGamepadIndex = e.gamepad.index;
    if (this.gamepadEnabled) {
      this.gamepadName = this.detectGamepadLabel(e.gamepad);
    }
    this.emitHud(true);
  };

  private handleGamepadDisconnected = (e: GamepadEvent): void => {
    if (this.activeGamepadIndex === e.gamepad.index) {
      this.activeGamepadIndex = null;
      const next = this.getActiveGamepad();
      this.gamepadName = next ? this.detectGamepadLabel(next) : null;
      if (!next) this.analogSteer = 0;
      this.emitHud(true);
    }
  };

  private rumble(strong = 0.5, weak = 0.35, durationMs = 140): void {
    if (!this.gamepadEnabled || !this.rumbleEnabled) return;
    try {
      const gp = this.getActiveGamepad();
      if (!gp) return;
      const extended = gp as unknown as {
        vibrationActuator?: { playEffect?: (t: string, opts: object) => Promise<void> };
        hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> }>;
      };
      if (typeof extended.vibrationActuator?.playEffect === 'function') {
        void extended.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: Math.min(1, weak),
          strongMagnitude: Math.min(1, strong),
        });
      } else if (typeof extended.hapticActuators?.[0]?.pulse === 'function') {
        void extended.hapticActuators[0].pulse(Math.min(1, Math.max(strong, weak)), durationMs);
      }
    } catch {
      // ignore unsupported actuator
    }
  }

  private async loadPilotRig(
    slot: (typeof PLAYABLE_CHARACTERS)[number],
    colorOverride?: string,
    priority: GlbPriority = 'high'
  ): Promise<{ rig: KartVisualRig; status: 'default' | 'custom' | 'error' }> {
    const urlPath = this.customModelFoundAtUrl[slot.id];
    if (urlPath) {
      try {
        const rig = await loadCustomKartModel(
          urlPath,
          this.textures.contactShadow,
          slot.modelScale ?? 1,
          slot.modelYawOffset ?? 0,
          priority
        );
        return { rig, status: 'custom' };
      } catch {
        const rig = buildProceduralKart(
          {
            primaryColor: colorOverride || slot.primaryColor,
            secondaryColor: slot.secondaryColor,
            accentColor: slot.accentColor,
            furColor: slot.furColor,
          },
          this.textures.contactShadow
        );
        return { rig, status: 'error' };
      }
    }
    const rig = buildProceduralKart(
      {
        primaryColor: colorOverride || slot.primaryColor,
        secondaryColor: slot.secondaryColor,
        accentColor: slot.accentColor,
        furColor: slot.furColor,
      },
      this.textures.contactShadow
    );
    return { rig, status: 'default' };
  }

  private async acquirePooledPilotRig(
    slot: (typeof PLAYABLE_CHARACTERS)[number],
    priority: GlbPriority = 'critical'
  ): Promise<{ rig: KartVisualRig; status: 'default' | 'custom' | 'error' }> {
    const cached = this.pilotRigPool.get(slot.id);
    if (cached) return cached;

    let inFlight = this.pilotRigInFlight.get(slot.id);
    if (!inFlight) {
      inFlight = this.loadPilotRig(slot, undefined, priority).then((loaded) => {
        this.pilotRigInFlight.delete(slot.id);
        if (this.disposed) {
          disposeKartRig(loaded.rig);
          return loaded;
        }
        this.pilotRigPool.set(slot.id, loaded);
        this.pooledRigsSet.add(loaded.rig);
        return loaded;
      });
      this.pilotRigInFlight.set(slot.id, inFlight);
    } else if (priority === 'critical' || priority === 'high') {
      // Promote already-queued pilot fetch immediately into the fast lane (zero duplicate work!)
      const urlPath = this.customModelFoundAtUrl[slot.id];
      if (urlPath) {
        promoteGlbPriority(urlPath, priority);
      }
    }
    return inFlight;
  }

  private async prewarmRemainingPilots(onEachDone?: (doneCount: number) => void): Promise<void> {
    const remaining = PLAYABLE_CHARACTERS.filter(
      (slot) => !this.pilotRigPool.has(slot.id) && !this.pilotRigInFlight.has(slot.id)
    );
    if (remaining.length === 0) {
      onEachDone?.(3);
      return;
    }

    // Ensure the unified 4-pilot WebP+Meshopt pack is cached (0 network requests if already preloaded!)
    await prefetchGlbPack('pilots', PILOTS_PACK_URLS, 'high');

    let done = 0;
    for (const slot of remaining) {
      if (this.disposed) return;
      try {
        await this.acquirePooledPilotRig(slot, 'high');
      } catch (err) {
        console.warn(`[MeowKart] Pilot prewarm warning (${slot.id}):`, err);
      }
      done += 1;
      onEachDone?.(done);
    }
  }

  private resetRigTransforms(rig: KartVisualRig): void {
    rig.root.visible = true;
    rig.root.scale.set(1, 1, 1);
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.bodyPivot.scale.set(1, 1, 1);
    for (let i = 0; i < rig.nitroFlames.length; i++) {
      rig.nitroFlames[i].visible = false;
    }
    for (let i = 0; i < rig.wheelBlurDiscs.length; i++) {
      rig.wheelBlurDiscs[i].visible = false;
    }
    rig.driftVfx.group.visible = false;
    rig.driftVfx.pulseRing.visible = false;
  }

  private async rebuildRacers(includeRivals = false): Promise<void> {
    const myGen = ++this.rebuildGen;

    const pilotSlot = PLAYABLE_CHARACTERS.find((c) => c.id === this.selectedPilotId) ?? PLAYABLE_CHARACTERS[0];

    // 4-slot staggered starting grid strictly for the 4 playable characters
    const gridSlots = [
      { back: 6, lat: -3.8 },
      { back: 10, lat: 3.8 },
      { back: 14, lat: -3.8 },
      { back: 18, lat: 3.8 },
    ];

    const isOnlineRace = Boolean(includeRivals && this.onlineRoom);
    const amOnlineHost = this.isOnlineHost();
    const remotePlayers = isOnlineRace && this.onlineRoom
      ? this.onlineRoom.players.filter((rp) => rp.id !== this.onlineSelfId)
      : [];

    // Online mode uses the server-authoritative bot roster (exact unpicked playable characters to total 4 competitors).
    // Offline solo mode uses the other 3 playable characters.
    const onlineBots = isOnlineRace && this.onlineRoom ? (this.onlineRoom.bots ?? []) : [];

    const takenPilotIds = new Set<PilotId>([pilotSlot.id]);
    for (const rp of remotePlayers) {
      takenPilotIds.add(rp.pilotId);
    }
    const soloRivals =
      includeRivals && !isOnlineRace
        ? PLAYABLE_CHARACTERS.filter((c) => !takenPilotIds.has(c.id)).slice(0, PLAYABLE_CHARACTERS.length - 1)
        : [];

    // Track which pooled pilot IDs are already claimed on this grid so duplicate online picks get fresh instances
    const claimedPoolIds = new Set<PilotId>([pilotSlot.id]);

    // Reuse pooled rigs (<1ms switch!) for player + unique AI/remote pilots
    const [playerLoaded, remoteLoadedList, onlineBotLoadedList, rivalLoadedList] = await Promise.all([
      this.acquirePooledPilotRig(pilotSlot),
      Promise.all(
        remotePlayers.map(async (rp) => {
          const charInfo = PLAYABLE_CHARACTERS.find((c) => c.id === rp.pilotId) ?? PLAYABLE_CHARACTERS[0];
          const canUsePool = !claimedPoolIds.has(charInfo.id) && (!rp.color || rp.color === charInfo.primaryColor);
          if (canUsePool) {
            claimedPoolIds.add(charInfo.id);
            const loaded = await this.acquirePooledPilotRig(charInfo);
            return { rp, charInfo, rig: loaded.rig };
          }
          const loaded = await this.loadPilotRig(charInfo, rp.color || charInfo.primaryColor);
          return { rp, charInfo, rig: loaded.rig };
        })
      ),
      Promise.all(
        onlineBots.map(async (bot) => {
          const charInfo = PLAYABLE_CHARACTERS.find((c) => c.id === bot.pilotId) ?? PLAYABLE_CHARACTERS[0];
          const canUsePool = !claimedPoolIds.has(charInfo.id) && (!bot.color || bot.color === charInfo.primaryColor);
          if (canUsePool) {
            claimedPoolIds.add(charInfo.id);
            const loaded = await this.acquirePooledPilotRig(charInfo);
            return { bot, charInfo, rig: loaded.rig };
          }
          const loaded = await this.loadPilotRig(charInfo, bot.color || charInfo.primaryColor);
          return { bot, charInfo, rig: loaded.rig };
        })
      ),
      Promise.all(
        soloRivals.map(async (rivalSlot) => {
          claimedPoolIds.add(rivalSlot.id);
          const loaded = await this.acquirePooledPilotRig(rivalSlot);
          return { rivalSlot, rig: loaded.rig };
        })
      ),
    ]);

    const playerRig = playerLoaded.rig;

    // Abort stale async rebuild without disposing persistent pooled rigs!
    if (myGen !== this.rebuildGen || this.disposed) {
      if (!this.pooledRigsSet.has(playerRig)) disposeKartRig(playerRig);
      remoteLoadedList.forEach((item) => {
        if (!this.pooledRigsSet.has(item.rig)) disposeKartRig(item.rig);
      });
      onlineBotLoadedList.forEach((item) => {
        if (!this.pooledRigsSet.has(item.rig)) disposeKartRig(item.rig);
      });
      rivalLoadedList.forEach((item) => {
        if (!this.pooledRigsSet.has(item.rig)) disposeKartRig(item.rig);
      });
      return;
    }

    this.pilotModelStatus[pilotSlot.id] = playerLoaded.status;

    // Detach previous rigs from scene; only dispose non-pooled rigs (pooled rigs stay GPU-warm!)
    this.racers.forEach((r) => {
      this.scene.remove(r.rig.root);
      if (!this.pooledRigsSet.has(r.rig)) {
        disposeKartRig(r.rig);
      }
    });
    this.racers = [];

    this.resetRigTransforms(playerRig);
    remoteLoadedList.forEach((item) => this.resetRigTransforms(item.rig));
    onlineBotLoadedList.forEach((item) => this.resetRigTransforms(item.rig));
    rivalLoadedList.forEach((item) => this.resetRigTransforms(item.rig));

    const createState = (
      id: string,
      name: string,
      number: string,
      color: string,
      isPlayer: boolean,
      rig: KartVisualRig,
      slotIdx: number,
      stats: { topSpeed: number; acceleration: number; handling: number; driftGrip: number; weight: number },
      aiSkill = 1,
      aiLane = 0,
      aiArchetype: AiArchetype = 'tactician'
    ): RacerState => {
      const gs = gridSlots[Math.min(gridSlots.length - 1, Math.max(0, slotIdx))];
      const finishSample = this.track.getSampleAtS(FINISH_S);
      const pos = finishSample.point
        .clone()
        .addScaledVector(finishSample.tangent, -gs.back)
        .addScaledVector(finishSample.right, gs.lat);
      const spawnS = (FINISH_S - gs.back + this.track.totalLength) % this.track.totalLength;
      const heading = Math.atan2(finishSample.tangent.x, finishSample.tangent.z);
      rig.root.position.copy(pos);
      rig.root.rotation.set(0, heading, 0);
      this.scene.add(rig.root);

      return {
        id,
        name,
        number,
        color,
        isPlayer,
        rig,
        position: pos,
        vx: 0,
        vz: 0,
        heading,
        speed: 0,
        vy: 0,
        airborne: false,
        steerAngle: 0,
        smoothedSteer: 0,
        driftDir: 0,
        lastDriftDir: 0,
        driftExitTimer: 0,
        driftHopBuffer: 0,
        lastDriftButton: false,
        driftCharge: 0,
        driftTier: 0,
        driftSlipVisual: 0,
        driftSlip: 0,
        driftSlipVel: 0,
        driftYawRate: 0,
        driftTime: 0,
        driftFlickTimer: 0,
        driftBonusTimer: 0,
        surgeTarget: 0,
        surgeTimer: 0,
        driftPulseTimer: 0,
        driftPulseDuration: 0.28,
        driftPulseColor: 0x38bdf8,
        driftBoostColor: 0xfacc15,
        driftSquash: 0,
        boostRecoil: 0,
        celebrationTimer: 0,
        lastRank: slotIdx + 1,
        lastSkidEmit: 0,
        nitro: MAX_NITRO,
        nitroActive: false,
        boostTimer: 0,
        boostBonus: 0,
        oilSpinTimer: 0,
        spinVisualAngle: 0,
        bumpRoll: 0,
        waterSfxCooldown: 0,
        surface: 'asphalt',
        wheelSpin: 0,
        suspOffset: 0,
        suspVel: 0,
        pitchVisual: 0,
        rollVisual: 0,
        trackS: spawnS,
        lastS: spawnS,
        lap: 1,
        checkpointMask: 0,
        totalProgress: -gs.back / this.track.totalLength,
        currentLapStart: 0,
        bestLap: null,
        finished: false,
        finishTime: null,
        topSpeed: stats.topSpeed,
        acceleration: stats.acceleration,
        handling: stats.handling,
        driftGrip: stats.driftGrip,
        weight: stats.weight,
        aiSkill,
        aiArchetype,
        aiLane,
        aiLaneTimer: 1.8 + Math.random() * 2.4,
        aiAggroTimer: 0,
        aiAggroCooldown: 2.0 + Math.random() * 4.5,
        aiItemCooldown: 2.0,
        hitCooldown: 0,
        wrongWay: false,
        heldItem: 'none',
        rouletteTimer: 0,
        rouletteStep: 0,
        roulettePreview: 'none',
        shieldTimer: 0,
        shieldMesh: null,
        airTrickDone: false,
        airTrickSpin: 0,
        airTrickPendingBoost: false,
        slipstreamCharge: 0,
        slipstreamCooldown: 0,
        stallTimer: 0,
        lapSplits: [],
        respawnTimer: 0,
        invulnTimer: 0,
        respawnTargetS: spawnS,
        stuckTimer: 0,
      };
    };

    const myRoomPlayer = this.onlineRoom?.players.find((p) => p.id === this.onlineSelfId);
    const mySlotIdx = myRoomPlayer ? Math.min(gridSlots.length - 1, myRoomPlayer.slot) : 0;
    const occupiedSlots = new Set<number>([mySlotIdx]);

    const playerState = createState(
      this.onlineSelfId ?? pilotSlot.id,
      myRoomPlayer?.name ?? pilotSlot.name,
      pilotSlot.number,
      pilotSlot.primaryColor,
      true,
      playerRig,
      mySlotIdx,
      pilotSlot.stats
    );
    this.racers.push(playerState);
    this.playerIndex = 0;
    this.camYawSmoothed = playerState.heading;
    this.camBankSmoothed = 0;

    // Spawn remote human players from the online room first
    for (const { rp, charInfo, rig } of remoteLoadedList) {
      const slotIdx = Math.min(gridSlots.length - 1, rp.slot);
      occupiedSlots.add(slotIdx);
      const remoteState = createState(
        rp.id,
        rp.name,
        charInfo.number,
        rp.color || charInfo.primaryColor,
        false,
        rig,
        slotIdx,
        charInfo.stats
      );
      remoteState.isRemote = true;
      remoteState.remoteTarget = null;
      this.racers.push(remoteState);
    }

    // Spawn server-assigned online bots (host simulates AI and relays to non-host clients!)
    for (const { bot, charInfo, rig } of onlineBotLoadedList) {
      const slotIdx = Math.min(gridSlots.length - 1, bot.slot);
      occupiedSlots.add(slotIdx);
      const skillScale = 0.94 + 0.06 * charInfo.aiSkill;
      const botState = createState(
        bot.id,
        bot.name,
        charInfo.number,
        bot.color || charInfo.primaryColor,
        false,
        rig,
        slotIdx,
        {
          topSpeed: charInfo.stats.topSpeed * skillScale,
          acceleration: charInfo.stats.acceleration * skillScale,
          handling: charInfo.stats.handling,
          driftGrip: charInfo.stats.driftGrip,
          weight: charInfo.stats.weight,
        },
        charInfo.aiSkill,
        charInfo.preferredLane,
        charInfo.aiArchetype ?? 'tactician'
      );
      botState.isOnlineBot = true;
      botState.isRemote = !amOnlineHost;
      botState.remoteTarget = null;
      this.racers.push(botState);
    }

    // Offline solo mode: fill remaining empty grid slots with the other playable characters
    let rivalCursor = 0;
    for (let slotIdx = 0; slotIdx < gridSlots.length && rivalCursor < rivalLoadedList.length; slotIdx++) {
      if (occupiedSlots.has(slotIdx)) continue;
      const { rivalSlot, rig } = rivalLoadedList[rivalCursor++];
      const skillScale = 0.94 + 0.06 * rivalSlot.aiSkill;
      this.racers.push(
        createState(
          rivalSlot.id,
          rivalSlot.name,
          rivalSlot.number,
          rivalSlot.primaryColor,
          false,
          rig,
          slotIdx,
          {
            topSpeed: rivalSlot.stats.topSpeed * skillScale,
            acceleration: rivalSlot.stats.acceleration * skillScale,
            handling: rivalSlot.stats.handling,
            driftGrip: rivalSlot.stats.driftGrip,
            weight: rivalSlot.stats.weight,
          },
          rivalSlot.aiSkill,
          rivalSlot.preferredLane,
          rivalSlot.aiArchetype ?? 'tactician'
        )
      );
    }

    // During character selection, hide rival karts so the close-up 360° showcase orbit is unobstructed
    if (this.phase === 'select') {
      this.racers.forEach((r) => {
        r.rig.root.visible = r.isPlayer;
      });
    }

    if (this.phase === 'select') {
      if (!this.showcaseInitialized) {
        this.showcaseInitialized = true;
        this.orbitAngle = playerState.heading + 0.54;
        const radius = 8.2;
        this.camPos.set(
          playerState.position.x + Math.sin(this.orbitAngle) * radius,
          playerState.position.y + 3.45,
          playerState.position.z + Math.cos(this.orbitAngle) * radius
        );
        this.camLook.set(playerState.position.x, playerState.position.y + 0.55, playerState.position.z);
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);
        this.camera.fov = 50;
        this.lastAppliedFov = 50;
        this.camera.updateProjectionMatrix();
      }
      this.emitHud(true);
    } else {
      const fwdX = Math.sin(playerState.heading);
      const fwdZ = Math.cos(playerState.heading);
      this.camPos.set(playerState.position.x - fwdX * 9.6, playerState.position.y + 4.4, playerState.position.z - fwdZ * 9.6);
      this.camLook.set(playerState.position.x + fwdX * 10, playerState.position.y + 1.8, playerState.position.z + fwdZ * 10);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = 61;
      this.lastAppliedFov = 61;
      this.camera.updateProjectionMatrix();
    }
  }

  private getPlayerInput(): KartInput {
    // Poll standard Web Gamepad API (PS5 / PS6 / PS4 / Xbox Series / Xbox One / 360 / XInput)
    let gpAccel = false;
    let gpBrake = false;
    let gpThrottleVal = 0;
    let gpBrakeVal = 0;
    let gpLeft = false;
    let gpRight = false;
    let gpDrift = false;
    let gpNitro = false;
    let gpLookBack = false;
    let analog = 0;

    const gp = this.getActiveGamepad();

    if (gp) {
      const label = this.detectGamepadLabel(gp);
      if (this.gamepadName !== label) {
        this.gamepadName = label;
        this.emitHud(true);
      }
      // Left stick analog steering: clean anti-drift deadzone + Mario Kart precision cubic blend
      // (calm micro-corrections around center, full authority cleanly at outer rim!)
      const lx = gp.axes[0] ?? 0;
      const absLx = Math.abs(lx);
      const stickDeadzone = 0.13;
      if (absLx > stickDeadzone) {
        const norm = Math.min(1, (absLx - stickDeadzone) / (1 - stickDeadzone));
        const curved = 0.42 * norm + 0.58 * (norm * norm * norm);
        analog = -Math.sign(lx) * curved; // left = positive, right = negative
      }
      // D-pad left/right fallback (+ raw hat axis fallback for non-standard Linux/Bluetooth mappings)
      const dpadAxisX = gp.mapping !== 'standard' && gp.axes.length >= 8 ? (gp.axes[6] ?? 0) : 0;
      gpLeft = Boolean(gp.buttons[14]?.pressed || dpadAxisX < -0.5);
      gpRight = Boolean(gp.buttons[15]?.pressed || dpadAxisX > 0.5);

      // R2 / RT progressive analog trigger OR Cross (×) / A -> Smooth or Full Accelerate
      const r2Raw = gp.buttons[7]?.value ?? 0;
      const r2Norm = r2Raw > 0.06 ? Math.min(1, (r2Raw - 0.06) / 0.88) : 0;
      const faceAccel = Boolean(gp.buttons[0]?.pressed);
      gpThrottleVal = faceAccel ? 1 : r2Norm > 0 ? Math.max(0.32, r2Norm) : gp.buttons[7]?.pressed ? 1 : 0;
      gpAccel = gpThrottleVal > 0.01;

      // L2 / LT progressive analog trigger OR Square (□) / X -> Smooth or Full Brake / Reverse
      const l2Raw = gp.buttons[6]?.value ?? 0;
      const l2Norm = l2Raw > 0.06 ? Math.min(1, (l2Raw - 0.06) / 0.88) : 0;
      const faceBrake = Boolean(gp.buttons[2]?.pressed);
      gpBrakeVal = faceBrake ? 1 : l2Norm > 0 ? Math.max(0.32, l2Norm) : gp.buttons[6]?.pressed ? 1 : 0;
      gpBrake = gpBrakeVal > 0.01;

      // R1 / L1 or RB / LB -> Drift (classic kart feel!)
      gpDrift = Boolean(gp.buttons[5]?.pressed || gp.buttons[4]?.pressed);
      // Circle (○) / B -> Nitro; Triangle (△) / Y -> Dedicated Use Item (never collides with L1 Drift!)
      gpNitro = Boolean(gp.buttons[1]?.pressed);
      const gpUseItemBtn = Boolean(gp.buttons[3]?.pressed);
      if (gpUseItemBtn && !this.lastGamepadItem && this.phase === 'racing' && !this.paused) {
        this.triggerUseItem();
      }
      this.lastGamepadItem = gpUseItemBtn;
      // R3 or Share/View -> Look behind
      gpLookBack = Boolean(gp.buttons[11]?.pressed || gp.buttons[8]?.pressed);

      // Options (PS) / Menu (Xbox) button toggles pause during race or starts from menu/finish
      const opts = Boolean(gp.buttons[9]?.pressed);
      if (opts && !this.lastGamepadOptions) {
        if (this.phase === 'racing' || this.phase === 'countdown') {
          this.togglePause();
        } else if (this.phase === 'select' || this.phase === 'finished') {
          this.startRace();
        }
      }
      this.lastGamepadOptions = opts;
    } else if (this.gamepadName) {
      this.gamepadName = null;
      this.emitHud(true);
    }

    const kbAccel = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const kbBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const kbLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const kbRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');

    const touchActive = Math.abs(this.touchSteer) > 0.05;
    const gpStickActive = Math.abs(analog) > 0.005;
    const combinedAnalog = touchActive ? this.touchSteer : gpStickActive ? analog : 0;
    this.analogSteer = combinedAnalog;

    if (touchActive) {
      this.activeSteerSource = 'touch';
    } else if (gpStickActive || gpLeft || gpRight) {
      this.activeSteerSource = 'gamepad';
    } else if (kbLeft || kbRight) {
      this.activeSteerSource = 'keyboard';
    }

    this.analogThrottle = kbAccel || this.touchInput.accelerate ? 1 : gpThrottleVal;
    this.analogBrake = kbBrake || this.touchInput.brake ? 1 : gpBrakeVal;
    this.gamepadLookBack = gpLookBack;

    return {
      accelerate: kbAccel || this.touchInput.accelerate || gpAccel,
      brake: kbBrake || this.touchInput.brake || gpBrake,
      left: kbLeft || this.touchInput.left || gpLeft || combinedAnalog > 0.02,
      right: kbRight || this.touchInput.right || gpRight || combinedAnalog < -0.02,
      drift:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.touchInput.drift ||
        gpDrift,
      nitro:
        this.keys.has('KeyN') ||
        this.keys.has('Enter') ||
        this.touchInput.nitro ||
        gpNitro,
    };
  }

  private getAiInput(r: RacerState, dt: number): KartInput {
    const totalLen = this.track.totalLength;
    const forwardDist = (fromS: number, toS: number) => {
      let d = toS - fromS;
      if (d < -totalLen * 0.5) d += totalLen;
      if (d > totalLen * 0.5) d -= totalLen;
      return d;
    };

    r.aiLaneTimer -= dt;
    if (r.aiLaneTimer <= 0) {
      r.aiLaneTimer = 3.2 + Math.random() * 3.0;
      // Subtle personal offset used only on straight cruising (zero zigzag!)
      r.aiLane = (Math.random() - 0.5) * 2.6;
    }

    // Current track projection so bots know immediately if they are drifting too close to a fence!
    const currProj = this.track.projectToTrack(r.position, r.trackS);
    const currSample = currProj.sample;
    const inTightSection = currSample.isSpiral || currSample.isTunnel || currSample.isBridge;

    // Short dynamic lookahead eliminates chord-cutting into the inner wall on tight curves & spiral!
    const lookDist = inTightSection
      ? Math.min(11.5, 8.0 + Math.abs(r.speed) * 0.12)
      : Math.min(16.0, 10.5 + Math.abs(r.speed) * 0.16);
    const nearSample = this.track.getSampleAtS(r.trackS + 7);
    const targetSample = this.track.getSampleAtS(r.trackS + lookDist);
    const midSample = this.track.getSampleAtS(r.trackS + 19);
    const farSample = this.track.getSampleAtS(r.trackS + 34);

    // Curvature sign projected onto near/mid right vectors (out-in-out apex detection!)
    const curveDot = midSample.tangent.x * nearSample.right.x + midSample.tangent.z * nearSample.right.z;
    const farCurve = farSample.tangent.x * midSample.right.x + farSample.tangent.z * midSample.right.z;

    // Safe clearance inside the concrete barrier inner face (roadHalfWidth - 0.92 elevated)
    const wallMargin = inTightSection || targetSample.isRamp ? 3.1 : 2.7;
    const safeHalf = Math.max(2.4, Math.min(targetSample.roadHalfWidth, currSample.roadHalfWidth) - wallMargin);

    // 1. Optimal fast racing line (out-in-out apex hugging!)
    let desiredLane = THREE.MathUtils.clamp(r.aiLane * 0.6, -safeHalf * 0.55, safeHalf * 0.55);
    if (currSample.isSpiral) {
      // Hugging inner radius carefully without touching inner barrier gives shortest climb!
      const spiralInner = Math.sign(curveDot || 1) * Math.min(1.6, safeHalf * 0.42);
      desiredLane = THREE.MathUtils.clamp(spiralInner, -2.0, 2.0);
    } else if (!inTightSection) {
      if (Math.abs(curveDot) > 0.1) {
        // Active corner: dive smoothly toward the inside apex!
        const apexPush = Math.min(1, (Math.abs(curveDot) - 0.1) / 0.3);
        desiredLane = THREE.MathUtils.lerp(desiredLane, Math.sign(curveDot) * safeHalf * 0.72, apexPush * 0.85);
      } else if (Math.abs(farCurve) > 0.24) {
        // Corner approaching ahead: swing slightly wide on entry to keep maximum speed through apex!
        const entryPush = Math.min(1, (Math.abs(farCurve) - 0.24) / 0.32);
        desiredLane = THREE.MathUtils.lerp(desiredLane, -Math.sign(farCurve) * safeHalf * 0.56, entryPush * 0.65);
      }
    }

    // 2. Boost pad & launch pad hunting scaled by chosen bot difficulty
    const botDiff = this.difficulty;
    let bestBoostDist = botDiff === 'easy' ? 24 : botDiff === 'medium' ? 36 : 48;
    const maxPadLatDelta = botDiff === 'easy' ? 3.2 : botDiff === 'medium' ? 6.5 : 14.0;
    let approachingLaunch = false;
    let chasingBoostPad = false;
    for (let i = 0; i < this.track.boostPads.length; i++) {
      const bp = this.track.boostPads[i];
      const ds = forwardDist(r.trackS, bp.s);
      const latDelta = Math.abs(bp.lateral - desiredLane);
      if (ds > 1.5 && ds < bestBoostDist && (bp.isLaunchPad || latDelta < maxPadLatDelta)) {
        bestBoostDist = ds;
        desiredLane = THREE.MathUtils.clamp(bp.lateral, -safeHalf, safeHalf);
        chasingBoostPad = true;
        if (bp.isLaunchPad) approachingLaunch = true;
      }
    }

    // 3. Actively grab nitro canisters when tank isn't full (prioritize launch pads!)
    if (!approachingLaunch && !currSample.isSpiral && r.nitro < MAX_NITRO * 0.9) {
      const maxLatReach = r.nitro < MAX_NITRO * 0.65 ? 6.8 : 3.8;
      let bestPickDist = chasingBoostPad ? Math.min(20, bestBoostDist - 4) : 38;
      for (let i = 0; i < this.track.nitroPickups.length; i++) {
        const pk = this.track.nitroPickups[i];
        if (pk.respawnTimer > 0) continue;
        const ds = forwardDist(r.trackS, pk.s);
        if (ds > 1.5 && ds < bestPickDist && Math.abs(pk.lateral - desiredLane) < maxLatReach) {
          bestPickDist = ds;
          desiredLane = THREE.MathUtils.clamp(pk.lateral, -safeHalf, safeHalf);
        }
      }
    }

    // 3b. Tactician & item-seeking bots actively steer toward glowing Cat Item Boxes when empty!
    if (
      !approachingLaunch &&
      !currSample.isSpiral &&
      r.heldItem === 'none' &&
      r.rouletteTimer <= 0 &&
      this.itemBoxSystem
    ) {
      const boxReach = r.aiArchetype === 'tactician' ? 9.5 : 5.4;
      let bestBoxDist = r.aiArchetype === 'tactician' ? 46 : 32;
      for (let i = 0; i < this.itemBoxSystem.boxes.length; i++) {
        const bx = this.itemBoxSystem.boxes[i];
        if (bx.respawnTimer > 0) continue;
        const ds = forwardDist(r.trackS, bx.s);
        if (ds > 2 && ds < bestBoxDist && Math.abs(bx.lateral - desiredLane) < boxReach) {
          bestBoxDist = ds;
          desiredLane = THREE.MathUtils.clamp(bx.lateral, -safeHalf, safeHalf);
        }
      }
    }

    // 3c. Drafter archetype (Nene) hugs the slipstream cone behind a kart ahead on straights!
    if (r.aiArchetype === 'drafter' && !inTightSection && Math.abs(curveDot) < 0.16 && r.slipstreamCooldown <= 0) {
      for (let i = 0; i < this.racers.length; i++) {
        const lead = this.racers[i];
        if (lead === r || lead.finished) continue;
        const dsLead = forwardDist(r.trackS, lead.trackS);
        if (dsLead > 5 && dsLead < 24) {
          const lProj = this.track.projectToTrack(lead.position, lead.trackS);
          if (Math.abs(lProj.lateral - desiredLane) < 4.5) {
            desiredLane = THREE.MathUtils.clamp(lProj.lateral, -safeHalf, safeHalf);
            break;
          }
        }
      }
    }

    // 4. Dodge hazards & milk spills cleanly without losing pace or pushing into the barrier
    for (let i = 0; i < this.track.hazards.length; i++) {
      const hz = this.track.hazards[i];
      if (!hz.enabled) continue;
      const ds = forwardDist(r.trackS, hz.s);
      if (ds > 0 && ds < 28) {
        const halfClear = hz.width * 0.5 + 1.45;
        if (Math.abs(desiredLane - hz.lateral) < halfClear) {
          const leftTarget = hz.lateral - halfClear - 0.5;
          const rightTarget = hz.lateral + halfClear + 0.5;
          const leftOk = leftTarget >= -safeHalf;
          const rightOk = rightTarget <= safeHalf;
          if (leftOk && rightOk) {
            desiredLane = Math.abs(leftTarget) <= Math.abs(rightTarget) ? leftTarget : rightTarget;
          } else if (leftOk) {
            desiredLane = leftTarget;
          } else if (rightOk) {
            desiredLane = rightTarget;
          } else {
            desiredLane = 0;
          }
        }
      }
    }

    for (let i = 0; i < this.milkSpills.length; i++) {
      const ms = this.milkSpills[i];
      const ds = forwardDist(r.trackS, ms.s);
      if (ds > 1 && ds < 26) {
        const clear = 2.9;
        if (Math.abs(desiredLane - ms.lateral) < clear) {
          const leftOpt = ms.lateral - clear - 0.5;
          const rightOpt = ms.lateral + clear + 0.5;
          if (leftOpt >= -safeHalf && rightOpt <= safeHalf) {
            desiredLane = Math.abs(leftOpt) <= Math.abs(rightOpt) ? leftOpt : rightOpt;
          } else if (leftOpt >= -safeHalf) {
            desiredLane = leftOpt;
          } else if (rightOpt <= safeHalf) {
            desiredLane = rightOpt;
          }
        }
      }
    }

    // 4b. Dodge any active giant falling yarn balls ahead on the road!
    for (let yi = 0; yi < this.giantYarns.length; yi++) {
      const y = this.giantYarns[yi];
      if (y.state === 'idle') continue;
      const dsYarn = forwardDist(r.trackS, y.targetS);
      if (dsYarn > -2 && dsYarn < 38) {
        const yarnLat = y.targetLat + y.lateralOffset;
        const clearDist = YARN_RADIUS + 2.4;
        if (Math.abs(desiredLane - yarnLat) < clearDist) {
          const leftOpt = yarnLat - clearDist - 0.8;
          const rightOpt = yarnLat + clearDist + 0.8;
          if (leftOpt >= -safeHalf && rightOpt <= safeHalf) {
            desiredLane = Math.abs(leftOpt) <= Math.abs(rightOpt) ? leftOpt : rightOpt;
          } else if (leftOpt >= -safeHalf) {
            desiredLane = leftOpt;
          } else if (rightOpt <= safeHalf) {
            desiredLane = rightOpt;
          }
        }
      }
    }

    // 4c. Patas, pedras e chamas do deserto
    if (this.track.events) {
      desiredLane = this.track.events.avoid(r.trackS, desiredLane, safeHalf, r.speed, this.raceTime);
    }

    // 5. Smart bot-to-bot overtaking & separation (never blocks faster line or hits wall!)
    for (let i = 0; i < this.racers.length; i++) {
      const other = this.racers[i];
      if (other === r || other.isPlayer) continue;
      const dsOther = forwardDist(r.trackS, other.trackS);
      if (dsOther > -2.5 && dsOther < 13) {
        const oRelX = other.position.x - targetSample.point.x;
        const oRelZ = other.position.z - targetSample.point.z;
        const otherLat = oRelX * targetSample.right.x + oRelZ * targetSample.right.z;
        const latGap = desiredLane - otherLat;
        const minClear = 2.8;
        if (Math.abs(latGap) < minClear) {
          const passSign = otherLat >= 0 ? -1 : 1;
          desiredLane = THREE.MathUtils.clamp(otherLat + passSign * (minClear + 0.35), -safeHalf * 0.92, safeHalf * 0.92);
        }
      }
    }

    // 6. Hard wall-avoidance safety override based on kart's CURRENT position!
    const hardLimit = currSample.roadHalfWidth - wallMargin;
    if (Math.abs(currProj.lateral) > hardLimit) {
      desiredLane = -Math.sign(currProj.lateral) * Math.min(1.6, safeHalf * 0.35);
    }

    desiredLane = THREE.MathUtils.clamp(desiredLane, -safeHalf, safeHalf);
    _vec3A.copy(targetSample.point).addScaledVector(targetSample.right, desiredLane);

    // 7. Focused competitive racing (stay on the fast line instead of wandering off to ram!)
    const player = this.racers[this.playerIndex];
    const rammingNow = false;
    r.aiAggroTimer = 0;

    const dx = _vec3A.x - r.position.x;
    const dz = _vec3A.z - r.position.z;
    const desiredHeading = Math.atan2(dx, dz);
    let diff = desiredHeading - r.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    // Corner power-slides & tactical nitro calibrated by bot difficulty + AI personality archetype!
    const archetypeDriftMult = r.aiArchetype === 'drifter' ? 0.8 : r.aiArchetype === 'charger' ? 1.08 : 1.0;
    const driftCurveThreshold = (botDiff === 'easy' ? 0.34 : botDiff === 'medium' ? 0.24 : 0.19) * archetypeDriftMult;
    const shouldDrift =
      !inTightSection &&
      !targetSample.isJumpGap &&
      !targetSample.isRamp &&
      !approachingLaunch &&
      Math.abs(currProj.lateral) < hardLimit - 0.55 &&
      r.speed > (botDiff === 'easy' ? 19.5 : 15.5) &&
      Math.abs(curveDot) > driftCurveThreshold &&
      Math.abs(diff) > 0.15;

    // Stylish bots occasionally perform Air Tricks on the big spiral jump!
    if (r.airborne && !r.airTrickDone && (r.aiArchetype === 'drifter' || r.aiArchetype === 'charger' || botDiff === 'hard')) {
      this.tryPerformAirTrick(r);
    }

    const onStraight = Math.abs(curveDot) < 0.19 && Math.abs(diff) < 0.2;
    const behindPlayer = Boolean(player && r.totalProgress < player.totalProgress - 0.008);
    const finalLapPush = r.lap >= TOTAL_LAPS;
    const canKeepNitro =
      !r.airborne &&
      r.nitro > 1.5 &&
      Math.abs(diff) < 0.28 &&
      (onStraight || approachingLaunch || (botDiff !== 'easy' && behindPlayer && Math.abs(curveDot) < 0.28));
    const nitroThreshold =
      (botDiff === 'easy'
        ? MAX_NITRO * 0.85
        : botDiff === 'medium'
          ? MAX_NITRO * 0.58
          : MAX_NITRO * 0.24) * (r.aiArchetype === 'charger' ? 0.72 : 1.0);
    const startNitro =
      (approachingLaunch && r.nitro > (botDiff === 'easy' ? 14 : 6)) ||
      (onStraight &&
        r.boostTimer <= 0.2 &&
        (r.nitro >= nitroThreshold ||
          (botDiff === 'hard' && behindPlayer && r.nitro >= MAX_NITRO * 0.14) ||
          (botDiff !== 'easy' && finalLapPush && r.nitro > 10)));
    const wantNitro = r.nitroActive ? canKeepNitro : canKeepNitro && startNitro;

    return {
      accelerate: true,
      brake: Math.abs(diff) > 1.38 && r.speed > 22 && !rammingNow,
      left: diff > 0.032,
      right: diff < -0.032,
      drift: shouldDrift,
      nitro: wantNitro,
    };
  }

  private showBanner(text: string, duration = 1.2, kind: AlertKind = 'turbo', combo = 0): void {
    this.boostBanner = text;
    this.boostBannerTimer = duration;
    this.activeAlert = {
      id: ++this.alertSeq,
      kind,
      text,
      combo,
    };
  }

  private triggerDopamineBoost(
    r: RacerState,
    kind: AlertKind,
    text: string,
    isBig: boolean,
    duration: number,
    sparkColor: number
  ): void {
    if (!r.isPlayer) return;
    this.comboCount = this.comboTimer > 0 ? Math.min(12, this.comboCount + 1) : 1;
    this.comboTimer = 4.4;
    this.sound.playBoost(isBig, this.comboCount);
    this.showBanner(text, duration, kind, this.comboCount);

    // Escalating spark shower proportional to combo level!
    const count = Math.min(20, 6 + this.comboCount * 2 + (isBig ? 4 : 0));
    const altColor = this.comboCount >= 4 ? 0xc084fc : 0xfacc15;
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 4.5 + Math.random() * (6.5 + this.comboCount * 0.6);
      this.spawnParticle(
        r.position.x + Math.cos(ang) * 0.65,
        r.position.y + 0.55,
        r.position.z + Math.sin(ang) * 0.65,
        Math.cos(ang) * spd,
        2.5 + Math.random() * 4.5,
        Math.sin(ang) * spd,
        k % 2 === 0 ? sparkColor : altColor,
        0.34 + Math.random() * 0.2,
        0.95 + Math.min(0.45, this.comboCount * 0.06),
        0.11,
        -12
      );
    }
  }

  private stepRacerPhysics(r: RacerState, input: KartInput, dt: number): void {
    // Disappear-and-reappear respawn animation: keep kart hidden & frozen while camera slides ahead
    if (r.respawnTimer > 0) {
      r.respawnTimer -= dt;
      r.rig.root.visible = false;
      r.vx = 0;
      r.vz = 0;
      r.vy = 0;
      r.speed = 0;
      r.airborne = false;
      r.nitroActive = false;
      if (r.respawnTimer <= 0) {
        const safeSample = this.track.getSampleAtS(r.respawnTargetS);
        r.position.copy(safeSample.point);
        r.position.y += 0.1;
        r.heading = Math.atan2(safeSample.tangent.x, safeSample.tangent.z);
        const resumeSpeed = 18;
        r.vx = Math.sin(r.heading) * resumeSpeed;
        r.vz = Math.cos(r.heading) * resumeSpeed;
        r.speed = resumeSpeed;
        r.vy = 0;
        r.airborne = false;
        this.resetDriftState(r);
        r.pitchVisual = 0;
        r.rollVisual = 0;
        r.suspOffset = 0;
        r.suspVel = 0;
        r.oilSpinTimer = 0;
        r.wrongWay = false;
        r.trackS = safeSample.s;
        r.lastS = safeSample.s;
        r.invulnTimer = 1.2;
        r.rig.root.position.copy(r.position);
        r.rig.root.rotation.set(0, r.heading, 0);
        r.rig.bodyPivot.position.y = 0;
        r.rig.bodyPivot.rotation.set(0, 0, 0);
        r.rig.root.visible = true;
        if (r.isPlayer) {
          this.camYawSmoothed = r.heading;
          this.camBankSmoothed = 0;
          this.comboCount = 0;
          this.comboTimer = 0;
          this.showBanner('DE VOLTA À PISTA!', 0.9, 'respawn', 0);
        }
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2;
          this.spawnParticle(
            r.position.x + Math.cos(ang) * 1.1,
            r.position.y + 0.45,
            r.position.z + Math.sin(ang) * 1.1,
            Math.cos(ang) * 4.2,
            2.4 + Math.random() * 2.8,
            Math.sin(ang) * 4.2,
            k % 2 === 0 ? 0x38bdf8 : 0xffffff,
            0.42,
            0.95,
            0.18,
            -7
          );
        }
      }
      return;
    }

    // Brief post-respawn blink & collision invulnerability
    if (r.invulnTimer > 0) {
      r.invulnTimer -= dt;
      if (r.invulnTimer <= 0) {
        r.invulnTimer = 0;
        r.rig.root.visible = true;
      } else {
        r.rig.root.visible = Math.floor(r.invulnTimer * 14) % 2 === 0;
      }
    } else if (!r.rig.root.visible) {
      r.rig.root.visible = true;
    }

    const canDrive = this.phase === 'racing' || (this.phase === 'finished' && !r.isPlayer);
    let forwardInput = canDrive
      ? r.isPlayer
        ? this.analogThrottle - this.analogBrake
        : (input.accelerate ? 1 : 0) - (input.brake ? 1 : 0)
      : 0;
    const rawDigitalSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    // Ultra-responsive super-arcade steering smoothing:
    // - Gamepad / Touch analog: instant zero-lag response with subtle noise filtering
    // - PC Keyboard / D-Pad: immediate light bite, instant S-curve counter-steer snap,
    //   and razor-sharp return-to-center so karts never feel heavy or sluggish!
    let steerInput = 0;
    if (canDrive) {
      if (r.isPlayer) {
        const hasAnalog = Math.abs(this.analogSteer) > 0.005;
        if (hasAnalog) {
          r.smoothedSteer = THREE.MathUtils.damp(r.smoothedSteer, this.analogSteer, HANDLING.analogResponse, dt);
        } else if (rawDigitalSteer !== 0) {
          const kbSens =
            this.activeSteerSource === 'gamepad' ? this.gamepadSensitivity : this.keyboardSensitivity;
          const isReversingDir =
            r.smoothedSteer !== 0 && Math.sign(r.smoothedSteer) !== rawDigitalSteer;
          if (isReversingDir) {
            // Instant snap across zero on S-curves / chicanes so counter-steering has zero delay
            r.smoothedSteer = rawDigitalSteer * HANDLING.steerReverseBite;
          } else if (Math.abs(r.smoothedSteer) < HANDLING.steerBite) {
            // Immediate first-frame bite so steering taps respond with zero perceptible lag
            r.smoothedSteer = rawDigitalSteer * HANDLING.steerBite;
          }
          const rampRate =
            (isReversingDir ? HANDLING.steerReverseRamp : HANDLING.steerRamp) * (0.78 + 0.22 * kbSens);
          r.smoothedSteer = THREE.MathUtils.damp(r.smoothedSteer, rawDigitalSteer, rampRate, dt);
          if (Math.abs(rawDigitalSteer - r.smoothedSteer) < 0.015) {
            r.smoothedSteer = rawDigitalSteer;
          }
        } else {
          // Instant return-to-center when releasing steering
          r.smoothedSteer = THREE.MathUtils.damp(r.smoothedSteer, 0, HANDLING.steerReturn, dt);
          if (Math.abs(r.smoothedSteer) < 0.015) r.smoothedSteer = 0;
        }
        steerInput = r.smoothedSteer;
      } else {
        steerInput = rawDigitalSteer;
      }
    } else {
      r.smoothedSteer = THREE.MathUtils.damp(r.smoothedSteer, 0, 24, dt);
    }

    if (r.hitCooldown > 0) r.hitCooldown -= dt;
    if (r.boostTimer > 0) r.boostTimer -= dt;
    if (r.oilSpinTimer > 0) r.oilSpinTimer = Math.max(0, r.oilSpinTimer - dt);
    if (r.waterSfxCooldown > 0) r.waterSfxCooldown = Math.max(0, r.waterSfxCooldown - dt);
    if (r.stallTimer > 0) r.stallTimer = Math.max(0, r.stallTimer - dt);
    if (r.slipstreamCooldown > 0) r.slipstreamCooldown = Math.max(0, r.slipstreamCooldown - dt);
    if (r.airTrickSpin > 0) r.airTrickSpin = Math.max(0, r.airTrickSpin - dt * 11.5);
    if (r.celebrationTimer > 0) r.celebrationTimer = Math.max(0, r.celebrationTimer - dt);
    r.driftSquash = THREE.MathUtils.damp(r.driftSquash, 0, 12, dt);
    r.boostRecoil = THREE.MathUtils.damp(r.boostRecoil, 0, 9.5, dt);
    r.bumpRoll = THREE.MathUtils.damp(r.bumpRoll, 0, 10.5, dt);
    if (Math.abs(r.spinVisualAngle) > 0.004) {
      const unwindRate = r.oilSpinTimer > 0 ? 5.8 : 11.0;
      r.spinVisualAngle = THREE.MathUtils.damp(r.spinVisualAngle, 0, unwindRate, dt);
    } else {
      r.spinVisualAngle = 0;
    }

    // Rocket start brief stall or active spin-out dampens forward throttle so hits visibly cost momentum
    if (r.stallTimer > 0 && forwardInput > 0) {
      forwardInput *= 0.22;
    } else if (r.oilSpinTimer > 0 && forwardInput > 0) {
      forwardInput *= 0.28;
    }

    // Soft elastic AI pacing (±5.5% max) so races stay thrilling & wheel-to-wheel without unfair cheating
    if (!r.isPlayer && !r.isRemote && this.phase === 'racing') {
      const playerRef = this.racers[this.playerIndex];
      if (playerRef && !playerRef.finished) {
        const progressDelta = playerRef.totalProgress - r.totalProgress;
        if (progressDelta > 0.045) {
          // Bot slightly behind -> mild catch-up push
          const push = Math.min(0.055, (progressDelta - 0.045) * 0.22);
          r.vx *= 1 + push * dt * 2.2;
          r.vz *= 1 + push * dt * 2.2;
        } else if (progressDelta < -0.08 && this.difficulty !== 'hard') {
          // Bot way ahead -> subtle ease so comeback feels possible
          const ease = Math.min(0.04, (-progressDelta - 0.08) * 0.16);
          r.vx *= 1 - ease * dt * 2.0;
          r.vz *= 1 - ease * dt * 2.0;
        }
      }
    }

    // Project onto track near last known trackS (keeps spiral floors separated!)
    const proj = this.track.projectToTrack(r.position, r.trackS);
    const sample = proj.sample;
    const latDist = Math.abs(proj.lateral);

    // Surface detection
    let surface: SurfaceType = sample.isBridge || sample.isRamp ? 'wood' : 'asphalt';
    if (latDist > sample.roadHalfWidth + 0.65 && !sample.isBridge && !sample.isRamp && !sample.isSpiral) {
      surface = 'grass';
    }

    if (!r.airborne) {
      for (const h of this.track.hazards) {
        if (!h.enabled) continue;
        const dx = r.position.x - h.position.x;
        const dz = r.position.z - h.position.z;
        const dy = Math.abs(r.position.y - h.position.y);
        if (dy < 3.5 && dx * dx + dz * dz < Math.pow(Math.max(h.width, h.length) * 0.56, 2)) {
          surface = h.type;
          if (h.type === 'oil' && r.oilSpinTimer <= 0 && Math.abs(r.speed) > 8.5) {
            if (!this.consumeRacerShield(r, 'ESCUDO BLOQUEOU ÓLEO!')) {
              this.applyHazardSpinout(r, 1.15, 0.54, 1.25);
              r.bumpRoll = (Math.random() < 0.5 ? -1 : 1) * 0.24;
              for (let p = 0; p < 10; p++) {
                this.spawnParticle(
                  r.position.x + (Math.random() - 0.5) * 1.4,
                  r.position.y + 0.35,
                  r.position.z + (Math.random() - 0.5) * 1.4,
                  (Math.random() - 0.5) * 6.5,
                  2.0 + Math.random() * 2.6,
                  (Math.random() - 0.5) * 6.5,
                  0x1e293b,
                  0.45,
                  0.36,
                  0.62,
                  -8.5
                );
              }
              if (r.isPlayer) {
                this.raceTelemetry.hardHits += 1;
                this.cameraShake = Math.max(this.cameraShake, 0.3);
                this.sound.playCollision(0.55);
                this.rumble(0.52, 0.35, 210);
                this.comboCount = 0;
                this.comboTimer = 0;
                this.showBanner('ESCORREGOU NO ÓLEO!', 1.05, 'oil', 0);
              }
            }
          } else if (h.type === 'water' && Math.abs(r.speed) > 6.5) {
            const splashAmt = THREE.MathUtils.clamp((Math.abs(r.speed) - 6.5) / 24, 0.35, 1.0);
            if (r.isPlayer) {
              this.waterSplashIntensity = Math.min(1, Math.max(this.waterSplashIntensity, 0.62 + splashAmt * 0.38));
              if (r.waterSfxCooldown <= 0) {
                r.waterSfxCooldown = 0.48;
                this.sound.playWaterSplash(splashAmt);
                this.rumble(0.22, 0.18, 110);
              }
            }
          }
          break;
        }
      }
    }

    if (!r.airborne && canDrive) {
      for (const bp of this.track.boostPads) {
        const dx = r.position.x - bp.position.x;
        const dz = r.position.z - bp.position.z;
        const dy = Math.abs(r.position.y - bp.position.y);
        const rMax = Math.max(bp.width, bp.length) * 0.58;
        if (dy < 3.5 && dx * dx + dz * dz < rMax * rMax) {
          surface = 'boost';
          if (r.boostTimer < 0.42) {
            r.boostTimer = bp.isLaunchPad ? 1.35 : 0.95;
            r.boostBonus = bp.strength;
            // Ground boost pads deliver crisp instant turbo with a modest nitro top-up (main nitro comes from canisters & drifts)
            r.nitro = Math.min(MAX_NITRO, r.nitro + (bp.isLaunchPad ? 6 : 4));
            r.celebrationTimer = Math.max(r.celebrationTimer, 1.15);
            r.boostRecoil = Math.max(r.boostRecoil, bp.isLaunchPad ? 0.16 : 0.12);
            if (r.isPlayer) {
              this.cameraShake = Math.max(this.cameraShake, bp.isLaunchPad ? 0.3 : 0.16);
              this.triggerDopamineBoost(
                r,
                bp.isLaunchPad ? 'launch' : 'turbo',
                bp.isLaunchPad ? 'SALTO TURBO!' : 'TURBO!',
                Boolean(bp.isLaunchPad),
                1.05,
                bp.isLaunchPad ? 0xff2d87 : 0xf472b6
              );
            }
          }
          // Launch ONLY right at the ramp lip (and never inside the spiral tower!)
          if (bp.isLaunchPad && !sample.isSpiral && this.track.canLaunchFrom(r.position) && r.vy <= 1) {
            const launchSpeed = THREE.MathUtils.clamp(Math.abs(r.speed), 34, 40);
            r.vx = Math.sin(r.heading) * launchSpeed;
            r.vz = Math.cos(r.heading) * launchSpeed;
            r.vy = 9.6; // Crisp, heavy arc: ~0.85s flight landing squarely on the upper ramp!
            r.airborne = true;
          }
        }
      }
    }
    r.surface = surface;

    // Nitro pickups (collectible spinning cyan/gold canisters!)
    if (!r.airborne && canDrive && !r.isRemote) {
      for (const pk of this.track.nitroPickups) {
        if (pk.respawnTimer > 0) continue;
        const dx = r.position.x - pk.position.x;
        const dz = r.position.z - pk.position.z;
        const dy = Math.abs(r.position.y - (pk.position.y - 1.2));
        if (dy < 3.6 && dx * dx + dz * dz < 6.8) {
          pk.respawnTimer = 8.5;
          pk.mesh.visible = false;
          r.nitro = Math.min(MAX_NITRO, r.nitro + 10);
          r.boostTimer = Math.max(r.boostTimer, 0.65);
          r.boostBonus = Math.max(r.boostBonus, 11);
          if (this.onlineRoom) {
            this.net.sendPickupTaken(pk.id);
          }
          if (r.isPlayer) {
            this.rumble(0.35, 0.45, 110);
            this.triggerDopamineBoost(r, 'nitro', '+NITRO!', false, 0.9, 0x38bdf8);
          }
          for (let k = 0; k < 10; k++) {
            this.spawnParticle(
              pk.position.x,
              pk.position.y,
              pk.position.z,
              (Math.random() - 0.5) * 10,
              2 + Math.random() * 5,
              (Math.random() - 0.5) * 10,
              k % 2 === 0 ? 0x38bdf8 : 0xfacc15,
              0.42,
              1.05,
              0.12,
              -10
            );
          }
        }
      }
    }

    // Nitro control: E toggles nitro ON/OFF and auto-disables when tank reaches 0!
    if (r.isPlayer && (!canDrive || r.nitro <= 0.5)) {
      this.nitroToggled = false;
    }
    const nitroPressed = r.isPlayer ? input.nitro || this.nitroToggled : input.nitro;
    const wantsNitro = canDrive && nitroPressed && r.nitro > 0.5 && r.speed > 4;
    if (wantsNitro) {
      if (!r.nitroActive) {
        r.celebrationTimer = Math.max(r.celebrationTimer, 0.95);
        r.boostRecoil = Math.max(r.boostRecoil, 0.11);
        if (r.isPlayer) {
          this.sound.playBoost(true);
          this.rumble(0.45, 0.25, 160);
        }
      }
      r.nitroActive = true;
      r.nitro = Math.max(0, r.nitro - 36 * dt);
      if (r.isPlayer && r.nitro <= 0.5) {
        r.nitro = 0;
        r.nitroActive = false;
        this.nitroToggled = false;
      }
    } else {
      r.nitroActive = false;
      if (canDrive && r.speed > 18 && (surface === 'asphalt' || surface === 'wood')) {
        r.nitro = Math.min(MAX_NITRO, r.nitro + 0.5 * dt);
      }
    }

    // Surface physics tuning: top-speed, rolling drag & lateral grip!
    let speedMult = 1.0;
    let dragMult = 1.0;
    let baseLatGrip: number = HANDLING.gripAsphalt;
    if (surface === 'grass') {
      speedMult = 0.66;
      dragMult = 1.9;
      baseLatGrip = 7.2;
    } else if (surface === 'mud') {
      speedMult = 0.45;
      dragMult = 3.1;
      baseLatGrip = 5.4;
    } else if (surface === 'oil') {
      speedMult = 0.44;
      dragMult = 2.15;
      baseLatGrip = 1.65; // noticeably slick & punishing!
    } else if (surface === 'water') {
      speedMult = 0.48;
      dragMult = 3.15; // heavier hydrodynamic water drag!
      baseLatGrip = 4.6;
    }

    if (this.track.events && canDrive && !r.isRemote) {
      const fx = this.track.events.affect(r.id, sample.s, proj.lateral, r.airborne, this.raceTime);
      speedMult *= 1 - fx.drag;
      baseLatGrip *= 1 - fx.drag * 1.4;
      const shift = fx.push * 0.4 * dt;
      r.position.x += sample.right.x * shift;
      r.position.z += sample.right.z * shift;
      if (fx.hit) this.applyTrackEventHit(r, fx.hit);
    }

    // Active hazard/item spin-out noticeably slows and destabilizes the kart until recovery
    if (r.oilSpinTimer > 0) {
      speedMult = Math.min(speedMult, 0.52);
      dragMult = Math.max(dragMult, 2.35);
      baseLatGrip = Math.min(baseLatGrip, 4.2);
    }

    // Mild weather physics: slightly slicker cornering grip during rain or snow
    const weatherGrip = this.weather === 'rain' ? 0.90 : this.weather === 'snow' ? 0.86 : 1.0;
    baseLatGrip *= weatherGrip;

    // Calibrated AI pace & rubber-banding: Médio slightly easier, Difícil noticeably tougher!
    let aiMult = 1.0;
    if (!r.isPlayer) {
      if (this.difficulty === 'easy') {
        aiMult = 0.78 + r.aiSkill * 0.06;
      } else if (this.difficulty === 'medium') {
        aiMult = 0.85 + r.aiSkill * 0.05;
      } else {
        aiMult = 1.04 + r.aiSkill * 0.08;
      }
      if (this.phase === 'racing') {
        const player = this.racers[this.playerIndex];
        const gap = player.totalProgress - r.totalProgress;
        if (this.difficulty === 'easy') {
          if (gap > 0.14) aiMult = Math.max(aiMult, 0.9);
          else if (gap < -0.04) aiMult = Math.min(aiMult, 0.75);
        } else if (this.difficulty === 'medium') {
          if (gap > 0.12) aiMult = Math.max(aiMult, 0.96);
          else if (gap < -0.07) aiMult = Math.min(aiMult, 0.82);
        } else {
          if (gap > 0.03) aiMult = Math.max(aiMult, 1.15);
          else if (gap < -0.18) aiMult = Math.min(aiMult, 1.0);
        }
      }
    }

    // Decompose current 2D velocity into kart local frame (forward & right)
    const fwdX = Math.sin(r.heading);
    const fwdZ = Math.cos(r.heading);
    const rightX = Math.cos(r.heading);
    const rightZ = -Math.sin(r.heading);

    let forwardVel = r.vx * fwdX + r.vz * fwdZ;
    let lateralVel = r.vx * rightX + r.vz * rightZ;

    // Slope gravity along ascending spiral & descending trestle ramp!
    if (!r.airborne && canDrive) {
      const slopeAlongNose = sample.tangent.y * (fwdX * sample.tangent.x + fwdZ * sample.tangent.z);
      forwardVel -= slopeAlongNose * 18.0 * dt;
    }

    const boostAdd = (r.boostTimer > 0 ? r.boostBonus : 0) + (r.nitroActive ? 15.5 : 0);
    const maxSpeed = r.topSpeed * speedMult * aiMult + boostAdd;

    // Forward acceleration / braking / reverse (supports progressive analog R2 / L2 triggers!)
    if (forwardInput > 0.01) {
      const accelPower =
        r.acceleration *
        Math.min(1, forwardInput) *
        (r.nitroActive ? 1.7 : 1.0) *
        (r.boostTimer > 0 ? 1.45 : 1.0);
      forwardVel += accelPower * dt;
    } else if (forwardInput < -0.01) {
      const brakeMag = Math.min(1, -forwardInput);
      if (forwardVel > 1) forwardVel -= 44 * brakeMag * dt;
      else forwardVel -= 16 * brakeMag * dt;
    } else {
      const coastDrag = 11.0 * dragMult;
      if (Math.abs(forwardVel) <= coastDrag * dt) forwardVel = 0;
      else forwardVel -= Math.sign(forwardVel) * coastDrag * dt;
    }

    if (!r.airborne && forwardVel > maxSpeed) {
      forwardVel = THREE.MathUtils.damp(forwardVel, maxSpeed, 3.6 * dragMult, dt);
    }
    if (forwardVel < -12) forwardVel = -12;
    if (r.surgeTimer > 0) {
      r.surgeTimer = forwardInput < -0.01 ? 0 : Math.max(0, r.surgeTimer - dt);
      if (r.surgeTimer > 0 && forwardVel < r.surgeTarget) {
        forwardVel = THREE.MathUtils.damp(forwardVel, r.surgeTarget, HANDLING.surgeRate, dt);
      }
    }

    // ───────────────────────────────────────────────────────────────────────
    // SUPER-ARCADE APEX-HUGGING DRIFT: snappy visual/audio hop, zero outer-wall
    // throw, effortless hairpin & spiral carving, and rewarding 3-tier turbos!
    // ───────────────────────────────────────────────────────────────────────
    if (r.driftExitTimer > 0) {
      r.driftExitTimer = Math.max(0, r.driftExitTimer - dt);
    }
    if (r.driftHopBuffer > 0) {
      r.driftHopBuffer = Math.max(0, r.driftHopBuffer - dt);
    }

    const driftJustPressed = input.drift && !r.lastDriftButton;
    r.lastDriftButton = input.drift;

    const driftMinSpeed = r.driftDir !== 0 ? HANDLING.driftMinSpeedHold : HANDLING.driftMinSpeedEnter;
    const canDrift =
      canDrive && !r.airborne && input.drift && forwardVel > driftMinSpeed && r.oilSpinTimer <= 0;

    const triggerDriftHopFx = () => {
      r.suspVel = Math.max(r.suspVel, 5.6);
      r.driftHopT = DRIFT_HOP_TIME;
      r.driftSquash = -0.16;
      if (r.isPlayer) {
        this.sound.playDriftHop();
        this.rumble(0.16, 0.22, 55);
      }
      // Crisp 6-puff radial takeoff dust/spark burst under the rear tires!
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + Math.random() * 0.25;
        const spd = 2.6 + Math.random() * 2.2;
        this.spawnParticle(
          r.position.x - fwdX * 0.85 + Math.cos(ang) * 0.65,
          r.position.y + 0.16,
          r.position.z - fwdZ * 0.85 + Math.sin(ang) * 0.65,
          Math.cos(ang) * spd - fwdX * 1.6,
          1.4 + Math.random() * 1.5,
          Math.sin(ang) * spd - fwdZ * 1.6,
          k % 2 === 0 ? 0xffffff : 0xfef08a,
          0.22 + Math.random() * 0.08,
          0.62,
          0.14,
          -9
        );
      }
    };

    // Responsive arcade hop on Drift press (with generous 0.24s buffer to pick direction!)
    // Airborne Drift tap triggers Mario Kart 8 360° Air Trick!
    if (driftJustPressed && r.airborne && !r.airTrickDone) {
      this.tryPerformAirTrick(r);
    }

    if (driftJustPressed && canDrift && r.driftDir === 0) {
      r.driftHopBuffer = 0.24;
      triggerDriftHopFx();
    }

    // Lock drift direction as strictly -1 | 1 (NEVER a raw analog float!)
    const steerTrigger = Math.abs(steerInput) > 0.1 ? steerInput : rawDigitalSteer;
    if (canDrift && r.driftDir === 0 && Math.abs(steerTrigger) > 0.1) {
      const lockDir: -1 | 1 = steerTrigger > 0 ? 1 : -1;
      r.driftDir = lockDir;
      r.driftExitTimer = 0;
      const alreadyHopped = r.driftHopBuffer > 0 || r.suspOffset > 0.04 || r.suspVel > 2.0;
      r.driftHopBuffer = 0;
      r.driftCharge = 0;
      r.driftTier = 0;
      if (!alreadyHopped) {
        triggerDriftHopFx();
      }
      // Zero harsh outer-wall throw: clean up stray opposite lateral speed so kart carves INSIDE cleanly!
      if (lateralVel * r.driftDir > 0) lateralVel *= 0.25;
      else lateralVel *= 0.45;
    } else if (!canDrift && r.driftDir !== 0) {
      const exitedDir = r.driftDir;
      // Quem parou no meio do drift não ganha turbo de graça
      if (r.driftTier > 0 && forwardVel > driftMinSpeed) {
        const tierDurations = [0, 1.05, 1.65, 2.45];
        const tierBonuses = [0, 11.5, 17.5, 24.5];
        const tierNitro = [0, 3, 6, 10];
        const tierShake = [0, 0.12, 0.2, 0.28];
        const tierSpeedKick = [0, 7, 12, 18];
        r.boostTimer = Math.max(r.boostTimer, tierDurations[r.driftTier]);
        r.boostBonus = Math.max(r.boostBonus, tierBonuses[r.driftTier]);
        r.nitro = Math.min(MAX_NITRO, r.nitro + tierNitro[r.driftTier]);
        this.startSurge(r, r.topSpeed + tierSpeedKick[r.driftTier]);
        const dColor = r.driftTier === 3 ? 0xe879f9 : r.driftTier === 2 ? 0xfb923c : 0x38bdf8;
        r.driftBoostColor = dColor;
        r.driftPulseColor = dColor;
        r.driftPulseDuration = 0.28;
        r.driftPulseTimer = 0.28;
        r.boostRecoil = 0.09 + r.driftTier * 0.042;
        r.celebrationTimer = Math.max(r.celebrationTimer, 0.9 + r.driftTier * 0.25);

        // Crisp anime-style fan of razor-sharp tapered spark needles on mini-turbo burst!
        const releaseCount = r.driftTier === 3 ? 16 : r.driftTier === 2 ? 12 : 8;
        for (let k = 0; k < releaseCount; k++) {
          const frac = releaseCount > 1 ? k / (releaseCount - 1) - 0.5 : 0;
          const spread = frac * 11.5 + (Math.random() - 0.5) * 1.4;
          const backSpd = 11 + Math.random() * 10;
          this.spawnSpark(
            r.position.x - fwdX * 1.1 + rightX * frac * 1.65,
            r.position.y + 0.34 + Math.random() * 0.18,
            r.position.z - fwdZ * 1.1 + rightZ * frac * 1.65,
            -fwdX * backSpd + rightX * spread,
            1.8 + Math.random() * 3.4,
            -fwdZ * backSpd + rightZ * spread,
            k % 2 === 0 ? 0xffffff : dColor,
            0.24 + Math.random() * 0.12,
            1.45 + r.driftTier * 0.32,
            0.95,
            -12
          );
        }

        if (r.isPlayer) {
          this.raceTelemetry.driftTurbos += 1;
          this.cameraShake = Math.max(this.cameraShake, tierShake[r.driftTier]);
          const dKind: AlertKind =
            r.driftTier === 3 ? 'drift_purple' : r.driftTier === 2 ? 'drift_orange' : 'drift_blue';
          this.triggerDopamineBoost(
            r,
            dKind,
            r.driftTier === 3
              ? 'ULTRA TURBO ROXO!'
              : r.driftTier === 2
                ? 'SUPER TURBO!'
                : 'MINI-TURBO!',
            r.driftTier >= 2,
            r.driftTier === 3 ? 1.3 : 1.0,
            dColor
          );
        }
      }
      r.lastDriftDir = exitedDir;
      r.driftExitTimer = 0.28;
      // O deslize lateral restante some pela aderência normal, sem quebrar a trajetória
      r.driftDir = 0;
      r.driftCharge = 0;
      r.driftTier = 0;
    }

    // Continuous drift alignment [-1..+1]: +1 = steering deep into corner, 0 = neutral, -1 = full counter-steer
    const driftAlign =
      r.driftDir !== 0 ? THREE.MathUtils.clamp(steerInput * r.driftDir, -1, 1) : 0;

    // Transição (pêndulo): segurar o direcional todo para o outro lado troca o lado do drift
    if (r.driftDir !== 0 && driftAlign < -0.9 && !sample.isSpiral) {
      r.driftFlickTimer += dt;
      if (r.driftFlickTimer > HANDLING.driftSwapHold) {
        r.driftDir = r.driftDir === 1 ? -1 : 1;
        r.driftFlickTimer = 0;
        r.driftTime = 0;
      }
    } else {
      r.driftFlickTimer = 0;
    }

    // Drift contínuo depois do nível 3 continua recompensando com nitro
    if (r.driftDir !== 0 && r.driftTier === 3) {
      r.driftBonusTimer += dt;
      if (r.driftBonusTimer > 1.5) {
        r.driftBonusTimer = 0;
        r.nitro = Math.min(MAX_NITRO, r.nitro + 4);
      }
    } else {
      r.driftBonusTimer = 0;
    }

    if (r.driftDir !== 0) {
      const prevTier = r.driftTier;
      // Smooth continuous charge rate so analog sticks & PC keyboard build turbo identically!
      const steerAlign =
        driftAlign >= 0
          ? THREE.MathUtils.lerp(1.05, 1.85, driftAlign)
          : THREE.MathUtils.lerp(1.05, 0.48, -driftAlign);
      r.driftCharge += dt * steerAlign * r.driftGrip;
      if (r.driftCharge > 1.78) r.driftTier = 3;
      else if (r.driftCharge > 0.95) r.driftTier = 2;
      else if (r.driftCharge > 0.34) r.driftTier = 1;

      // Crisp anime tier-up shockwave ring + sharp radial spark needle burst + chassis impact pop!
      if (r.driftTier > prevTier) {
        const tierCol = r.driftTier === 3 ? 0xe879f9 : r.driftTier === 2 ? 0xfb923c : 0x38bdf8;
        r.driftPulseColor = tierCol;
        r.driftPulseDuration = 0.24;
        r.driftPulseTimer = 0.24;
        r.driftSquash = 0.1;
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2 + Math.random() * 0.18;
          const spd = 7.5 + Math.random() * 5.5;
          this.spawnSpark(
            r.position.x - fwdX * 1.02 + Math.cos(ang) * 0.55,
            r.position.y + 0.32,
            r.position.z - fwdZ * 1.02 + Math.sin(ang) * 0.55,
            Math.cos(ang) * spd - fwdX * 4.5,
            2.2 + Math.random() * 3.0,
            Math.sin(ang) * spd - fwdZ * 4.5,
            k % 2 === 0 ? 0xffffff : tierCol,
            0.22 + Math.random() * 0.1,
            1.25 + r.driftTier * 0.24,
            0.9,
            -13
          );
        }
        if (r.isPlayer) {
          this.sound.playDriftTier(r.driftTier as 1 | 2 | 3);
          this.cameraShake = Math.max(this.cameraShake, 0.06 + r.driftTier * 0.025);
          this.rumble(0.18 + r.driftTier * 0.08, 0.3, 75);
        }
      }

      // Preserve cornering momentum smoothly while holding a power-slide
      const cruise = Math.min(maxSpeed * 0.97, r.topSpeed * 0.91);
      if (forwardInput > 0.01 && surface === 'asphalt' && forwardVel < cruise) {
        forwardVel = THREE.MathUtils.damp(forwardVel, cruise, HANDLING.driftCruiseRate, dt);
      }
    }

    // Slipstream / Vácuo drafting cone behind any rival ahead (Mario Kart 8 slingshot!)
    if (this.phase === 'racing' && !r.airborne && !r.finished && forwardVel > 16 && r.slipstreamCooldown <= 0) {
      let drafting = false;
      for (let i = 0; i < this.racers.length; i++) {
        const lead = this.racers[i];
        if (lead === r || lead.finished || lead.respawnTimer > 0) continue;
        const toLeadX = lead.position.x - r.position.x;
        const toLeadZ = lead.position.z - r.position.z;
        const dy = Math.abs(lead.position.y - r.position.y);
        if (dy > 3.5) continue;
        const along = toLeadX * fwdX + toLeadZ * fwdZ;
        if (along > 4.2 && along < 27) {
          const across = Math.abs(toLeadX * rightX + toLeadZ * rightZ);
          if (across < 2.95) {
            drafting = true;
            break;
          }
        }
      }
      if (drafting) {
        r.slipstreamCharge = Math.min(1, r.slipstreamCharge + dt * 0.92);
        // Subtle cyan slipstream wind needles whipping past the kart!
        if (Math.random() < 25 * dt) {
          const side = Math.random() < 0.5 ? -1 : 1;
          this.spawnSpark(
            r.position.x + fwdX * 1.4 + rightX * side * (0.85 + Math.random() * 0.35),
            r.position.y + 0.55 + Math.random() * 0.45,
            r.position.z + fwdZ * 1.4 + rightZ * side * (0.85 + Math.random() * 0.35),
            -fwdX * (forwardVel * 0.55 + 14),
            0.3,
            -fwdZ * (forwardVel * 0.55 + 14),
            0x7dd3fc,
            0.18,
            1.65,
            0.55,
            0
          );
        }
        if (r.slipstreamCharge >= 1) {
          r.slipstreamCharge = 0;
          r.slipstreamCooldown = 3.2;
          r.boostTimer = Math.max(r.boostTimer, 1.32);
          r.boostBonus = Math.max(r.boostBonus, 17);
          r.nitro = Math.min(MAX_NITRO, r.nitro + 7);
          r.driftBoostColor = 0x38bdf8;
          r.boostRecoil = 0.14;
          this.startSurge(r, r.topSpeed + 13);
          if (r.isPlayer) {
            this.raceTelemetry.slipstreams += 1;
            this.sound.playSlipstreamBoost();
            this.cameraShake = Math.max(this.cameraShake, 0.16);
            this.rumble(0.28, 0.36, 110);
            this.triggerDopamineBoost(r, 'slipstream', 'VÁCUO TURBO!', true, 1.2, 0x38bdf8);
          }
        }
      } else if (r.slipstreamCharge > 0) {
        r.slipstreamCharge = Math.max(0, r.slipstreamCharge - dt * 0.65);
      }
    } else if (r.slipstreamCharge > 0) {
      r.slipstreamCharge = Math.max(0, r.slipstreamCharge - dt * 0.9);
    }

    // Steering angular velocity: light, super-arcade authority across straights, hairpins & spiral!
    const speedNorm = Math.min(1, Math.abs(forwardVel) / 6.2);
    const highSpeedCalm =
      1.0 -
      Math.min(HANDLING.highSpeedCalmMax, Math.max(0, Math.abs(forwardVel) - 24) * HANDLING.highSpeedCalm);
    const entryBite = forwardInput < -0.05 ? 1.2 : forwardInput < 0.05 ? 1.1 : 1.0;
    const spiralTurnBonus = sample.isSpiral ? 1.18 : 1.0;
    const isOppositeExitSnap =
      r.driftDir === 0 &&
      r.driftExitTimer > 0 &&
      r.lastDriftDir !== 0 &&
      steerInput * r.lastDriftDir < -0.18;
    const exitSnapBoost = isOppositeExitSnap ? 1.35 : 1.0;
    const reverseSign = forwardVel >= -0.2 ? 1 : -1;

    // Player steering sensitivity multiplier (1.0 at default 100%, smoothly scales 0.74x..1.33x)
    const activeSens =
      !r.isPlayer
        ? 1.0
        : this.activeSteerSource === 'gamepad'
          ? this.gamepadSensitivity
          : this.activeSteerSource === 'keyboard'
            ? this.keyboardSensitivity
            : 1.0;
    const sensTurnMult = 1.0 + (activeSens - 1.0) * 0.65;

    // Curvatura da pista (rad por unidade) logo à frente, usada para sustentar o drift na espiral
    let spiralCurvature = 0;
    if (sample.isSpiral) {
      const near = this.track.getSampleAtS(r.trackS + 1);
      const t0x = near.tangent.x;
      const t0z = near.tangent.z;
      const far = this.track.getSampleAtS(r.trackS + 7);
      let dy = Math.atan2(far.tangent.x, far.tangent.z) - Math.atan2(t0x, t0z);
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      spiralCurvature = dy / 6;
    }

    // Ângulo de derrapagem com mola e amortecimento (subpassos para estabilidade em FPS baixo)
    {
      const drifting = r.driftDir !== 0;
      const tighten = Math.min(1, r.driftTime / HANDLING.driftTightenTime);
      const slipTarget = drifting
        ? r.driftDir *
          (HANDLING.driftAngle +
            (driftAlign >= 0
              ? driftAlign * HANDLING.driftAngleInside + tighten * HANDLING.driftAngleTighten
              : driftAlign * HANDLING.driftAngleCounter))
        : 0;
      const stiffness = drifting ? HANDLING.driftSpring : HANDLING.driftExitSpring;
      const damping = drifting ? HANDLING.driftSpringDamping : HANDLING.driftExitSpringDamping;
      const steps = Math.max(1, Math.ceil(dt * 90));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        r.driftSlipVel += ((slipTarget - r.driftSlip) * stiffness - r.driftSlipVel * damping) * h;
        r.driftSlip += r.driftSlipVel * h;
      }
    }

    let turnRate = 0;
    if (r.driftDir !== 0) {
      // Arco do drift: virar para dentro fecha a espiral, contraesterçar abre, sem virar = círculo estável
      r.driftTime += dt;
      const tighten = Math.min(1, r.driftTime / HANDLING.driftTightenTime);
      const arc =
        driftAlign >= 0
          ? THREE.MathUtils.lerp(HANDLING.driftArcNeutral, HANDLING.driftArcInside, driftAlign) +
            tighten * driftAlign * HANDLING.driftArcTighten
          : THREE.MathUtils.lerp(HANDLING.driftArcNeutral, HANDLING.driftArcCounter, -driftAlign);
      let targetYawRate = r.driftDir * arc * r.handling * (1.0 + (activeSens - 1.0) * 0.35);

      // Na torre em espiral o kart acompanha a curva sozinho; o direcional só escolhe a linha
      const trackYawRate = spiralCurvature * Math.max(0, forwardVel);
      if (sample.isSpiral && trackYawRate * r.driftDir > 0.05) {
        const trackYaw = Math.atan2(sample.tangent.x, sample.tangent.z);
        let headingErr = trackYaw - r.heading;
        while (headingErr > Math.PI) headingErr -= Math.PI * 2;
        while (headingErr < -Math.PI) headingErr += Math.PI * 2;
        const line = driftAlign * r.driftDir * sample.roadHalfWidth * 0.55; // posição lateral desejada
        const side = Math.cos(r.heading) * sample.right.x - Math.sin(r.heading) * sample.right.z >= 0 ? 1 : -1;
        const lateralErr = (line * side - proj.lateral) * side;
        targetYawRate =
          trackYawRate +
          THREE.MathUtils.clamp(headingErr * 2.6 + lateralErr * 0.11, -0.9, 0.9);
      }
      r.driftYawRate = THREE.MathUtils.damp(r.driftYawRate, targetYawRate, HANDLING.driftYawResponse, dt);
      turnRate = r.driftYawRate;
    } else {
      r.driftTime = 0;
      turnRate =
        steerInput *
        HANDLING.turnRate *
        r.handling *
        spiralTurnBonus *
        sensTurnMult *
        speedNorm *
        highSpeedCalm *
        entryBite *
        exitSnapBoost *
        reverseSign;
    }

    // Super-Arcade Smart Curve & Wall-Avoidance Cushion (player only, toggleable in Settings -> Controles)
    let edgePushLat = 0;
    if (r.isPlayer && this.steeringAssist && canDrive && !r.airborne && forwardVel > 7.5 && r.oilSpinTimer <= 0) {
      const safeHalf = Math.max(4.5, sample.roadHalfWidth - 1.35);
      const edgeRatio = Math.abs(proj.lateral) / safeHalf;

      // 1. Subtle apex flow assist on curves & spiral when steering/drifting with the track curvature
      const aheadSample = this.track.getSampleAtS(r.trackS + (sample.isSpiral ? 9 : 13));
      const aheadYaw = Math.atan2(aheadSample.tangent.x, aheadSample.tangent.z);
      let curveErr = aheadYaw - r.heading;
      while (curveErr > Math.PI) curveErr -= Math.PI * 2;
      while (curveErr < -Math.PI) curveErr += Math.PI * 2;

      if (!(sample.isSpiral && r.driftDir !== 0) && Math.abs(curveErr) > 0.08 && Math.abs(curveErr) < 1.18) {
        const playerDir = r.driftDir !== 0 ? r.driftDir : steerInput;
        if (playerDir * curveErr > 0.04) {
          const flowStrength = sample.isSpiral ? 1.55 : 0.95;
          turnRate += THREE.MathUtils.clamp(curveErr * flowStrength, -1.25, 1.25);
        }
      }

      // 2. Soft magnetic edge cushion in the outer 24% lane width so walls are easy to avoid!
      if (edgeRatio > 0.76 && !sample.isJumpGap) {
        const wallSign = Math.sign(proj.lateral);
        const wallOutX = sample.right.x * wallSign;
        const wallOutZ = sample.right.z * wallSign;
        const noseIntoWall = fwdX * wallOutX + fwdZ * wallOutZ;
        const edgeUrgency = THREE.MathUtils.clamp((edgeRatio - 0.76) / 0.24, 0, 1);
        const cushion = edgeUrgency * edgeUrgency;

        // Compute inward-safe target direction slightly toward road center
        const safeDirX = sample.tangent.x * 0.92 - wallOutX * 0.39;
        const safeDirZ = sample.tangent.z * 0.92 - wallOutZ * 0.39;
        const safeYaw = Math.atan2(safeDirX, safeDirZ);
        let safeErr = safeYaw - r.heading;
        while (safeErr > Math.PI) safeErr -= Math.PI * 2;
        while (safeErr < -Math.PI) safeErr += Math.PI * 2;

        if (noseIntoWall > -0.08 && Math.abs(safeErr) < 1.35) {
          turnRate += THREE.MathUtils.clamp(safeErr * (1.8 + cushion * 2.8), -2.4, 2.4);
        }
        // Subtle inward cushion velocity (transformed into kart local right axis)
        const inwardPush = cushion * 5.2;
        edgePushLat = (-wallOutX * rightX + -wallOutZ * rightZ) * inwardPush;
      }
    }

    if (r.oilSpinTimer > 0) {
      turnRate += Math.sin(this.animTime * 20) * 3.1;
    }
    if (r.driftDir === 0) r.driftYawRate = turnRate;
    r.heading += turnRate * dt;

    // Deslize lateral: no drift é escolhido pelo direcional; fora dele nasce da inércia na curva
    const straightGrip =
      Math.abs(steerInput) < 0.03 && surface !== 'oil' ? Math.max(baseLatGrip, HANDLING.gripStraight) : baseLatGrip;
    const exitGrip = isOppositeExitSnap ? Math.max(straightGrip, HANDLING.gripCounterExit) : straightGrip;
    const activeLatGrip = r.driftDir !== 0 ? Math.min(baseLatGrip, HANDLING.gripDrift) : exitGrip;
    let targetLatVel = edgePushLat;
    if (r.driftDir !== 0) {
      const slideFactor =
        driftAlign >= 0
          ? THREE.MathUtils.lerp(HANDLING.driftSlide, HANDLING.driftSlideInside, driftAlign)
          : THREE.MathUtils.lerp(HANDLING.driftSlide, HANDLING.driftSlideCounter, -driftAlign);
      targetLatVel -= r.driftDir * Math.min(HANDLING.driftSlideMax, Math.max(0, forwardVel) * slideFactor);
    } else if (!r.airborne) {
      targetLatVel -= THREE.MathUtils.clamp(
        (forwardVel * turnRate * HANDLING.corneringSlide) / activeLatGrip,
        -HANDLING.corneringSlideMax,
        HANDLING.corneringSlideMax
      );
    }
    lateralVel = THREE.MathUtils.damp(lateralVel, targetLatVel, activeLatGrip, dt);

    // Recombine local velocity back into world (vx, vz) using updated heading
    const newFwdX = Math.sin(r.heading);
    const newFwdZ = Math.cos(r.heading);
    const newRightX = Math.cos(r.heading);
    const newRightZ = -Math.sin(r.heading);

    r.vx = newFwdX * forwardVel + newRightX * lateralVel;
    r.vz = newFwdZ * forwardVel + newRightZ * lateralVel;
    r.speed = forwardVel;

    // Integrate world position
    r.position.x += r.vx * dt;
    r.position.z += r.vz * dt;

    // Vertical physics: strictly grounded inside spiral; jump arc only over the gap!
    const newProj = this.track.projectToTrack(r.position, r.trackS);
    const groundSample = newProj.sample;
    const isOverGap = groundSample.isJumpGap;

    if (groundSample.isSpiral) {
      // Karts can NEVER fly or sink inside the scratching-post spiral!
      r.airborne = false;
      r.vy = 0;
      r.position.y = THREE.MathUtils.damp(r.position.y, groundSample.point.y, 60, dt);
      if (r.position.y < groundSample.point.y) r.position.y = groundSample.point.y;
    } else if (isOverGap || r.airborne) {
      // Heavy, weighty arcade kart gravity (crisp ~0.85s jump — zero floaty moon glide!)
      const gravity = r.vy < 0 ? 48.0 : 34.0;
      r.vy -= gravity * dt;
      r.position.y += r.vy * dt;

      // Subtle mid-air heading stability so karts line up naturally with the landing runway
      if (Math.hypot(r.vx, r.vz) > 10) {
        const trackYaw = Math.atan2(groundSample.tangent.x, groundSample.tangent.z);
        let hDiff = trackYaw - r.heading;
        while (hDiff > Math.PI) hDiff -= Math.PI * 2;
        while (hDiff < -Math.PI) hDiff += Math.PI * 2;
        if (Math.abs(hDiff) < 0.75) {
          r.heading += hDiff * Math.min(1, dt * 1.4);
        }
      }

      if (!isOverGap && r.position.y < groundSample.point.y - 2.6) {
        // Missed the landing lip well below the solid deck -> respawn cleanly ahead!
        this.respawnRacerAhead(r, groundSample.s);
        return;
      } else if (!isOverGap && r.position.y <= groundSample.point.y) {
        // Measure TRUE impact velocity relative to the downhill slope (prevents fake heavy hits & bounce loops!)
        const horizSpeed = Math.hypot(r.vx, r.vz);
        const slopeVy = groundSample.tangent.y * horizSpeed;
        const relImpact = Math.max(0, slopeVy - r.vy);
        r.position.y = groundSample.point.y;

        if (r.airborne && relImpact > 3.2) {
          // Firm weighty suspension absorb on touchdown (ZERO floor sinking or bounce loops!)
          r.suspVel -= Math.min(5.2, relImpact * 0.28);

          // Gentle downhill slope surge when landing cleanly on the wooden landing ramp
          if (groundSample.tangent.y < -0.08) {
            const slopeBoost = Math.min(2.6, relImpact * 0.14);
            r.vx += groundSample.tangent.x * slopeBoost;
            r.vz += groundSample.tangent.z * slopeBoost;
          }

          // Single clean dust & spark burst on touchdown
          const puffCount = Math.min(12, Math.floor(4 + relImpact * 0.45));
          const dustCol = groundSample.isRamp || groundSample.isBridge ? 0xd6b48a : 0xe2e8f0;
          for (let k = 0; k < puffCount; k++) {
            const ang = (k / puffCount) * Math.PI * 2 + Math.random() * 0.35;
            const spd = 2.2 + Math.random() * (relImpact * 0.25);
            this.spawnParticle(
              r.position.x + Math.cos(ang) * 0.9,
              r.position.y + 0.12,
              r.position.z + Math.sin(ang) * 0.9,
              Math.cos(ang) * spd,
              1.2 + Math.random() * (1.5 + relImpact * 0.12),
              Math.sin(ang) * spd,
              k % 4 === 0 && relImpact > 9 ? 0xfacc15 : dustCol,
              0.36 + Math.random() * 0.2,
              0.8 + Math.min(0.7, relImpact * 0.035),
              0.15,
              -8
            );
          }

          if (r.isPlayer) {
            this.cameraShake = Math.max(this.cameraShake, Math.min(0.32, 0.09 + relImpact * 0.015));
            this.sound.playCollision(Math.min(0.85, 0.2 + relImpact * 0.04));
            this.rumble(Math.min(0.65, 0.2 + relImpact * 0.025), Math.min(0.55, 0.16 + relImpact * 0.025), 120);
          }
        }

        // Plant tires firmly on the ramp/road — ZERO repeating bounce!
        r.vy = 0;
        r.airborne = false;

        // Reward Mario Kart 8 Air Trick with an explosive landing Mini-Turbo!
        if (r.airTrickPendingBoost) {
          r.airTrickPendingBoost = false;
          r.boostTimer = Math.max(r.boostTimer, 1.3);
          r.boostBonus = Math.max(r.boostBonus, 17);
          r.nitro = Math.min(MAX_NITRO, r.nitro + 8);
          r.driftBoostColor = 0xfacc15;
          r.boostRecoil = 0.15;
          this.startSurge(r, Math.hypot(r.vx, r.vz) + 10);
          if (r.isPlayer) {
            this.raceTelemetry.airTricks += 1;
            this.cameraShake = Math.max(this.cameraShake, 0.22);
            this.rumble(0.38, 0.44, 120);
            this.triggerDopamineBoost(r, 'air_trick', 'TURBO DE POUSO!', true, 1.15, 0xfacc15);
          }
        }
        r.airTrickDone = false;
      } else if (
        r.position.y < -1.1 ||
        (isOverGap && r.position.y < groundSample.point.y - 5.5) ||
        (!isOverGap && r.position.y < groundSample.point.y - 10.5)
      ) {
        this.respawnRacerAhead(r, groundSample.s);
        return;
      }
    } else if (r.position.y < -1.1) {
      this.respawnRacerAhead(r, groundSample.s);
      return;
    } else {
      const groundStiff = groundSample.isRamp || groundSample.isSpiral || groundSample.isBridge ? 60 : 32;
      r.position.y = THREE.MathUtils.damp(r.position.y, groundSample.point.y, groundStiff, dt);
      if (r.position.y < groundSample.point.y) r.position.y = groundSample.point.y;
      r.vy = 0;
    }

    // Solid F1 catch-fence boundary collision synced to barrier inner face using BOTH
    // the 4-wheel root envelope AND the rotated drift-body envelope (prevents clipping during Shift drift!)
    const maxLat = this.computeBarrierMaxLat(r, groundSample, newProj.lateral);

    if (r.airborne && !groundSample.isJumpGap && r.position.y < groundSample.point.y - 1.2) {
      this.respawnRacerAhead(r, groundSample.s);
      return;
    }

    if (!groundSample.isJumpGap && Math.abs(newProj.lateral) > maxLat) {
      const sign = Math.sign(newProj.lateral);
      const excess = Math.abs(newProj.lateral) - maxLat;
      const glidePadding = r.isPlayer && this.steeringAssist ? 0.07 : 0.02;
      r.position.x -= groundSample.right.x * sign * (excess + glidePadding);
      r.position.z -= groundSample.right.z * sign * (excess + glidePadding);

      // Frictionless arcade wall-glide: strip outward component & align nose smoothly along track tangent!
      const vDotRight = r.vx * groundSample.right.x + r.vz * groundSample.right.z;
      const impactCos = Math.max(0, newFwdX * groundSample.right.x * sign + newFwdZ * groundSample.right.z * sign);
      const useGlideAssist = !r.isPlayer || this.steeringAssist;

      if (vDotRight * sign > 0) {
        const bounceFactor = useGlideAssist ? 1.06 : 1.15;
        r.vx -= groundSample.right.x * vDotRight * bounceFactor;
        r.vz -= groundSample.right.z * vDotRight * bounceFactor;
      }

      // Gently guide heading parallel to the track barrier so the kart NEVER sticks or catches!
      if (useGlideAssist && forwardVel > 3.5) {
        const wallTangentYaw = Math.atan2(groundSample.tangent.x, groundSample.tangent.z);
        let wallErr = wallTangentYaw - r.heading;
        while (wallErr > Math.PI) wallErr -= Math.PI * 2;
        while (wallErr < -Math.PI) wallErr += Math.PI * 2;
        if (Math.abs(wallErr) < 1.45) {
          const alignStrength = Math.min(1, dt * (impactCos > 0.35 ? 11.5 : 7.5));
          r.heading += wallErr * alignStrength;
        }
      }

      if (r.hitCooldown <= 0 && Math.abs(r.speed) > 10) {
        // Light scrapes glide at ~96% speed; only hard head-on slams slow down noticeably
        const retention = useGlideAssist
          ? impactCos > 0.55
            ? 0.9
            : 0.965
          : impactCos > 0.55
            ? 0.84
            : 0.91;
        r.vx *= retention;
        r.vz *= retention;
        r.hitCooldown = impactCos > 0.45 ? 0.24 : 0.18;
        r.suspVel -= impactCos > 0.45 ? 1.5 : 0.7;
        if (r.isPlayer) {
          this.sound.playCollision(impactCos > 0.45 ? 0.42 : 0.22);
          this.cameraShake = Math.max(this.cameraShake, impactCos > 0.45 ? 0.14 : 0.07);
          this.rumble(impactCos > 0.45 ? 0.32 : 0.14, 0.2, 85);
        }
        for (let k = 0; k < 5; k++) {
          this.spawnParticle(
            r.position.x,
            r.position.y + 0.55,
            r.position.z,
            (Math.random() - 0.5) * 8 - groundSample.tangent.x * 3,
            2.4 + Math.random() * 3.5,
            (Math.random() - 0.5) * 8 - groundSample.tangent.z * 3,
            k % 2 === 0 ? 0xffd166 : 0xffffff,
            0.28,
            0.75,
            0.1,
            -14
          );
        }
      }
    }

    // Lap & checkpoint validation
    r.lastS = r.trackS;
    r.trackS = groundSample.s;
    const normS = ((r.trackS - FINISH_S + this.track.totalLength) % this.track.totalLength) / this.track.totalLength;
    if (normS > 0.2 && normS < 0.35) r.checkpointMask |= 1;
    if (normS > 0.45 && normS < 0.6) r.checkpointMask |= 2;
    if (normS > 0.72 && normS < 0.88) r.checkpointMask |= 4;

    const prevNorm = ((r.lastS - FINISH_S + this.track.totalLength) % this.track.totalLength) / this.track.totalLength;
    if (this.phase === 'racing' && prevNorm > 0.85 && normS < 0.15 && (r.checkpointMask & 7) === 7) {
      const lapDuration = this.raceTime - r.currentLapStart;
      r.lapSplits.push(lapDuration);
      if (r.bestLap === null || lapDuration < r.bestLap) {
        r.bestLap = lapDuration;
      }
      r.currentLapStart = this.raceTime;
      r.checkpointMask = 0;

      if (r.lap >= TOTAL_LAPS) {
        if (!r.finished) {
          r.finished = true;
          r.finishTime = this.raceTime;
          if (r.isPlayer) this.handlePlayerFinish(r);
        }
      } else {
        r.lap += 1;
        if (r.isPlayer) {
          const isFinal = r.lap === TOTAL_LAPS;
          this.sound.setFinalLap(isFinal);
          this.sound.playLap(isFinal);
          this.showBanner(
            isFinal ? 'VOLTA FINAL!' : `VOLTA ${r.lap}/${TOTAL_LAPS}`,
            1.65,
            isFinal ? 'final_lap' : 'lap',
            0
          );
        }
      }
    }

    const effectiveNorm = r.lap === 1 && normS > 0.8 && r.checkpointMask === 0 ? normS - 1 : normS;
    r.totalProgress = r.finished ? 100 - (r.finishTime ?? 0) * 0.001 : r.lap - 1 + effectiveNorm;

    const fwdDot = newFwdX * groundSample.tangent.x + newFwdZ * groundSample.tangent.z;
    r.wrongWay = this.phase === 'racing' && forwardVel > 4 && fwdDot < -0.45;

    // ───────────────────────────────────────────────────────────────────────
    // VISUAL KINEMATICS: Wheels, Steering Wheel, Suspension & Instanced FX
    // ───────────────────────────────────────────────────────────────────────
    // Crisp, zero-delay Ackermann front-wheel steering (~32° max lock) + true v / R wheel spin!
    const targetSteer = steerInput * 0.56;
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, targetSteer, 23, dt);

    const fPivots = r.rig.frontSteerPivots;
    for (let i = 0; i < fPivots.length; i++) {
      // Inner wheel turns slightly sharper than outer wheel just like a real car!
      const isLeft = i === 0;
      const isInner = (isLeft && r.steerAngle > 0) || (!isLeft && r.steerAngle < 0);
      fPivots[i].rotation.y = r.steerAngle * (isInner ? 1.12 : 0.9);
    }

    const baseSpinStep = forwardVel * dt;
    r.wheelSpin += baseSpinStep / 0.4;
    for (let i = 0; i < r.rig.allWheelSpinners.length; i++) {
      const radius = r.rig.wheelRadii[i] || 0.4;
      r.rig.allWheelSpinners[i].rotation.x += baseSpinStep / radius;
    }

    // High-RPM rim motion-blur discs fade in smoothly at racing speed
    const blurOpacity = Math.min(0.52, Math.max(0, (Math.abs(forwardVel) - 14) / 28) * 0.52);
    for (let i = 0; i < r.rig.wheelBlurDiscs.length; i++) {
      const disc = r.rig.wheelBlurDiscs[i];
      disc.visible = blurOpacity > 0.02;
      if (disc.visible) {
        (disc.material as THREE.MeshBasicMaterial).opacity = blurOpacity;
      }
    }

    if (r.rig.steeringWheel) {
      r.rig.steeringWheel.rotation.z = -r.steerAngle * 2.6;
    }

    const inSelectShowcase = this.phase === 'select' && r.isPlayer;

    if (r.rig.driverHead) {
      const targetHeadRoll = inSelectShowcase
        ? Math.sin(this.animTime * 1.1) * 0.06
        : r.driftDir !== 0
          ? r.driftDir * 0.32
          : steerInput * 0.2;
      const targetHeadYaw = inSelectShowcase ? Math.sin(this.animTime * 0.85) * 0.18 : 0;
      r.rig.driverHead.rotation.z = THREE.MathUtils.damp(r.rig.driverHead.rotation.z, targetHeadRoll, 10, dt);
      r.rig.driverHead.rotation.y = THREE.MathUtils.damp(r.rig.driverHead.rotation.y, targetHeadYaw, 7, dt);
    }

    if (r.rig.catDriverRig) {
      // Skip skeletal updates for distant AI karts (> 85m from player) to save CPU/GPU skinning work
      const playerRef = this.racers[this.playerIndex];
      const skipFarAnim =
        !r.isPlayer &&
        playerRef &&
        r.position.distanceToSquared(playerRef.position) > 7225;
      if (!skipFarAnim) {
        _catAnimInput.steerAngle = inSelectShowcase ? Math.sin(this.animTime * 0.85) * 0.16 : r.steerAngle;
        _catAnimInput.driftDir = r.driftDir;
        _catAnimInput.driftTier = r.driftTier;
        _catAnimInput.forwardVel = forwardVel;
        _catAnimInput.speedNorm = speedNorm;
        _catAnimInput.accelerating = canDrive && input.accelerate;
        _catAnimInput.braking = canDrive && input.brake && forwardVel > 2;
        _catAnimInput.boostActive = r.boostTimer > 0;
        _catAnimInput.nitroActive = r.nitroActive;
        _catAnimInput.airborne = r.airborne;
        _catAnimInput.vy = r.vy;
        _catAnimInput.suspVel = r.suspVel;
        _catAnimInput.oilSpinning = r.oilSpinTimer > 0;
        _catAnimInput.roughSurface = surface === 'grass' || surface === 'mud';
        _catAnimInput.celebration = r.finished ? 1.0 : Math.min(1, r.celebrationTimer);
        _catAnimInput.animTime = this.animTime;
        updateCatDriverAnimation(r.rig.catDriverRig, _catAnimInput, dt);
      }
    }

    // Spring-damper suspension bounce (strictly clamped so karts can NEVER sink under the road!)
    const roadBump =
      !r.airborne && (surface === 'grass' || surface === 'mud') && Math.abs(forwardVel) > 4
        ? Math.sin(this.animTime * 28 + r.position.x) * 0.06
        : 0;
    if (!Number.isFinite(r.suspOffset)) r.suspOffset = 0;
    if (!Number.isFinite(r.suspVel)) r.suspVel = 0;
    const prevSusp = r.suspOffset;
    const force = -92 * (r.suspOffset - roadBump) - 12.2 * r.suspVel;
    r.suspVel = THREE.MathUtils.clamp(r.suspVel + force * dt, -8.5, 7.5);
    // Floor stop at 0.0 prevents the chassis/side pods from ever sinking below the asphalt on drift or landing!
    r.suspOffset = THREE.MathUtils.clamp(r.suspOffset + r.suspVel * dt, 0.0, 0.34);
    if (r.suspOffset === 0.0 && r.suspVel < 0) {
      // Pronounced elastic landing squash + crisp tire-touchdown dust ring when the drift hop lands!
      if (prevSusp > 0.025 && (r.driftDir !== 0 || r.driftHopBuffer > 0)) {
        r.driftSquash = Math.max(r.driftSquash, 0.15);
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2 + Math.random() * 0.3;
          this.spawnParticle(
            r.position.x + Math.cos(ang) * 0.82,
            r.position.y + 0.14,
            r.position.z + Math.sin(ang) * 0.82,
            Math.cos(ang) * 3.1,
            1.1 + Math.random() * 1.1,
            Math.sin(ang) * 3.1,
            0xf8fafc,
            0.22,
            0.68,
            0.14,
            -9
          );
        }
      }
      r.suspVel = 0;
    }

    const targetPitch =
      (r.nitroActive || r.boostTimer > 0 ? -0.075 : forwardInput > 0 ? -0.035 : forwardInput < 0 ? 0.055 : 0) +
      (r.airborne
        ? THREE.MathUtils.clamp(-r.vy * 0.025, -0.18, 0.32)
        : 0);
    const targetRoll = (r.driftDir !== 0 ? -r.driftDir * (0.115 + Math.max(0, driftAlign) * 0.045) : -steerInput * 0.075) * speedNorm;
    const targetDriftYaw =
      r.driftDir !== 0 || Math.abs(r.driftSlip) > 0.02
        ? r.driftSlip
        : steerInput * 0.08 * speedNorm;

    r.pitchVisual = THREE.MathUtils.damp(r.pitchVisual, targetPitch, 9.5, dt);
    r.rollVisual = THREE.MathUtils.damp(r.rollVisual, targetRoll, 11.0, dt);
    r.driftSlipVisual = THREE.MathUtils.damp(r.driftSlipVisual, targetDriftYaw, HANDLING.driftVisualResponse, dt);

    r.rig.root.position.copy(r.position);
    r.rig.root.rotation.set(0, r.heading, 0);

    const slopePitch = r.airborne ? 0 : -Math.asin(THREE.MathUtils.clamp(groundSample.tangent.y, -0.45, 0.45));
    const trickSpinY = r.airTrickSpin > 0 ? r.airTrickSpin : 0;
    const trickFlipZ = r.airTrickSpin > 0 ? Math.sin(r.airTrickSpin * 0.5) * 0.48 : 0;
    r.driftHopT = Math.max(0, (r.driftHopT ?? 0) - dt);
    const hop = r.driftHopT > 0 ? Math.sin(Math.PI * (1 - r.driftHopT / DRIFT_HOP_TIME)) * 0.55 : 0;
    r.rig.bodyPivot.position.y = r.suspOffset + hop;
    r.rig.bodyPivot.rotation.x = THREE.MathUtils.damp(r.rig.bodyPivot.rotation.x, slopePitch + r.pitchVisual, 12, dt);
    r.rig.bodyPivot.rotation.y = r.driftSlipVisual + trickSpinY + r.spinVisualAngle;
    r.rig.bodyPivot.rotation.z = r.rollVisual + trickFlipZ + r.bumpRoll;
    // Snappy anime squash-and-stretch on hop impact & mini-turbo launch
    const scaleX = 1 + r.driftSquash * 0.55 - r.boostRecoil * 0.35;
    const scaleY = 1 - r.driftSquash * 0.65 - r.boostRecoil * 0.25;
    const scaleZ = 1 + r.boostRecoil * 0.85;
    r.rig.bodyPivot.scale.set(scaleX, scaleY, scaleZ);

    const heightAboveGround = Math.max(0, r.position.y - groundSample.point.y);
    r.rig.contactShadow.position.y = -heightAboveGround + 0.06;
    const shScale = Math.max(0.4, 1 - heightAboveGround * 0.04);
    r.rig.contactShadow.scale.setScalar(shScale);
    (r.rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.12, 0.55 - heightAboveGround * 0.03);

    const flamesOn = r.nitroActive || r.boostTimer > 0;
    const flameColor = r.nitroActive ? 0x38bdf8 : r.boostTimer > 0 ? r.driftBoostColor : 0xfacc15;
    for (const flame of r.rig.nitroFlames) {
      flame.visible = flamesOn;
      if (flamesOn) {
        const flicker = 0.88 + Math.sin(this.animTime * 48) * 0.14 + Math.random() * 0.25;
        flame.scale.set(1, flicker * (r.nitroActive ? 1.38 : 1.12), 1);
        (flame.material as THREE.MeshBasicMaterial).color.setHex(flameColor);
      }
    }
    if (r.boostTimer <= 0) {
      r.driftBoostColor = 0xfacc15;
    }

    // Update clean AAA anime-cartoon starburst glints & tier-up shockwave ring
    this.updateKartDriftVfx(r, dt, !r.airborne && Math.abs(forwardVel) > 8);

    if (r.rig.mixer) r.rig.mixer.update(dt);

    // Clean AAA Anime-Cartoon Drift VFX: razor-sharp needle sparks, puffy cel-shaded white clouds, discreet dark rubber marks!
    if (!r.airborne && Math.abs(forwardVel) > 8) {
      // Mesma quantidade de efeito por segundo acima de 60 FPS (o conjunto de partículas é limitado)
      const emitFx = Math.random() < dt * 61;
      const bodyYaw = r.heading + r.driftSlipVisual;
      const bFwdX = Math.sin(bodyYaw);
      const bFwdZ = Math.cos(bodyYaw);
      const bRightX = Math.cos(bodyYaw);
      const bRightZ = -Math.sin(bodyYaw);

      if (emitFx && r.driftDir !== 0) {
        const sparkColor =
          r.driftTier === 3 ? 0xe879f9 : r.driftTier === 2 ? 0xfb923c : r.driftTier === 1 ? 0x38bdf8 : 0xfef08a;
        const coreAccent =
          r.driftTier === 3 ? 0xffffff : r.driftTier === 2 ? 0xfef9c3 : r.driftTier === 1 ? 0xe0f2fe : 0xffffff;
        const outsideSide = -r.driftDir; // Outer loaded rear wheel sprays extra sharp anime sparks!
        const sparkCount = r.driftTier === 3 ? 3 : r.driftTier >= 1 ? 2 : 1;

        for (let sIdx = 0; sIdx < sparkCount; sIdx++) {
          if (sIdx > 0 && Math.random() > (r.driftTier >= 2 ? 0.85 : 0.58)) continue;
          const side = sIdx === 0 ? outsideSide : -outsideSide;
          const wx = r.position.x - bFwdX * 1.06 + bRightX * side * 1.04;
          const wz = r.position.z - bFwdZ * 1.06 + bRightZ * side * 1.04;
          const sprayOut = side * (3.6 + Math.random() * 4.4);
          const sprayBack = 8.2 + Math.random() * (5.2 + r.driftTier * 2.6);
          this.spawnSpark(
            wx + (Math.random() - 0.5) * 0.14,
            r.position.y + 0.18 + Math.random() * 0.12,
            wz + (Math.random() - 0.5) * 0.14,
            -bFwdX * sprayBack + bRightX * sprayOut,
            2.1 + Math.random() * (2.6 + r.driftTier * 0.9),
            -bFwdZ * sprayBack + bRightZ * sprayOut,
            Math.random() < 0.36 ? coreAccent : sparkColor,
            0.18 + Math.random() * 0.14,
            1.05 + r.driftTier * 0.32,
            0.78 + r.driftTier * 0.12,
            -16
          );
        }

        // Clean puffy cel-shaded white cartoon smoke clouds curling off the rear tires (zero muddy dark smoke!)
        if (Math.random() < 0.52) {
          const smokeCol = Math.random() < 0.55 ? 0xffffff : 0xf1f5f9;
          const puffSide = Math.random() < 0.72 ? outsideSide : -outsideSide;
          const sx = r.position.x - bFwdX * 1.24 + bRightX * puffSide * (0.94 + Math.random() * 0.25);
          const sz = r.position.z - bFwdZ * 1.24 + bRightZ * puffSide * (0.94 + Math.random() * 0.25);
          this.spawnParticle(
            sx,
            r.position.y + 0.24,
            sz,
            bRightX * puffSide * (1.8 + Math.random() * 1.6) - bFwdX * 1.4,
            1.5 + Math.random() * 1.1,
            bRightZ * puffSide * (1.8 + Math.random() * 1.6) - bFwdZ * 1.4,
            smokeCol,
            0.42,
            0.95 + r.driftTier * 0.12,
            0.04,
            0.45
          );
        }
      }

      // Discreet dark rubber tire skidmarks ONLY (clean championship asphalt, zero neon floor stripes!)
      if ((r.driftDir !== 0 || r.oilSpinTimer > 0) && this.animTime - r.lastSkidEmit > 0.026) {
        r.lastSkidEmit = this.animTime;
        const rx = r.position.x - bFwdX * 0.96;
        const rz = r.position.z - bFwdZ * 0.96;
        const velHeading = Math.hypot(r.vx, r.vz) > 2 ? Math.atan2(r.vx, r.vz) : bodyYaw;
        const skidColor = 0x1b1e26;
        this.stampSkidmark(rx, groundSample.point.y, rz, velHeading, bRightX, bRightZ, -0.96, groundSample.up, skidColor);
        this.stampSkidmark(rx, groundSample.point.y, rz, velHeading, bRightX, bRightZ, 0.96, groundSample.up, skidColor);
      }

      if (emitFx && surface === 'water') {
        // Dense twin rear-tire water spray plumes!
        for (let side = -1; side <= 1; side += 2) {
          if (Math.random() > 0.72) continue;
          this.spawnParticle(
            r.position.x - newFwdX * 0.95 + newRightX * side * 0.95,
            r.position.y + 0.22,
            r.position.z - newFwdZ * 0.95 + newRightZ * side * 0.95,
            newRightX * side * (3.2 + Math.random() * 2.5) - newFwdX * 3.5,
            3.8 + Math.random() * 3.4,
            newRightZ * side * (3.2 + Math.random() * 2.5) - newFwdZ * 3.5,
            Math.random() < 0.45 ? 0xe0f2fe : 0x38bdf8,
            0.44,
            1.15,
            0.18,
            -15
          );
        }
      } else if (emitFx && (surface === 'mud' || surface === 'grass') && Math.random() < 0.45) {
        const pColor = this.trackId === 'deserto' ? 0xd9a35c : surface === 'mud' ? 0x7c4a21 : 0x65a30d;
        this.spawnParticle(
          r.position.x - newFwdX * 1.0 + (Math.random() - 0.5) * 1.4,
          r.position.y + 0.3,
          r.position.z - newFwdZ * 1.0 + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 5,
          3 + Math.random() * 3.2,
          (Math.random() - 0.5) * 5,
          pColor,
          0.38,
          0.9,
          0.2,
          -16
        );
      }
    }
  }

  private updateKartDriftVfx(r: RacerState, dt: number, groundedMoving: boolean): void {
    const vfx = r.rig.driftVfx;
    const active = groundedMoving && r.driftDir !== 0 && r.respawnTimer <= 0;

    if (active) {
      const tierCol =
        r.driftTier === 3 ? 0xe879f9 : r.driftTier === 2 ? 0xfb923c : r.driftTier === 1 ? 0x38bdf8 : 0xfef08a;
      const coreCol = 0xffffff;
      const chargeBuild = Math.min(1, r.driftCharge / 0.38);
      const baseSize = r.driftTier === 0 ? 0.32 + chargeBuild * 0.24 : 0.65 + r.driftTier * 0.24;
      const snapA = 0.88 + Math.sin(this.animTime * 46 + r.heading) * 0.14;
      const snapB = 0.88 + Math.cos(this.animTime * 42 - r.heading) * 0.14;
      const leftLoad = r.driftDir < 0 ? 1.28 : 0.82;
      const rightLoad = r.driftDir > 0 ? 1.28 : 0.82;

      vfx.starMat.color.setHex(tierCol);
      vfx.starMat.opacity = r.driftTier === 0 ? 0.58 + chargeBuild * 0.3 : 0.96;
      vfx.coreMat.color.setHex(coreCol);
      vfx.coreMat.opacity = r.driftTier === 0 ? 0.72 : 1.0;

      vfx.starLeft.visible = true;
      vfx.starRight.visible = true;
      vfx.starLeft.scale.set(
        baseSize * leftLoad * snapA,
        baseSize * leftLoad * (1.02 + r.driftTier * 0.12) * snapA,
        1
      );
      vfx.starRight.scale.set(
        baseSize * rightLoad * snapB,
        baseSize * rightLoad * (1.02 + r.driftTier * 0.12) * snapB,
        1
      );
      vfx.starLeft.rotation.z = this.animTime * 9.5;
      vfx.starRight.rotation.z = -this.animTime * 9.5;
      vfx.coreLeft.rotation.z = -this.animTime * 15;
      vfx.coreRight.rotation.z = this.animTime * 15;
    } else {
      vfx.starLeft.visible = false;
      vfx.starRight.visible = false;
    }

    if (r.driftPulseTimer > 0) {
      r.driftPulseTimer = Math.max(0, r.driftPulseTimer - dt);
      const t = 1 - r.driftPulseTimer / Math.max(0.01, r.driftPulseDuration);
      const easeOut = 1 - (1 - t) * (1 - t);
      vfx.pulseRing.visible = r.driftPulseTimer > 0 && r.respawnTimer <= 0;
      vfx.pulseRing.scale.setScalar(0.5 + easeOut * 2.25);
      vfx.pulseMat.color.setHex(r.driftPulseColor);
      vfx.pulseMat.opacity = (1 - t) * 0.95;
    } else if (vfx.pulseRing.visible) {
      vfx.pulseRing.visible = false;
    }
  }

  private respawnRacerAhead(r: RacerState, fromS: number): void {
    const totalLen = this.track.totalLength;
    let safeSample = this.track.getSampleAtS(fromS + 6.0);
    // Advance forward past any jump gap (plus a 6m solid margin) so the kart lands safely on solid track ahead
    for (let step = 6.0; step <= 160.0; step += 3.0) {
      const candidate = this.track.getSampleAtS((fromS + step) % totalLen);
      const afterEdge = this.track.getSampleAtS((fromS + step + 6.0) % totalLen);
      if (!candidate.isJumpGap && !afterEdge.isJumpGap) {
        safeSample = candidate;
        break;
      }
    }

    // Burst splash particles where the kart vanished
    for (let k = 0; k < 12; k++) {
      const ang = (k / 12) * Math.PI * 2;
      this.spawnParticle(
        r.position.x + Math.cos(ang) * 0.9,
        r.position.y + 0.4,
        r.position.z + Math.sin(ang) * 0.9,
        Math.cos(ang) * 4.5,
        2.8 + Math.random() * 3.0,
        Math.sin(ang) * 4.5,
        k % 2 === 0 ? 0x38bdf8 : 0xffffff,
        0.4,
        1.0,
        0.15,
        -8
      );
    }

    if (r.isPlayer) {
      this.sound.playSplash(1.0);
      this.cameraShake = Math.max(this.cameraShake, 0.14);
    }

    // Disappear immediately, move anchor ahead so camera slides smoothly, then reappear after 0.42s
    r.rig.root.visible = false;
    r.respawnTimer = 0.42;
    r.invulnTimer = 0;
    r.respawnTargetS = safeSample.s;
    r.position.copy(safeSample.point);
    r.position.y += 0.1;
    r.heading = Math.atan2(safeSample.tangent.x, safeSample.tangent.z);
    r.vx = 0;
    r.vz = 0;
    r.vy = 0;
    r.speed = 0;
    r.airborne = false;
    r.nitroActive = false;
    r.driftDir = 0;
    r.lastDriftDir = 0;
    r.driftExitTimer = 0;
    r.driftCharge = 0;
    r.driftTier = 0;
    r.driftSlipVisual = 0;
    r.oilSpinTimer = 0;
    r.wrongWay = false;
    r.trackS = safeSample.s;
    r.lastS = safeSample.s;
    r.rig.root.position.copy(r.position);
    r.rig.root.rotation.set(0, r.heading, 0);
  }

  private computeBarrierMaxLat(
    r: RacerState,
    gs: {
      roadHalfWidth: number;
      hasLeftCurb: boolean;
      hasRightCurb: boolean;
      isSpiral: boolean;
      isBridge: boolean;
      isRamp: boolean;
      leftWallInner?: number;
      rightWallInner?: number;
      right: THREE.Vector3;
    },
    lateral: number
  ): number {
    const hasSideCurb = lateral < 0 ? gs.hasLeftCurb : gs.hasRightCurb;
    const elevated = gs.isSpiral || gs.isBridge || gs.isRamp;
    const interpolatedWall = lateral < 0 ? gs.leftWallInner : gs.rightWallInner;
    const wallInner =
      interpolatedWall !== undefined
        ? interpolatedWall
        : elevated
          ? gs.roadHalfWidth - 0.14
          : hasSideCurb
            ? gs.roadHalfWidth + 1.08
            : gs.roadHalfWidth - 0.05;

    // Oriented extent of the 4-wheel root frame (outer rear tire tread + hub + front bumper)
    const rFwd = Math.abs(Math.sin(r.heading) * gs.right.x + Math.cos(r.heading) * gs.right.z);
    const rRight = Math.abs(Math.cos(r.heading) * gs.right.x - Math.sin(r.heading) * gs.right.z);
    const wheelExtent = rFwd * 1.7 + rRight * 1.44;

    // Oriented extent of the rotated chassis/spoiler during Shift drift
    const bodyHeading = r.heading + r.driftSlipVisual;
    const bFwd = Math.abs(Math.sin(bodyHeading) * gs.right.x + Math.cos(bodyHeading) * gs.right.z);
    const bRight = Math.abs(Math.cos(bodyHeading) * gs.right.x - Math.sin(bodyHeading) * gs.right.z);
    const bodyExtent = bFwd * 1.72 + bRight * 1.18;

    return Math.max(1.2, wallInner - Math.max(wheelExtent, bodyExtent) - 0.16);
  }

  private clampRacerInsideTrack(r: RacerState): void {
    if (r.respawnTimer > 0) return;
    if (!Number.isFinite(r.position.x) || !Number.isFinite(r.position.y) || !Number.isFinite(r.position.z)) {
      this.respawnRacerAhead(r, r.trackS || FINISH_S);
      return;
    }
    const proj = this.track.projectToTrack(r.position, r.trackS);
    const gs = proj.sample;
    if (gs.isJumpGap) return;

    const maxLat = this.computeBarrierMaxLat(r, gs, proj.lateral);

    if (Math.abs(proj.lateral) > maxLat) {
      const sign = Math.sign(proj.lateral);
      const excess = Math.abs(proj.lateral) - maxLat;
      r.position.x -= gs.right.x * sign * excess;
      r.position.z -= gs.right.z * sign * excess;
      const vDotRight = r.vx * gs.right.x + r.vz * gs.right.z;
      if (vDotRight * sign > 0) {
        r.vx -= gs.right.x * vDotRight * 1.1;
        r.vz -= gs.right.z * vDotRight * 1.1;
      }
    }
    if (!r.airborne && r.position.y < gs.point.y) {
      r.position.y = gs.point.y;
    }
  }

  private resolveKartCollisions(): void {
    // Dual-bumper capsule hitbox matched to outer rear tire tread (2.64m wide x 3.48m long)
    const bumperOffset = 0.42;
    const discRadius = 1.32;
    const minPairDist = discRadius * 2;
    const isActiveRace = this.phase === 'racing';
    const iterations = 3;
    let fxCount = 0;

    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < this.racers.length; i++) {
        const a = this.racers[i];
        if (a.respawnTimer > 0 || !Number.isFinite(a.position.y)) continue;
        const aFwdX = Math.sin(a.heading) * bumperOffset;
        const aFwdZ = Math.cos(a.heading) * bumperOffset;

        for (let j = i + 1; j < this.racers.length; j++) {
          const b = this.racers[j];
          if (b.respawnTimer > 0 || !Number.isFinite(b.position.y)) continue;
          // Only skip ghosts when a kart is actively blinking after respawn
          if (a.invulnTimer > 0 || b.invulnTimer > 0) continue;
          if (Math.abs(a.position.y - b.position.y) > 2.4) continue;

          // Quick broad-phase center check
          const cdx = b.position.x - a.position.x;
          const cdz = b.position.z - a.position.z;
          if (cdx * cdx + cdz * cdz > 16.0) continue;

          const bFwdX = Math.sin(b.heading) * bumperOffset;
          const bFwdZ = Math.cos(b.heading) * bumperOffset;

          // Find deepest overlapping bumper pair (front/rear vs front/rear)
          let bestOverlap = 0;
          let bestNx = 0;
          let bestNz = 0;
          for (const sA of [-1, 1]) {
            const ax = a.position.x + aFwdX * sA;
            const az = a.position.z + aFwdZ * sA;
            for (const sB of [-1, 1]) {
              const bx = b.position.x + bFwdX * sB;
              const bz = b.position.z + bFwdZ * sB;
              const dx = bx - ax;
              const dz = bz - az;
              let dist = Math.hypot(dx, dz);
              if (dist >= minPairDist) continue;
              const overlap = minPairDist - dist;
              if (overlap > bestOverlap) {
                bestOverlap = overlap;
                if (dist < 0.001) {
                  const fallbackAngle = a.heading + Math.PI * 0.5;
                  bestNx = Math.sin(fallbackAngle);
                  bestNz = Math.cos(fallbackAngle);
                } else {
                  bestNx = dx / dist;
                  bestNz = dz / dist;
                }
              }
            }
          }

          if (bestOverlap <= 0) continue;

          const totalW = Math.max(0.1, a.weight + b.weight);
          const shareA = a.isRemote ? 0 : b.isRemote ? 1 : b.weight / totalW;
          const shareB = b.isRemote ? 0 : a.isRemote ? 1 : a.weight / totalW;

          // Push karts fully apart with zero tunneling or overlapping
          const push = bestOverlap + 0.015;
          a.position.x -= bestNx * push * shareA;
          a.position.z -= bestNz * push * shareA;
          b.position.x += bestNx * push * shareB;
          b.position.z += bestNz * push * shareB;

          if (isActiveRace && iter === 0) {
            const relVx = (b.isRemote ? 0 : b.vx) - (a.isRemote ? 0 : a.vx);
            const relVz = (b.isRemote ? 0 : b.vz) - (a.isRemote ? 0 : a.vz);
            const relVn = relVx * bestNx + relVz * bestNz;
            if (relVn < 0) {
              // Firm arcade weight-aware bumper impulse + tactile heading nudge & body roll!
              const impactMag = -relVn;
              const impulse = Math.min(18.0, Math.max(4.4, impactMag * 1.15));
              const yawKick = THREE.MathUtils.clamp(impactMag * 0.0085, 0.04, 0.13);
              if (!a.isRemote) {
                a.vx = THREE.MathUtils.clamp(a.vx - bestNx * impulse * shareA, -60, 60);
                a.vz = THREE.MathUtils.clamp(a.vz - bestNz * impulse * shareA, -60, 60);
                const aRightX = Math.cos(a.heading);
                const aRightZ = -Math.sin(a.heading);
                const sideSignA = Math.sign(bestNx * aRightX + bestNz * aRightZ) || 1;
                a.heading += sideSignA * yawKick * shareA;
                a.bumpRoll = THREE.MathUtils.clamp(a.bumpRoll - sideSignA * 0.24 * shareA, -0.32, 0.32);
              }
              if (!b.isRemote) {
                b.vx = THREE.MathUtils.clamp(b.vx + bestNx * impulse * shareB, -60, 60);
                b.vz = THREE.MathUtils.clamp(b.vz + bestNz * impulse * shareB, -60, 60);
                const bRightX = Math.cos(b.heading);
                const bRightZ = -Math.sin(b.heading);
                const sideSignB = Math.sign(bestNx * bRightX + bestNz * bRightZ) || 1;
                b.heading -= sideSignB * yawKick * shareB;
                b.bumpRoll = THREE.MathUtils.clamp(b.bumpRoll + sideSignB * 0.24 * shareB, -0.32, 0.32);
              }
            }
            if (fxCount < this.fxPairA.length) {
              this.fxPairA[fxCount] = i;
              this.fxPairB[fxCount] = j;
              fxCount++;
            }
          }
        }
      }

      // Clamp back inside track barriers after each solver iteration
      for (let i = 0; i < this.racers.length; i++) {
        const r = this.racers[i];
        if (!r.isRemote && r.respawnTimer <= 0) {
          this.clampRacerInsideTrack(r);
          r.speed = r.vx * Math.sin(r.heading) + r.vz * Math.cos(r.heading);
          r.rig.root.position.copy(r.position);
        }
      }
    }

    // Trigger collision FX once per contacting pair per tick (zero heap allocations)
    for (let p = 0; p < fxCount; p++) {
      const a = this.racers[this.fxPairA[p]];
      const b = this.racers[this.fxPairB[p]];
      if (a.hitCooldown > 0 && b.hitCooldown > 0) continue;

      const relSpeed = Math.hypot((b.vx || 0) - (a.vx || 0), (b.vz || 0) - (a.vz || 0));
      const impactIntensity = THREE.MathUtils.clamp(0.45 + relSpeed / 26, 0.45, 1.0);

      if (!a.isRemote && a.hitCooldown <= 0) {
        a.suspVel = THREE.MathUtils.clamp(a.suspVel - 2.6 * impactIntensity, -5.5, 5.5);
        a.hitCooldown = 0.22;
      }
      if (!b.isRemote && b.hitCooldown <= 0) {
        b.suspVel = THREE.MathUtils.clamp(b.suspVel - 2.6 * impactIntensity, -5.5, 5.5);
        b.hitCooldown = 0.22;
      }

      if (a.isPlayer || b.isPlayer) {
        this.sound.playCollision(0.62 + impactIntensity * 0.38);
        this.rumble(0.4 + impactIntensity * 0.35, 0.3 + impactIntensity * 0.3, 130);
        this.cameraShake = Math.max(this.cameraShake, 0.18 + impactIntensity * 0.14);
      }

      const mx = (a.position.x + b.position.x) * 0.5;
      const my = Math.max(a.position.y, b.position.y) + 0.88;
      const mz = (a.position.z + b.position.z) * 0.5;
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + Math.random() * 0.35;
        const spd = 6.5 + Math.random() * 7.5;
        this.spawnSpark(
          mx,
          my,
          mz,
          Math.cos(ang) * spd,
          2.8 + Math.random() * 4.2,
          Math.sin(ang) * spd,
          k % 2 === 0 ? 0xfef08a : 0xfb923c,
          0.26 + Math.random() * 0.12,
          1.25,
          0.88,
          -16
        );
      }
    }
  }

  /**
   * Coloca os karts no pódio na mesma ordem mostrada na tela. Roda uma única vez, depois que TODOS
   * os corredores deram o último passo de física do quadro da chegada: assim nenhum bot sai do
   * degrau e a ordem já inclui quem cruzou a linha neste mesmo quadro.
   */
  private stageVictoryPodiumKarts(): void {
    const pf = this.track.podiumFocus;
    const cosY = Math.cos(pf.yaw);
    const sinY = Math.sin(pf.yaw);
    this.podiumRacers = this.computeStandings()
      .map((s) => this.racers.find((r) => r.id === s.id))
      .filter((r): r is RacerState => r !== undefined);
    this.clearActiveItemEntities();

    for (let i = 0; i < this.podiumRacers.length; i++) {
      const r = this.podiumRacers[i];
      const step = PODIUM_STEPS[i];
      const lx = step ? step.x : PODIUM_FOURTH_SPOT.x;
      const lz = step ? 0.1 : PODIUM_FOURTH_SPOT.z;
      const y = step ? step.topY : PODIUM_FOURTH_SPOT.y;

      r.position.set(pf.x + lx * cosY + lz * sinY, y, pf.z - lx * sinY + lz * cosY);
      // Todos convergem de leve para a câmera, que fica à esquerda do eixo do pódio
      r.heading = pf.yaw - 0.1 - lx * 0.035;
      r.vx = 0;
      r.vz = 0;
      r.vy = 0;
      r.speed = 0;
      r.airborne = false;
      r.driftDir = 0;
      r.driftTier = 0;
      r.oilSpinTimer = 0;
      r.nitroActive = false;
      r.boostTimer = 0;
      r.respawnTimer = 0;
      r.invulnTimer = 0;
      r.celebrationTimer = 999;

      r.rig.root.visible = true;
      r.rig.root.position.copy(r.position);
      r.rig.root.rotation.set(0, r.heading, 0);
      r.rig.bodyPivot.position.set(0, 0, 0);
      r.rig.bodyPivot.rotation.set(0, 0, 0);
      r.rig.bodyPivot.scale.set(1, 1, 1);
      // A física não roda mais nesta fase: apaga efeitos que ficariam congelados no kart
      r.rig.contactShadow.position.y = 0.06;
      r.rig.contactShadow.scale.setScalar(1);
      for (const flame of r.rig.nitroFlames) flame.visible = false;
      for (const disc of r.rig.wheelBlurDiscs) disc.visible = false;
      for (const pivot of r.rig.frontSteerPivots) pivot.rotation.y = 0;
      r.driftPulseTimer = 0;
      r.rig.driftVfx.starLeft.visible = false;
      r.rig.driftVfx.starRight.visible = false;
      r.rig.driftVfx.pulseRing.visible = false;
      r.shieldTimer = 0;
      if (r.shieldMesh) r.shieldMesh.visible = false;
    }
  }

  private updateVictoryPodiumShowcase(dt: number): void {
    this.victoryElapsed += dt;
    for (let i = 0; i < this.podiumRacers.length; i++) {
      const r = this.podiumRacers[i];
      r.rig.root.visible = true;
      // Joyful winner bounce (strongest on 1st place!)
      const bounceAmp = i === 0 ? 0.085 : i < 3 ? 0.05 : 0.03;
      const bounceFreq = i === 0 ? 6.2 : 5.0;
      const hop = Math.abs(Math.sin(this.animTime * bounceFreq + i * 1.1)) * bounceAmp;
      r.rig.bodyPivot.position.y = hop;
      r.rig.bodyPivot.rotation.z = Math.sin(this.animTime * 3.2 + i) * 0.032;
      r.rig.bodyPivot.rotation.x = -hop * 0.38;

      if (r.rig.catDriverRig) {
        _catAnimInput.steerAngle = Math.sin(this.animTime * 1.45 + i * 0.9) * 0.14;
        _catAnimInput.driftDir = 0;
        _catAnimInput.driftTier = 0;
        _catAnimInput.forwardVel = 0;
        _catAnimInput.speedNorm = 0;
        _catAnimInput.accelerating = false;
        _catAnimInput.braking = false;
        _catAnimInput.boostActive = i === 0;
        _catAnimInput.nitroActive = false;
        _catAnimInput.airborne = false;
        _catAnimInput.vy = 0;
        _catAnimInput.suspVel = 0;
        _catAnimInput.oilSpinning = false;
        _catAnimInput.roughSurface = false;
        _catAnimInput.celebration = 1.0;
        _catAnimInput.animTime = this.animTime + i * 0.7;
        updateCatDriverAnimation(r.rig.catDriverRig, _catAnimInput, dt);
      }
    }
  }

  private handlePlayerFinish(player: RacerState): void {
    this.phase = 'finished';
    this.nitroToggled = false;
    this.orbitAngle = 0;
    this.victoryElapsed = 0;
    this.fireworkBurstTimer = 0.22;
    this.fireworkSoundCooldown = 0;
    this.sound.setMusicPlaying(false);
    this.sound.playFinishFanfare();

    const standings = this.computeStandings();
    const playerPlace = standings.find((s) => s.isPlayer)?.position ?? 1;
    this.raceSummary = evaluateRaceSummary({
      position: playerPlace,
      lapSplits: player.lapSplits,
      rocketStartHit: this.raceTelemetry.rocketStartHit,
      airTricks: this.raceTelemetry.airTricks,
      slipstreams: this.raceTelemetry.slipstreams,
      itemHits: this.raceTelemetry.itemHits,
      shieldBlocks: this.raceTelemetry.shieldBlocks,
      driftTurbos: this.raceTelemetry.driftTurbos,
      hardHits: this.raceTelemetry.hardHits,
    });
    // Os karts sobem ao pódio em stageVictoryPodiumKarts(), no fim deste mesmo quadro
    this.podiumRacers = [];
    this.glbSceneryProps?.setVictoryMode?.(true);

    const pf = this.track.podiumFocus;
    const cosY = Math.cos(pf.yaw);
    const sinY = Math.sin(pf.yaw);

    // Grand opening fireworks salvo framing the podium cleanly behind it!
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      pf.x + lx * cosY + lz * sinY,
      pf.y + ly,
      pf.z - lx * sinY + lz * cosY,
    ];
    const [b1x, b1y, b1z] = toWorld(-13, 23, -6);
    const [b2x, b2y, b2z] = toWorld(13, 25, -7);
    const [b3x, b3y, b3z] = toWorld(0, 29, -9);
    this.spawnFireworkBurst(b1x, b1y, b1z, 0xfacc15, 0x38bdf8, 0);
    this.spawnFireworkBurst(b2x, b2y, b2z, 0xfb7185, 0xfef08a, 2);
    this.spawnFireworkBurst(b3x, b3y, b3z, 0xffe066, 0xffffff, 1);
    this.launchFireworkRocket();
    this.launchFireworkRocket();

    if (player.bestLap !== null && (this.records.bestLap === null || player.bestLap < this.records.bestLap)) {
      this.records.bestLap = player.bestLap;
    }
    if (player.finishTime !== null && (this.records.bestRace === null || player.finishTime < this.records.bestRace)) {
      this.records.bestRace = player.finishTime;
    }
    if (playerPlace === 1) {
      this.records.winsByPilot[this.selectedPilotId] += 1;
    }
    saveRecords(this.records, this.trackId);
    this.emitHud(true);
  }

  private computeStandings(): RaceStanding[] {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? 0) - (b.finishTime ?? 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const leaderProgress = sorted[0]?.totalProgress ?? 0;
    return sorted.map((r, i) => {
      const rank = i + 1;
      if (this.phase === 'racing' && rank < r.lastRank) {
        r.celebrationTimer = Math.max(r.celebrationTimer, 0.9);
      }
      r.lastRank = rank;
      const gapMeters =
        i === 0 || r.finished
          ? 0
          : Math.max(0, Math.round((leaderProgress - r.totalProgress) * this.track.totalLength));
      return {
        id: r.id,
        name: r.name,
        number: r.number,
        color: r.color,
        position: rank,
        gapMeters,
        isPlayer: r.isPlayer,
        finished: r.finished,
        finishTime: r.finishTime,
        bestLap: r.bestLap,
      };
    });
  }

  /**
   * Cena final: pódio → close na taça → volta ao pódio, onde fica. A câmera é função direta de
   * victoryElapsed (sem amortecimento), então o movimento é idêntico em qualquer FPS. A distância
   * é calculada para o assunto caber na faixa livre entre os painéis da interface.
   */
  private updateVictoryCamera(): void {
    const t = this.victoryElapsed;
    const pf = this.track.podiumFocus;
    const stand = this.track.trophyStand;
    const aspect = this.camera.aspect;
    const portrait = aspect < 0.85 ? Math.min(1, (0.85 - aspect) / 0.35) : 0;
    const shortScreen = this.renderer.domElement.height / this.renderer.getPixelRatio() < 480;

    // Faixa livre da tela: fração da altura e centro (0 = topo)
    const freeBand = shortScreen ? 0.42 : portrait > 0 ? 0.54 : 0.6;
    const freeCenter = shortScreen ? 0.36 : portrait > 0 ? 0.37 : 0.43;

    const toTrophy =
      THREE.MathUtils.smootherstep(t, VICTORY_PODIUM_SEC, VICTORY_TROPHY_IN_SEC) *
      (1 - THREE.MathUtils.smootherstep(t, VICTORY_TROPHY_OUT_SEC, VICTORY_END_SEC));

    // Plano 1: os três degraus e o 4º colocado ao lado
    const podFov = 40 + portrait * 14;
    const podTan = Math.tan(THREE.MathUtils.degToRad(podFov) * 0.5);
    const podHalfW = portrait > 0 ? 8.1 : 8.7;
    const podCenterLx = 1.5;
    const podCenterY = 3.7;
    const intro = 1 - Math.min(1, t / 2.8);
    const podDist =
      (Math.max(podHalfW / (podTan * aspect), 3.5 / (podTan * freeBand)) + 2) * (1 + intro * intro * intro * 0.18);
    const podYaw = pf.yaw - 0.24 + Math.sin(t * 0.26) * 0.11;
    const podX = pf.x + podCenterLx * Math.cos(pf.yaw);
    const podZ = pf.z - podCenterLx * Math.sin(pf.yaw);
    _vec3A.set(podX + Math.sin(podYaw) * podDist, podCenterY + 2.2, podZ + Math.cos(podYaw) * podDist);
    _vec3B.set(podX, podCenterY - (0.5 - freeCenter) * 2 * podDist * podTan, podZ);

    // Plano 2: taça inteira com o pedestal e, em seguida, close só na taça. O close corta acima da
    // altura do pódio, então karts e degraus ficam fora do quadro
    const push = THREE.MathUtils.smootherstep(t, VICTORY_PODIUM_SEC + 1.2, VICTORY_CLOSEUP_SEC);
    const cupFov = 38 + portrait * 10;
    const cupTan = Math.tan(THREE.MathUtils.degToRad(cupFov) * 0.5);
    const fullH = TROPHY_STAND_TOP_Y + TROPHY_HEIGHT;
    const cupHalfH = THREE.MathUtils.lerp(fullH * 0.5, TROPHY_HEIGHT * 0.35, push);
    const cupCenterY = fullH - cupHalfH;
    const cupDist = Math.max(4.6 / (cupTan * aspect), cupHalfH / (cupTan * freeBand)) + 1;
    const cupYaw = pf.yaw - 0.42 + push * 0.2;
    const cupX = stand.x + Math.sin(cupYaw) * cupDist;
    const cupZ = stand.z + Math.cos(cupYaw) * cupDist;

    this.camPos.set(
      THREE.MathUtils.lerp(_vec3A.x, cupX, toTrophy),
      THREE.MathUtils.lerp(_vec3A.y, 6.5, toTrophy),
      THREE.MathUtils.lerp(_vec3A.z, cupZ, toTrophy)
    );
    this.camLook.set(
      THREE.MathUtils.lerp(_vec3B.x, stand.x, toTrophy),
      THREE.MathUtils.lerp(_vec3B.y, cupCenterY - (0.5 - freeCenter) * 2 * cupDist * cupTan, toTrophy),
      THREE.MathUtils.lerp(_vec3B.z, stand.z, toTrophy)
    );

    const fov = THREE.MathUtils.lerp(podFov, cupFov, toTrophy);
    if (Math.abs(fov - this.lastAppliedFov) > 0.001) {
      this.camera.fov = fov;
      this.lastAppliedFov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateCamera(dt: number): void {
    const player = this.racers[this.playerIndex];
    if (!player) return;

    if (this.phase === 'select') {
      // Medium-distance elevated 360° turntable orbit showing the full kart plus the starting straight & trophy
      this.orbitAngle += dt * 0.2;
      const portraitExtra = this.camera.aspect < 0.85 ? Math.min(1, (0.85 - this.camera.aspect) / 0.35) : 0;
      const selectDistMult =
        this.cameraDistance === 'close' ? 0.88 : this.cameraDistance === 'far' ? 1.15 : 1.0;
      const radius = (8.2 + portraitExtra * 2.4) * selectDistMult;
      _vec3A.set(
        player.position.x + Math.sin(this.orbitAngle) * radius,
        player.position.y + (3.45 + portraitExtra * 0.6) * (0.94 + (selectDistMult - 1) * 0.5) + Math.sin(this.animTime * 0.6) * 0.08,
        player.position.z + Math.cos(this.orbitAngle) * radius
      );
      _vec3B.set(player.position.x, player.position.y + (0.55 - portraitExtra * 0.35), player.position.z);
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _vec3A.x, 4.0, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _vec3A.y, 4.0, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _vec3A.z, 4.0, dt);
      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _vec3B.x, 5.0, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _vec3B.y, 5.0, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _vec3B.z, 5.0, dt);
      const targetSelectFov = 50 + portraitExtra * 6;
      const nextFov = THREE.MathUtils.damp(this.camera.fov, targetSelectFov, 4.0, dt);
      if (Math.abs(nextFov - this.lastAppliedFov) > 0.04) {
        this.camera.fov = nextFov;
        this.lastAppliedFov = nextFov;
        this.camera.updateProjectionMatrix();
      }
    } else if (this.phase === 'finished') {
      this.updateVictoryCamera();
    } else {
      // BALANCED SMART CHASE CAMERA:
      // Smoothly lags behind heading during drifts (shows kart sideways kicking sparks!)
      // and adapts height/distance inside the cat mouth tunnel & on the spiral tower.
      const sample = this.track.getSampleAtS(player.trackS);
      const fwdDotVel = player.vx * Math.sin(player.heading) + player.vz * Math.cos(player.heading);
      let targetYaw = player.heading;
      // Only bias chase camera toward velocity vector while moving forward & clamp max angle
      // so collision knockbacks or reversing never whip the camera 180° into a wall or the giant cat!
      if (fwdDotVel > 6) {
        const velYaw = Math.atan2(player.vx, player.vz);
        let diff = velYaw - player.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const clampedDiff = THREE.MathUtils.clamp(diff, -0.45, 0.45);
        targetYaw = player.heading + clampedDiff * 0.55;
      }

      // Shortest-angle firm & fluid camera yaw (zero sluggish lag in corners!)
      let yawDelta = targetYaw - this.camYawSmoothed;
      while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
      while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
      this.camYawSmoothed += yawDelta * (1 - Math.exp(-10.5 * dt));

      const camFwdX = Math.sin(this.camYawSmoothed);
      const camFwdZ = Math.cos(this.camYawSmoothed);

      // Balanced distance & height with automatic cat-tunnel ceiling & spiral clearance
      const lookingBack =
        (this.keys.has('KeyV') || this.gamepadLookBack) && !this.paused && player.respawnTimer <= 0;
      if (lookingBack) {
        const frontDist = sample.isTunnel ? 6.8 : sample.isSpiral ? 8.8 : 8.4;
        const rearH = sample.isTunnel ? 3.2 : sample.isSpiral ? 4.85 : 4.15;
        const fwdX = Math.sin(player.heading);
        const fwdZ = Math.cos(player.heading);
        _vec3A.set(
          player.position.x + fwdX * frontDist,
          player.position.y + rearH,
          player.position.z + fwdZ * frontDist
        );
        _vec3B.set(
          player.position.x - fwdX * 14,
          player.position.y + (sample.isTunnel ? 1.6 : 1.9),
          player.position.z - fwdZ * 14
        );
        // Instant mirror snap so looking back never whips sideways
        this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _vec3A.x, 34, dt);
        this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _vec3A.y, 30, dt);
        this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _vec3A.z, 34, dt);
        this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _vec3B.x, 36, dt);
        this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _vec3B.y, 32, dt);
        this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _vec3B.z, 36, dt);
      } else {
        const camDistMult =
          this.cameraDistance === 'close' ? 0.84 : this.cameraDistance === 'far' ? 1.2 : 1.0;
        const camHeightOffset =
          this.cameraDistance === 'close' ? -0.35 : this.cameraDistance === 'far' ? 0.55 : 0;
        const baseBackDist = sample.isTunnel
          ? 8.2
          : sample.isSpiral
            ? 10.6
            : player.nitroActive || player.boostTimer > 0
              ? 10.8
              : 9.4;
        const backDist = baseBackDist * (sample.isTunnel ? Math.min(camDistMult, 1.08) : camDistMult);
        const baseHeight = sample.isTunnel ? 3.25 : sample.isSpiral ? 5.15 : player.airborne ? 5.4 : 4.35;
        const height = sample.isTunnel
          ? Math.min(3.45, Math.max(2.9, baseHeight + camHeightOffset * 0.45))
          : baseHeight + camHeightOffset;

        _vec3A.set(
          player.position.x - camFwdX * backDist,
          player.position.y + height,
          player.position.z - camFwdZ * backDist
        );

        // Subtle curve look-ahead so upcoming apexes, mouth entrance & ramps read clearly!
        const lookX = camFwdX * 8.5 + sample.tangent.x * 4.5;
        const lookZ = camFwdZ * 8.5 + sample.tangent.z * 4.5;
        _vec3B.set(player.position.x + lookX, player.position.y + (sample.isTunnel ? 1.65 : 1.95), player.position.z + lookZ);

        const posDamp = player.respawnTimer > 0 ? 14.0 : 13.5;
        this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _vec3A.x, posDamp, dt);
        this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _vec3A.y, 10.0, dt);
        this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _vec3A.z, posDamp, dt);

        this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _vec3B.x, 17.5, dt);
        this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _vec3B.y, 13.0, dt);
        this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _vec3B.z, 17.5, dt);
      }

      const isBoosted = player.boostTimer > 0;
      const portraitFovBonus =
        this.camera.aspect < 0.85 ? THREE.MathUtils.clamp((0.85 - this.camera.aspect) * 28, 0, 11) : 0;
      const camFovOffset = this.cameraDistance === 'close' ? -2 : this.cameraDistance === 'far' ? 4 : 0;
      const targetFov =
        61 +
        camFovOffset +
        portraitFovBonus +
        Math.min(15, Math.max(0, player.speed - 16) * 0.42) +
        (player.nitroActive ? 8 : 0) +
        (isBoosted ? 5 : 0);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10.5, dt);
      if (Math.abs(this.camera.fov - this.lastAppliedFov) > 0.04) {
        this.lastAppliedFov = this.camera.fov;
        this.camera.updateProjectionMatrix();
      }
    }

    this.cameraShake = THREE.MathUtils.clamp(this.cameraShake - dt * 1.45, 0, 0.42);
    const sx = (Math.random() - 0.5) * this.cameraShake;
    const sy = (Math.random() - 0.5) * this.cameraShake;

    if (!Number.isFinite(this.camPos.x) || !Number.isFinite(this.camPos.y) || !Number.isFinite(this.camPos.z)) {
      this.camPos.set(player.position.x, player.position.y + 4.5, player.position.z - 9.5);
    }
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);

    const targetBank = this.phase === 'racing' && !this.keys.has('KeyV') ? -player.driftSlipVisual * 0.095 : 0;
    this.camBankSmoothed = THREE.MathUtils.damp(this.camBankSmoothed, targetBank, 7, dt);
    this.camera.rotation.z += this.camBankSmoothed;

    // Snap directional shadow target to 2m grid to eliminate shadow edge shimmer/flicker!
    // Na cena final o alvo é fixo entre o pódio e a taça, qualquer que seja o lugar do jogador
    const atPodium = this.phase === 'finished';
    const snapX = Math.round((atPodium ? this.track.podiumFocus.x - 6 : player.position.x) * 0.5) * 2;
    const snapY = Math.round((atPodium ? 2 : player.position.y) * 0.5) * 2;
    const snapZ = Math.round((atPodium ? this.track.podiumFocus.z : player.position.z) * 0.5) * 2;
    const sunSide = this.trackId === 'deserto' ? DESERT_SUN_OFFSET : VALE_SUN_OFFSET;
    this.sunLight.position.set(snapX + sunSide.x, snapY + sunSide.y, snapZ + sunSide.z);
    this.sunLight.target.position.set(snapX, snapY, snapZ);
  }

  private updateSceneryAnimations(dt: number): void {
    this.track.animatedWaterTex.offset.y -= dt * 0.42;
    this.track.animatedBoostTex.offset.y += dt * 1.4;
    this.track.pawBoostSystem.update(this.animTime);

    if (this.track.animatedTail) {
      this.track.animatedTail.rotation.z = Math.sin(this.animTime * 1.8) * 0.2;
    }

    if (this.track.animatedYarn) {
      this.track.animatedYarn.rotation.z = Math.sin(this.animTime * 2.4) * 0.18;
    }

    for (let i = 0; i < this.track.animatedFlags.length; i++) {
      this.track.animatedFlags[i].rotation.y = Math.sin(this.animTime * 4.5 + i) * 0.18;
    }

    if (this.skyUniforms) {
      this.skyUniforms.uTime.value = this.animTime;
    }

    if (this.glbSceneryProps) {
      const player = this.racers[this.playerIndex];
      const focusX = player ? player.position.x : this.camera.position.x;
      const focusZ = player ? player.position.z : this.camera.position.z;
      this.glbSceneryProps.update(dt, this.animTime, focusX, focusZ);
    }

    // Spin & bob collectible Nitro pickups and tick respawn timers
    for (let i = 0; i < this.track.nitroPickups.length; i++) {
      const pk = this.track.nitroPickups[i];
      if (pk.respawnTimer > 0) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          pk.respawnTimer = 0;
          pk.mesh.visible = true;
        }
        continue;
      }
      pk.mesh.rotation.y += dt * 2.4;
      pk.mesh.position.y = pk.position.y + Math.sin(this.animTime * 3.4 + i) * 0.28;
    }

    this.updateTrackEvents(dt);
    this.updateWeatherEffects(dt);
  }

  private pickRandomWeather(roll = Math.random()): WeatherKind {
    const options: WeatherKind[] =
      this.trackId === 'deserto' ? ['day', 'day', 'night'] : ['day', 'night', 'rain', 'snow'];
    return options[Math.floor(roll * options.length)];
  }

  private initWeatherEffects(): void {
    // 1. Slanted rain streaks (LineSegments) following camera/player
    const leanWeather = this.isSoftwareGl || this.isMobileOrTablet;
    const rainCount = leanWeather ? 420 : 1300;
    const rainPos = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const x = (Math.random() - 0.5) * 68;
      const y = Math.random() * 34;
      const z = (Math.random() - 0.5) * 68;
      const idx = i * 6;
      rainPos[idx] = x;
      rainPos[idx + 1] = y;
      rainPos[idx + 2] = z;
      rainPos[idx + 3] = x + 0.16;
      rainPos[idx + 4] = y - 1.55;
      rainPos[idx + 5] = z + 0.08;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    // Cada gota: cabeça clara e cauda que desaparece
    const rainColors = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) rainColors.set([0.04, 0.06, 0.09, 0.55, 0.68, 0.82], i * 6);
    rainGeo.setAttribute('color', new THREE.BufferAttribute(rainColors, 3));
    const rainMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainPositions = rainPos;
    this.scene.add(this.rainLines);

    // 2. Soft drifting snowflakes (Points) following camera/player
    const snowCount = leanWeather ? 420 : 1200;
    const snowPos = new Float32Array(snowCount * 3);
    const snowSeeds = new Float32Array(snowCount * 2);
    for (let i = 0; i < snowCount; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 66;
      snowPos[i * 3 + 1] = Math.random() * 32;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 66;
      snowSeeds[i * 2] = Math.random() * Math.PI * 2;
      snowSeeds[i * 2 + 1] = 0.75 + Math.random() * 0.65;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf8fbff,
      size: 0.34,
      map: createSoftDot(),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.snowPositions = snowPos;
    this.snowSeeds = snowSeeds;
    this.scene.add(this.snowPoints);
  }

  private applyWeather(kind: WeatherKind): void {
    this.weather = kind;
    const golden = this.trackId === 'deserto' && kind === 'day';
    const isNight = kind === 'night';
    const isRain = kind === 'rain';
    const isSnow = kind === 'snow';

    if (this.skyUniforms) {
      this.skyUniforms.uGolden.value = golden ? 1 : 0;
      this.skyUniforms.uNightFactor.value = isNight ? 1.0 : 0.0;
      this.skyUniforms.uOvercastFactor.value = isRain ? 0.88 : isSnow ? 0.65 : 0.0;
      if (this.cloudCubes) {
        this.skyUniforms.uClouds.value = (isRain || isSnow ? this.cloudCubes.overcast : this.cloudCubes.fair).texture;
      }
    }

    const setBgAndFog = (bgHex: number, fogHex: number, fogDensity: number) => {
      this.baseFogColor.setHex(fogHex);
      this.baseFogDensity = fogDensity;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(bgHex);
      } else {
        this.scene.background = new THREE.Color(bgHex);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(fogHex);
        this.scene.fog.density = fogDensity;
      } else {
        this.scene.fog = new THREE.FogExp2(fogHex, fogDensity);
      }
    };

    if (isNight) {
      setBgAndFog(0x0b132b, 0x132042, 0.0024);
      this.hemiLight.color.setHex(0x6b88d8);
      this.hemiLight.groundColor.setHex(0x172030);
      this.weatherBaseHemiIntensity = 0.76;
      this.sunLight.color.setHex(0xa8c4ff);
      this.weatherBaseSunIntensity = 0.96;
      this.rimLight.color.setHex(0xffb76b);
      this.rimLight.intensity = 0.42;
      this.weatherBaseExposure = 1.06;
    } else if (isRain) {
      setBgAndFog(0x7c8ea4, 0x8899ad, 0.0029);
      this.hemiLight.color.setHex(0x9cb1c9);
      this.hemiLight.groundColor.setHex(0x2c3c34);
      this.weatherBaseHemiIntensity = 1.05;
      this.sunLight.color.setHex(0xd4e2f2);
      this.weatherBaseSunIntensity = 1.42;
      this.rimLight.color.setHex(0x8eaac7);
      this.rimLight.intensity = 0.48;
      this.weatherBaseExposure = 1.04;
    } else if (isSnow) {
      setBgAndFog(0xcbd9ea, 0xd9e6f4, 0.0027);
      this.hemiLight.color.setHex(0xe8f1fc);
      this.hemiLight.groundColor.setHex(0x9aaec2);
      this.weatherBaseHemiIntensity = 1.36;
      this.sunLight.color.setHex(0xf2f7ff);
      this.weatherBaseSunIntensity = 1.9;
      this.rimLight.color.setHex(0xb8d4f0);
      this.rimLight.intensity = 0.52;
      this.weatherBaseExposure = 1.08;
    } else if (golden) {
      setBgAndFog(0xf3cf9a, 0xf0c48a, 0.0019);
      this.hemiLight.color.setHex(0xf6e2c6);
      this.hemiLight.groundColor.setHex(0x9a6c3e);
      this.weatherBaseHemiIntensity = 1.12;
      this.sunLight.color.setHex(0xffd49a);
      this.weatherBaseSunIntensity = 3.05;
      this.rimLight.color.setHex(0xffb878);
      this.rimLight.intensity = 0.5;
      this.weatherBaseExposure = 1.05;
    } else {
      setBgAndFog(0x87c7f8, 0xbfe2fc, 0.00165);
      this.hemiLight.color.setHex(0xdde5ee);
      this.hemiLight.groundColor.setHex(0x6b685c);
      this.weatherBaseHemiIntensity = 1.32;
      this.sunLight.color.setHex(0xfff5e0);
      this.weatherBaseSunIntensity = 2.65;
      this.rimLight.color.setHex(0x8cc8ff);
      this.rimLight.intensity = 0.62;
      this.weatherBaseExposure = 1.1;
    }

    this.applyBrightness();

    // Dynamic wet asphalt sheen during rain vs dry matte asphalt
    if (this.track.asphaltMaterial) {
      this.track.asphaltMaterial.roughness = isRain ? 0.42 : 1.0;
      this.track.asphaltMaterial.metalness = isRain ? 0.24 : 0.08;
      this.track.asphaltMaterial.needsUpdate = true;
    }

    this.cinema?.setWeather(kind);
    this.refreshSkyEnvironment();

    // Illuminated modern dual-LED trackside poles in Night and Snow modes (off in Day/Rain)
    this.track.nightLampGroup.visible = isNight || isSnow;

    if (this.rainLines) this.rainLines.visible = isRain;
    if (this.snowPoints) this.snowPoints.visible = isSnow;
    this.applyPerformanceBudget();
  }

  /** Liga/desliga os efeitos de cinema conforme o perfil de desempenho atual. */
  private syncCinema(): void {
    const tier = this.perfBudget.tier;
    const wanted = tier !== 'light' && (!this.isSoftwareGl || this.watchdog.isForced());
    if (wanted) {
      if (!this.cinema) {
        this.cinema = new CinematicPipeline(this.renderer);
        this.cinema.setWeather(this.weather);
      }
      this.cinema.setTier(tier);
    } else if (this.cinema) {
      this.cinema.dispose();
      this.cinema = null;
    }
    if (this.skyUniforms) this.skyUniforms.uLinearOut.value = wanted ? 1 : 0;
    this.sparkMat.color.setScalar(wanted ? 2.4 : 1);
  }

  /** Gera o mapa de ambiente HDR a partir do céu do clima atual (reflexos e luz indireta). */
  private bakeClouds(): void {
    this.cloudCubes?.fair.dispose();
    this.cloudCubes?.overcast.dispose();
    const size = this.isSoftwareGl ? 256 : this.isMobileOrTablet ? 512 : 1024;
    this.cloudCubes = {
      fair: bakeCloudCube(this.renderer, this.sunDirection, 0, size),
      overcast: bakeCloudCube(this.renderer, this.sunDirection, 1, size),
    };
    this.skyUniforms.uClouds.value = this.cloudCubes.fair.texture;
  }

  private refreshSkyEnvironment(): void {
    if (!this.skyDome || !this.skyUniforms || this.perfBudget.tier === 'light' || this.contextLost) return;
    let target = this.skyEnvByWeather.get(this.weather);
    if (!target) {
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(this.skyDome.geometry, this.skyDome.material));
      const previous = this.skyUniforms.uLinearOut.value;
      this.skyUniforms.uLinearOut.value = 1;
      this.skyUniforms.uEnvPass.value = 1;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      target = pmrem.fromScene(envScene, 0.03, 1, 900);
      pmrem.dispose();
      this.skyUniforms.uLinearOut.value = previous;
      this.skyUniforms.uEnvPass.value = 0;
      this.skyEnvByWeather.set(this.weather, target);
    }
    this.scene.environment = target.texture;
    this.scene.environmentIntensity = this.weather === 'night' ? 1.4 : 0.6;
  }

  private drawFrame(dt: number): void {
    const player = this.racers[this.playerIndex];
    if (this.wetRoad && player) {
      const wet =
        this.weather === 'rain' &&
        this.perfBudget.tier === 'high' &&
        !this.isMobileOrTablet &&
        this.phase !== 'finished' &&
        !player.airborne;
      const groundY = this.track.getSampleAtS(player.trackS).point.y;
      this.wetRoad.update(this.renderer, this.scene, this.camera, groundY, wet);
    }
    if (!this.cinema) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const moving = this.phase === 'racing' && !this.paused && player;
    this.cinema.render(
      this.scene,
      this.camera,
      this.weather === 'night' ? this.moonDirection : this.sunDirection,
      moving ? Math.abs(player.speed) / player.topSpeed : 0,
      dt,
      this.animTime,
      this.renderer.toneMappingExposure
    );
  }

  private updateWeatherEffects(dt: number): void {
    const anchor = this.racers[this.playerIndex]?.position ?? this.camera.position;

    if (this.weather === 'rain' && this.rainLines && this.rainPositions) {
      const pos = this.rainPositions;
      const count = pos.length / 6;
      const fall = 46 * dt;
      for (let i = 0; i < count; i++) {
        const idx = i * 6;
        let x = pos[idx] - anchor.x + 2.5 * dt;
        let y = pos[idx + 1] - anchor.y - fall;
        let z = pos[idx + 2] - anchor.z;
        if (x > 34) x -= 68;
        if (x < -34) x += 68;
        if (z > 34) z -= 68;
        if (z < -34) z += 68;
        if (y < -4) y += 36;
        const wx = anchor.x + x;
        const wy = anchor.y + y;
        const wz = anchor.z + z;
        pos[idx] = wx;
        pos[idx + 1] = wy;
        pos[idx + 2] = wz;
        pos[idx + 3] = wx + 0.16;
        pos[idx + 4] = wy - 1.55;
        pos[idx + 5] = wz + 0.08;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else if (this.weather === 'snow' && this.snowPoints && this.snowPositions && this.snowSeeds) {
      const pos = this.snowPositions;
      const seeds = this.snowSeeds;
      const count = pos.length / 3;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const phase = seeds[i * 2];
        const spd = seeds[i * 2 + 1];
        let x = pos[idx] - anchor.x + Math.sin(this.animTime * 1.15 + phase) * 2.4 * dt;
        let y = pos[idx + 1] - anchor.y - 4.8 * spd * dt;
        let z = pos[idx + 2] - anchor.z + Math.cos(this.animTime * 0.9 + phase) * 1.8 * dt;
        if (x > 33) x -= 66;
        if (x < -33) x += 66;
        if (z > 33) z -= 66;
        if (z < -33) z += 66;
        if (y < -3) y += 33;
        pos[idx] = anchor.x + x;
        pos[idx + 1] = anchor.y + y;
        pos[idx + 2] = anchor.z + z;
      }
      (this.snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const f = p.life / p.maxLife;
      p.vel.y += p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      // Cartoon puff curve: crisp pop-in to full volume, then smooth shrink to zero!
      const popIn = f < 0.18 ? 0.55 + (f / 0.18) * 0.45 : 1.0;
      const tail = f < 0.18 ? 0 : (f - 0.18) / 0.82;
      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, tail * tail) * popIn;
      _scaleVec.set(s, s * 0.92, s);
      _quat.identity();
      _mat4.compose(p.pos, _quat, _scaleVec);
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateSparks(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      anyChanged = true;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        _mat4.makeScale(0, 0, 0);
        this.sparkMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const f = sp.life / sp.maxLife;
      sp.vel.y += sp.gravity * dt;
      sp.pos.addScaledVector(sp.vel, dt);
      const speed = sp.vel.length();
      if (speed > 0.05) {
        _velDir.copy(sp.vel).multiplyScalar(1 / speed);
        _quat.setFromUnitVectors(_forwardZ, _velDir);
      } else {
        _quat.identity();
      }
      const fade = 1 - f;
      // Razor-sharp anime diamond spark needle stretched cleanly along travel direction
      const w = sp.widthScale * (0.22 + fade * 0.58);
      const len = sp.lengthScale * (1.8 + Math.min(3.4, speed * 0.22)) * fade;
      _scaleVec.set(w, w, Math.max(0.14, len));
      _mat4.compose(sp.pos, _quat, _scaleVec);
      this.sparkMesh.setMatrixAt(i, _mat4);
    }
    if (anyChanged) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private spawnYarnImpactDust(cx: number, cy: number, cz: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.2 + Math.random() * 5.8;
      this.spawnParticle(
        cx + Math.cos(ang) * 1.4,
        cy + 0.35,
        cz + Math.sin(ang) * 1.4,
        Math.cos(ang) * spd,
        2.2 + Math.random() * 3.8,
        Math.sin(ang) * spd,
        k % 3 === 0 ? 0xfb7185 : k % 3 === 1 ? 0xfde047 : 0xf1f5f9,
        0.42 + Math.random() * 0.2,
        1.15,
        0.2,
        -10
      );
    }
  }

  private updateGiantYarnBall(dt: number): void {
    if (!this.activeHazards.yarn) return; // desligados já ficaram parados e ocultos em applyTrackHazards
    if (this.phase !== 'racing') {
      if (this.giantYarns.some((y) => y.state !== 'idle')) this.resetGiantYarnBall();
      return;
    }

    const player = this.racers[this.playerIndex];
    if (!player) return;

    const totalLen = this.track.totalLength;
    const arcDist = (a: number, b: number) => {
      const d = Math.abs(a - b);
      return Math.min(d, totalLen - d);
    };

    for (let yi = 0; yi < this.giantYarns.length; yi++) {
      const y = this.giantYarns[yi];

      if (y.state === 'idle') {
        y.cooldown -= dt;
        if (y.cooldown > 0) continue;

        // Pick a dodgeable spot 44–62m ahead of the player on open solid track
        const aheadDist = 44 + Math.random() * 18;
        const candidateS = (player.trackS + aheadDist) % totalLen;
        const sample = this.track.getSampleAtS(candidateS);
        const prevS = this.track.getSampleAtS((candidateS - 10 + totalLen) % totalLen);
        const nextS = this.track.getSampleAtS((candidateS + 10) % totalLen);

        let nearBoostPad = false;
        for (let b = 0; b < this.track.boostPads.length; b++) {
          if (arcDist(candidateS, this.track.boostPads[b].s) < 24) {
            nearBoostPad = true;
            break;
          }
        }

        let nearOtherYarn = false;
        let otherSideSign = 0;
        for (let oi = 0; oi < this.giantYarns.length; oi++) {
          const other = this.giantYarns[oi];
          if (other === y || other.state === 'idle') continue;
          if (arcDist(candidateS, other.targetS) < 22) {
            nearOtherYarn = true;
            break;
          }
          otherSideSign = Math.sign(other.targetLat);
        }

        const isSafe =
          !nearBoostPad &&
          !nearOtherYarn &&
          !sample.isTunnel &&
          !sample.isSpiral &&
          !sample.isJumpGap &&
          !sample.isRamp &&
          !sample.isBridge &&
          !prevS.isTunnel &&
          !prevS.isJumpGap &&
          !nextS.isTunnel &&
          !nextS.isJumpGap;

        if (!isSafe) {
          y.cooldown = 0.65;
          continue;
        }

        // Offset left or right leaving wide open asphalt to steer around (alternate sides when 2 are active)
        const sideSign = otherSideSign !== 0 ? -otherSideSign : Math.random() < 0.5 ? -1 : 1;
        const maxOffset = Math.max(2.4, Math.min(4.8, sample.roadHalfWidth - YARN_RADIUS - 1.9));
        const lat = sideSign * (2.2 + Math.random() * Math.max(0.2, maxOffset - 2.2));

        y.targetS = candidateS;
        y.targetLat = lat;
        y.lateralOffset = 0;
        y.rollDir = sideSign;
        y.rightVec.copy(sample.right);
        y.upVec.copy(sample.up);
        y.basePos.copy(sample.point).addScaledVector(sample.right, lat);

        y.pos.copy(y.basePos);
        y.pos.y += 38;
        y.vy = 0;
        y.bounceCount = 0;
        y.scale = 1;
        y.timer = 0;
        y.state = 'falling';

        y.warningGroup.position.copy(y.basePos);
        _vec3B.set(0, 1, 0);
        _quat.setFromUnitVectors(_vec3B, sample.up);
        y.warningGroup.quaternion.copy(_quat);
        y.outerRing.visible = true;
        y.innerRing.visible = true;
        y.warningGroup.visible = true;

        y.ballGroup.position.copy(y.pos);
        y.ballGroup.scale.setScalar(1);
        y.ballGroup.visible = true;
        continue;
      }

      y.timer += dt;

      if (y.state === 'falling') {
        const fallDuration = 0.88;
        const t = Math.min(1, y.timer / fallDuration);
        const dropEase = t * t; // accelerating gravity fall
        const groundY = y.basePos.y + YARN_RADIUS;
        y.pos.set(
          y.basePos.x,
          THREE.MathUtils.lerp(y.basePos.y + 38, groundY, dropEase),
          y.basePos.z
        );
        y.ballGroup.position.copy(y.pos);
        y.ballGroup.rotation.x += dt * 4.5;
        y.ballGroup.rotation.z -= dt * 3.2 * y.rollDir;

        // Growing shadow + urgent pulsing warning ring on the asphalt
        const shScale = 0.24 + t * 0.86;
        y.shadowDisc.scale.setScalar(shScale);
        (y.shadowDisc.material as THREE.MeshBasicMaterial).opacity = 0.22 + t * 0.5;
        const pulse = 0.9 + Math.sin(this.animTime * 20 + yi * 1.7) * 0.14;
        y.outerRing.scale.setScalar(pulse);
        (y.outerRing.material as THREE.MeshBasicMaterial).opacity =
          0.55 + Math.sin(this.animTime * 20 + yi * 1.7) * 0.35;
        y.innerRing.scale.setScalar(1.15 - t * 0.55);

        if (t >= 1) {
          y.state = 'bouncing';
          y.timer = 0;
          y.vy = 11.8;
          y.bounceCount = 1;
          y.outerRing.visible = false;
          y.innerRing.visible = false;
          this.spawnYarnImpactDust(y.pos.x, y.basePos.y, y.pos.z, 14);
          const distToPlayer = y.pos.distanceTo(player.position);
          if (distToPlayer < 48) {
            this.cameraShake = Math.max(this.cameraShake, Math.max(0.06, (1 - distToPlayer / 48) * 0.24));
            this.sound.playCollision(Math.max(0.25, (1 - distToPlayer / 48) * 0.85));
          }
        }
        continue;
      }

      if (y.state === 'bouncing') {
        y.vy -= 34.0 * dt;
        y.pos.y += y.vy * dt;
        // Gently drift outward while bouncing so the roll-off reads naturally
        y.lateralOffset += y.rollDir * 2.4 * dt;
        y.pos.x = y.basePos.x + y.rightVec.x * y.lateralOffset;
        y.pos.z = y.basePos.z + y.rightVec.z * y.lateralOffset;

        y.ballGroup.position.copy(y.pos);
        y.ballGroup.rotation.z -= y.rollDir * dt * 4.2;
        y.ballGroup.rotation.x += dt * 1.4;

        const groundY = y.basePos.y + YARN_RADIUS;
        const heightOff = Math.max(0, y.pos.y - groundY);
        y.warningGroup.position.set(y.pos.x, y.basePos.y, y.pos.z);
        y.shadowDisc.scale.setScalar(Math.max(0.45, 1.05 - heightOff * 0.06));
        (y.shadowDisc.material as THREE.MeshBasicMaterial).opacity = Math.max(0.18, 0.65 - heightOff * 0.05);

        if (y.pos.y <= groundY) {
          y.pos.y = groundY;
          y.ballGroup.position.y = groundY;
          this.spawnYarnImpactDust(y.pos.x, y.basePos.y, y.pos.z, 9);
          if (y.bounceCount === 1) {
            y.bounceCount = 2;
            y.vy = 5.8;
          } else {
            y.state = 'rolling';
            y.timer = 0;
            y.vy = 0;
          }
        }
      } else if (y.state === 'rolling') {
        const rollSpeed = 7.8;
        y.lateralOffset += y.rollDir * rollSpeed * dt;
        y.pos.x = y.basePos.x + y.rightVec.x * y.lateralOffset;
        y.pos.z = y.basePos.z + y.rightVec.z * y.lateralOffset;
        y.pos.y = y.basePos.y + YARN_RADIUS * y.scale;

        y.ballGroup.position.copy(y.pos);
        // Physically matched rolling rotation around road forward axis
        y.ballGroup.rotation.z -= (y.rollDir * rollSpeed * dt) / YARN_RADIUS;
        y.ballGroup.rotation.x += dt * 0.9;

        y.warningGroup.position.set(y.pos.x, y.basePos.y, y.pos.z);
        if (y.timer > 1.35) {
          y.scale = Math.max(0, 1 - (y.timer - 1.35) / 0.75);
          y.ballGroup.scale.setScalar(Math.max(0.01, y.scale));
          y.shadowDisc.scale.setScalar(y.scale);
        }

        if (y.timer >= 2.1 || y.scale <= 0.02) {
          y.state = 'idle';
          y.cooldown = 1.9 + (yi % 4) * 0.85 + Math.random() * 1.4;
          y.ballGroup.visible = false;
          y.warningGroup.visible = false;
          y.outerRing.visible = true;
          y.innerRing.visible = true;
          continue;
        }
      }

      // Realistic 3D spherical collision with Giant Falling Yarn Ball:
      // - Uses true spherical cross-section at kart height + oriented kart width/length footprint
      // - Side grazes deflect elastically with wool puffs & chassis roll WITHOUT spinning out
      // - Direct frontal crashes, deep core hits, or overhead falling crushes trigger a full spin-out!
      const ballRadius = YARN_RADIUS * y.scale;
      if (y.scale > 0.45 && y.pos.y - ballRadius < y.basePos.y + 1.65) {
        for (let i = 0; i < this.racers.length; i++) {
          const r = this.racers[i];
          if (r.isRemote || r.respawnTimer > 0 || r.invulnTimer > 0 || r.hitCooldown > 0) continue;
          const kartCenterY = r.position.y + 0.72;
          const dy = y.pos.y - kartCenterY;
          // True 3D vertical sphere clearance: don't trigger before the falling ball actually touches the kart
          const maxVertSpan = ballRadius + 0.72;
          if (Math.abs(dy) >= maxVertSpan) continue;

          // Horizontal cross-section radius of the yarn sphere at the kart's height
          const clampedDy = Math.max(-ballRadius * 0.96, Math.min(ballRadius * 0.96, dy));
          const sphereSliceRadius = Math.sqrt(Math.max(0.16, ballRadius * ballRadius - clampedDy * clampedDy));

          const dx = r.position.x - y.pos.x;
          const dz = r.position.z - y.pos.z;
          const dSq = dx * dx + dz * dz;
          const maxPossibleR = sphereSliceRadius + 1.25;
          if (dSq >= maxPossibleR * maxPossibleR) continue;

          const dist = Math.max(0.01, Math.sqrt(dSq));
          const nx = dx / dist;
          const nz = dz / dist;

          // Oriented kart footprint: narrower on the sides (0.86m), longer nose-to-tail (1.20m)
          const fwdX = Math.sin(r.heading);
          const fwdZ = Math.cos(r.heading);
          // In Three.js (+Y up), increasing heading rotates fwd=(sin h, cos h) toward left=(cos h, -sin h)
          const leftX = fwdZ;
          const leftZ = -fwdX;
          const fwdAlignAbs = Math.abs(fwdX * nx + fwdZ * nz);
          const sideAlignAbs = Math.abs(leftX * nx + leftZ * nz);
          const kartFootprintR = 0.86 * sideAlignAbs + 1.20 * fwdAlignAbs;
          const exactContactDist = sphereSliceRadius + kartFootprintR;
          if (dist >= exactContactDist) continue;

          // Directional impact analysis: frontal alignment + inward closing velocity + overhead crush check
          const frontalDot = -(fwdX * nx + fwdZ * nz); // +1 = nose straight into ball, 0 = pure side graze
          const closingSpeed = -(r.vx * nx + r.vz * nz);
          const isOverheadCrush =
            y.state === 'bouncing' &&
            (y.vy < -1.5 || (y.bounceCount === 1 && y.timer < 0.14)) &&
            dy > 0.35 &&
            dist < ballRadius * 0.85 + 0.45;
          const isDirectCrash =
            isOverheadCrush ||
            (frontalDot > 0.50 && closingSpeed > 7.5) ||
            (frontalDot > 0.36 && dist < sphereSliceRadius + 0.35);

          // Push kart cleanly outside the yarn surface first so it never clips into the sphere
          const overlap = exactContactDist - dist + 0.14;
          r.position.x += nx * overlap;
          r.position.z += nz * overlap;

          // +1 means kart is to the left of the yarn ball (deflect heading left/+); -1 means deflect right/-
          const leftDot = leftX * nx + leftZ * nz;
          const awayYawSign = leftDot >= 0 ? 1 : -1;

          if (isDirectCrash) {
            if (this.consumeRacerShield(r, 'ESCUDO BLOQUEOU O NOVELO!')) {
              r.hitCooldown = 0.45;
              this.clampRacerInsideTrack(r);
              continue;
            }
            // Real direct hit / overhead crush -> full spin-out, firm rebound, and big wool burst!
            this.applyHazardSpinout(r, 0.58, 0.64, 1.0);
            const bounceImpulse = Math.min(17, 11.5 + Math.max(0, closingSpeed) * 0.25);
            r.vx += nx * bounceImpulse;
            r.vz += nz * bounceImpulse;
            r.hitCooldown = 0.85;
            r.bumpRoll = -awayYawSign * 0.30;
            this.clampRacerInsideTrack(r);
            this.spawnYarnImpactDust(r.position.x, r.position.y + 0.45, r.position.z, 12);
            for (let k = 0; k < 8; k++) {
              const ang = (k / 8) * Math.PI * 2;
              this.spawnSpark(
                r.position.x,
                r.position.y + 0.8,
                r.position.z,
                Math.cos(ang) * 9,
                3 + Math.random() * 3.5,
                Math.sin(ang) * 9,
                k % 2 === 0 ? 0xfb7185 : 0xfef08a,
                0.3,
                1.2,
                0.85,
                -14
              );
            }
            if (r.isPlayer) {
              this.raceTelemetry.hardHits += 1;
              this.comboCount = 0;
              this.comboTimer = 0;
              this.sound.playCollision(0.92);
              this.cameraShake = Math.max(this.cameraShake, 0.32);
              this.rumble(0.62, 0.52, 175);
              this.showBanner('NOVELO GIGANTE!', 1.2, 'yarn', 0);
            }
          } else {
            // Realistic side graze / glancing bump: elastic lateral bounce + mild wool friction, NO spin-out!
            if (closingSpeed > 0) {
              // Cancel inward motion and add elastic rebound away from the soft yarn surface
              const rebound = closingSpeed * 1.28 + 3.6;
              r.vx += nx * rebound;
              r.vz += nz * rebound;
            } else {
              r.vx += nx * 3.4;
              r.vz += nz * 3.4;
            }
            // Light tangential wool friction (~10% speed scrub) preserving racing flow
            r.vx *= 0.90;
            r.vz *= 0.90;
            r.speed = Math.hypot(r.vx, r.vz);
            // Gentle realistic nose deflection strictly AWAY from the yarn ball
            r.heading += awayYawSign * 0.065;
            r.bumpRoll = -awayYawSign * 0.16;
            r.hitCooldown = 0.24;
            this.clampRacerInsideTrack(r);

            const contactX = y.pos.x + nx * sphereSliceRadius;
            const contactZ = y.pos.z + nz * sphereSliceRadius;
            this.spawnYarnImpactDust(contactX, r.position.y + 0.45, contactZ, 4);
            for (let k = 0; k < 3; k++) {
              this.spawnSpark(
                contactX,
                r.position.y + 0.65,
                contactZ,
                nx * (4.5 + Math.random() * 3) + (Math.random() - 0.5) * 3,
                2.2 + Math.random() * 2.2,
                nz * (4.5 + Math.random() * 3) + (Math.random() - 0.5) * 3,
                0xfef08a,
                0.22,
                0.85,
                0.65,
                -13
              );
            }
            if (r.isPlayer) {
              this.sound.playCollision(0.36);
              this.cameraShake = Math.max(this.cameraShake, 0.09);
              this.rumble(0.24, 0.18, 80);
            }
          }
        }
      }
    }
  }

  private emitHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < this.perfBudget.hudIntervalMs) return;
    this.lastHudEmit = now;

    const player = this.racers[this.playerIndex];
    if (!player) return;

    const standings = this.computeStandings();
    const playerStanding = standings.find((s) => s.isPlayer);

    const b = this.track.bounds;
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    const span = Math.max(spanX, spanZ);
    const offX = (span - spanX) * 0.5;
    const offZ = (span - spanZ) * 0.5;

    const minimapBlips: MinimapBlip[] = this.racers.map((r) => ({
      id: r.id,
      x: (r.position.x - b.minX + offX) / span,
      y: (r.position.z - b.minZ + offZ) / span,
      heading: r.heading,
      color: r.color,
      isPlayer: r.isPlayer,
    }));

    const cdInt = Math.ceil(this.countdownTimer);
    const countdownLabel =
      this.phase === 'countdown'
        ? cdInt >= 1
          ? String(cdInt)
          : 'GO!'
        : this.goBannerTimer > 0
          ? 'GO!'
          : '';

    this.onHudUpdate({
      phase: this.phase,
      weather: this.weather,
      paused: this.paused,
      countdownValue: Math.max(0, cdInt),
      countdownLabel,
      position: playerStanding?.position ?? 1,
      totalRacers: this.racers.length,
      lap: Math.min(TOTAL_LAPS, player.lap),
      totalLaps: TOTAL_LAPS,
      speedKmh: Math.round(Math.min(MAX_SPEED_KMH, this.smoothedSpeedKmh)),
      nitro: Math.round((player.nitro / MAX_NITRO) * 100),
      nitroActive: player.nitroActive || player.boostTimer > 0,
      nitroArmed: this.nitroToggled,
      fps: this.currentFps,
      driftTier: player.driftTier,
      surface: player.surface,
      raceTime: this.raceTime,
      currentLapTime: Math.max(0, this.raceTime - player.currentLapStart),
      bestLapTime: player.bestLap,
      savedBestLap: this.records.bestLap,
      savedBestRace: this.records.bestRace,
      wrongWay: player.wrongWay,
      airborne: player.airborne,
      boostBanner: this.boostBanner,
      alert: this.activeAlert,
      comboCount: this.comboCount,
      rocketGauge: this.rocketGauge,
      rocketSweetSpot: this.rocketSweetSpot,
      slipstreamCharge: player.slipstreamCharge,
      airTrickAvailable:
        this.phase === 'racing' &&
        player.airborne &&
        !player.airTrickDone,
      heldItem: player.heldItem,
      rouletteItem: player.roulettePreview,
      rouletteActive: player.rouletteTimer > 0,
      shieldActive: player.shieldTimer > 0,
      shieldRemaining: Math.min(1, player.shieldTimer / 6.5),
      speedLinesIntensity: this.speedLinesIntensity,
      lapSplits: [...player.lapSplits],
      raceSummary: this.raceSummary,
      minimapPath: this.track.minimapPath,
      minimapMeta: this.track.minimapMeta,
      minimapBlips,
      standings,
      muted: this.sound.isMuted(),
      musicVolume: this.sound.getMusicVolume(),
      sfxVolume: this.sound.getSfxVolume(),
      ps5Enabled: this.gamepadEnabled,
      brightness: this.brightness,
      gamepadSensitivity: this.gamepadSensitivity,
      keyboardSensitivity: this.keyboardSensitivity,
      cameraDistance: this.cameraDistance,
      rumbleEnabled: this.rumbleEnabled,
      steeringAssist: this.steeringAssist,
      performanceMode: this.watchdog.getSnapshot().preferredMode,
      difficulty: this.difficulty,
      trackHazards: this.nextRaceHazards(),
      trackId: this.onlineRoom?.trackId ?? this.trackId,
      selectedPilotId: this.selectedPilotId,
      pilotModelStatus: { ...this.pilotModelStatus },
      gamepadName: this.gamepadName,
      onlineConnected: this.onlineConnected,
      onlineSelfId: this.onlineSelfId,
      onlineRoom: this.onlineRoom
        ? {
            code: this.onlineRoom.code,
            hostId: this.onlineRoom.hostId,
            phase: this.onlineRoom.phase,
            difficulty: this.onlineRoom.difficulty,
            players: this.onlineRoom.players.map((p) => ({
              id: p.id,
              name: p.name,
              pilotId: p.pilotId,
              color: p.color,
              slot: p.slot,
            })),
          }
        : null,
      publicRooms: this.publicRooms,
      onlineError: this.onlineError,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (timestamp: number): void => {
    if (this.disposed) return;
    if (this.prewarming) {
      this.lastTimestamp = timestamp;
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const clampedDt = Math.min(0.045, Math.max(0.001, rawDt));
    // Crisp low-latency dt smoothing eliminates jitter without adding motion delay
    this.smoothedDt =
      rawDt > 0.08 ? clampedDt : this.smoothedDt * 0.5 + clampedDt * 0.5;
    const dt = this.smoothedDt;

    // Pause heavy background scenery/tree GLB downloads & parses while actively driving
    setGlbQueueRacingMode(this.phase === 'racing' || this.phase === 'countdown');

    // Update FPS counter smoothly every 0.5s with zero extra allocations
    if (rawDt > 0 && rawDt < 1.0) {
      this.fpsFrameCount += 1;
      this.fpsAccumTime += rawDt;
      if (this.fpsAccumTime >= 0.5) {
        this.currentFps = Math.max(1, Math.round(this.fpsFrameCount / this.fpsAccumTime));
        this.fpsFrameCount = 0;
        this.fpsAccumTime = 0;
      }
    }

    const soloPaused = this.paused && !this.onlineRoom;
    const govUpdate = this.watchdog.recordFrameSample(rawDt, soloPaused);
    if (govUpdate.tierChanged) {
      this.applyPerformanceBudget();
    }

    if (!soloPaused) {
      this.animTime += dt;

      if (this.boostBannerTimer > 0) {
        this.boostBannerTimer -= dt;
        if (this.boostBannerTimer <= 0) {
          this.boostBanner = null;
          this.activeAlert = null;
        }
      }
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.comboCount = 0;
        }
      }

      if (this.phase === 'countdown') {
        this.countdownTimer -= dt;
        const ceil = Math.ceil(this.countdownTimer);
        if (ceil < this.lastCountdownBeep && ceil >= 1 && ceil <= 3) {
          this.lastCountdownBeep = ceil;
          this.sound.playCountdown(ceil as 3 | 2 | 1);
        }
        // Mario Kart 8 Rocket Start RPM Gauge during 3-2-1 countdown!
        const cdInput = this.paused ? this.emptyInput() : this.getPlayerInput();
        if (cdInput.accelerate) {
          this.rocketGauge = Math.min(1, this.rocketGauge + dt * 0.56);
          if (this.rocketGauge >= 0.96) {
            this.rocketOverrevTime += dt;
          }
        } else {
          this.rocketGauge = Math.max(0, this.rocketGauge - dt * 0.78);
          this.rocketOverrevTime = Math.max(0, this.rocketOverrevTime - dt * 1.6);
        }
        this.rocketSweetSpot =
          this.rocketGauge >= 0.52 && this.rocketGauge <= 0.88 && this.rocketOverrevTime < 0.36;

        if (this.countdownTimer <= 0.25 && this.lastCountdownBeep > 0) {
          this.lastCountdownBeep = 0;
          this.sound.playCountdown(0);
          const player = this.racers[this.playerIndex];
          if (player) {
            if (this.rocketOverrevTime >= 0.42) {
              // Held too early from "3" -> funny short puff stall (0.42s, never frustrating)
              player.stallTimer = 0.42;
              this.sound.playRocketStall();
              this.showBanner('MOTOR ENGASGOU!', 1.0, 'rocket_stall', 0);
            } else if (this.rocketSweetSpot || (cdInput.accelerate && this.rocketGauge >= 0.48 && this.rocketGauge <= 0.92)) {
              // GOLDEN ROCKET START!
              player.boostTimer = 1.45;
              player.boostBonus = 20;
              player.nitro = Math.min(MAX_NITRO, player.nitro + 10);
              player.driftBoostColor = 0xfacc15;
              player.boostRecoil = 0.18;
              const fwdX = Math.sin(player.heading);
              const fwdZ = Math.cos(player.heading);
              player.vx = fwdX * 26;
              player.vz = fwdZ * 26;
              this.raceTelemetry.rocketStartHit = true;
              this.cameraShake = Math.max(this.cameraShake, 0.24);
              this.rumble(0.45, 0.5, 140);
              this.triggerDopamineBoost(player, 'perfect_start', 'LARGADA TURBO!', true, 1.35, 0xfacc15);
            } else if (cdInput.accelerate && this.rocketGauge > 0.16) {
              // Nice mild start kick
              player.boostTimer = 0.72;
              player.boostBonus = 11;
              this.showBanner('BOA LARGADA!', 0.95, 'perfect_start', 1);
            }
          }
        }
        if (this.countdownTimer <= 0) {
          this.phase = 'racing';
          this.rocketGauge = 0;
          this.rocketSweetSpot = false;
          this.goBannerTimer = 1.15;
          this.emitHud(true);
        }
      } else if (this.phase === 'racing') {
        this.raceTime += dt;
        if (this.goBannerTimer > 0) {
          this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);
          if (this.goBannerTimer === 0) {
            this.emitHud(true);
          }
        }
      }

      // Compute single boolean once per tick (eliminates .some() closure allocations inside AI loop)
      this.anyBotRamming = false;
      for (let i = 0; i < this.racers.length; i++) {
        const o = this.racers[i];
        if (!o.isPlayer && o.aiAggroTimer > 0) {
          this.anyBotRamming = true;
          break;
        }
      }

      const playerInput = this.paused ? this.emptyInput() : this.getPlayerInput();
      this.lastPlayerThrottle = playerInput.accelerate;
      if (this.phase === 'finished') {
        this.updateVictoryPodiumShowcase(dt);
      } else {
        for (let i = 0; i < this.racers.length; i++) {
          const r = this.racers[i];
          try {
            if (r.isRemote) {
              this.stepRemoteRacer(r, dt);
            } else {
              const inp = r.isPlayer ? playerInput : this.getAiInput(r, dt);
              this.stepRacerPhysics(r, inp, dt);
              this.sanitizeRacerState(r, inp, dt);
            }
          } catch {
            this.recoverRacerToTrack(
              r,
              `Anomalia de simulação em ${r.name} isolada e reparada automaticamente.`,
              `step_err_${r.id}`
            );
          }
        }
        // O jogador cruzou a linha neste quadro: agora que todos já se moveram, monta o pódio
        if ((this.phase as string) === 'finished') {
          this.stageVictoryPodiumKarts();
          this.updateVictoryPodiumShowcase(0);
        }
      }

      try {
        // Na cena final não há colisões: o solver prende os karts à pista e os tiraria do pódio
        if (this.phase !== 'finished') this.resolveKartCollisions();
        this.updateCatItemSystems(dt);
        this.updateGiantYarnBall(dt);
        this.updateFireworks(dt);
        this.updateSceneryAnimations(dt);
        this.updateParticles(dt);
        this.updateSparks(dt);
        this.updateCamera(dt);
      } catch {
        this.watchdog.recordAutoFix(
          'render',
          'Exceção pontual no ciclo de cena isolada sem interromper a corrida.',
          'scene_step_err'
        );
      }
    } else if (this.gamepadEnabled) {
      // Allow controller Options/Menu/Start button to unpause cleanly on any connected pad
      const gp = this.getActiveGamepad();
      if (gp) {
        const label = this.detectGamepadLabel(gp);
        if (this.gamepadName !== label) {
          this.gamepadName = label;
          this.emitHud(true);
        }
        const opts = Boolean(gp.buttons[9]?.pressed);
        if (opts && !this.lastGamepadOptions) this.togglePause();
        this.lastGamepadOptions = opts;
      } else if (this.gamepadName) {
        this.gamepadName = null;
        this.emitHud(true);
      }
    }

    const player = this.racers[this.playerIndex];
    if (player) {
      const groundVel = player.respawnTimer > 0 ? 0 : Math.hypot(player.vx, player.vz);
      const rawKmh = Math.min(MAX_SPEED_KMH, groundVel * SPEED_KMH_SCALE);
      this.smoothedSpeedKmh = THREE.MathUtils.damp(this.smoothedSpeedKmh, rawKmh, 14, dt);
      if (this.smoothedSpeedKmh < 0.35 && rawKmh === 0) this.smoothedSpeedKmh = 0;
      const targetSpeedLines =
        this.phase === 'racing' && !this.paused
          ? player.nitroActive
            ? 0.92
            : player.boostTimer > 0
              ? 0.72
              : this.smoothedSpeedKmh > 152
                ? Math.min(0.65, (this.smoothedSpeedKmh - 152) / 70)
                : 0
          : 0;
      this.speedLinesIntensity = THREE.MathUtils.damp(this.speedLinesIntensity, targetSpeedLines, 9, dt);

      if (this.waterSplashIntensity > 0) {
        const decayRate = player.surface === 'water' ? 0.15 : 0.72;
        this.waterSplashIntensity = Math.max(0, this.waterSplashIntensity - dt * decayRate);
      }
      if (this.waterSplashListener) {
        this.waterSplashListener(this.phase === 'racing' && !this.paused ? this.waterSplashIntensity : 0);
      }

      if (this.speedListener && (this.phase === 'racing' || this.phase === 'countdown')) {
        const isLit = player.nitroActive || player.boostTimer > 0;
        const boostIntensity = player.nitroActive
          ? 1.0
          : player.boostTimer > 0
            ? Math.min(0.95, 0.55 + Math.min(0.4, player.boostBonus * 0.015))
            : this.smoothedSpeedKmh > 135
              ? Math.min(0.38, (this.smoothedSpeedKmh - 135) / 140)
              : 0;
        this.speedListener(this.smoothedSpeedKmh, isLit, boostIntensity);
      }

      this.sound.updateContinuous(
        !this.paused && (this.phase === 'racing' || this.phase === 'countdown'),
        player.speed / player.topSpeed,
        player.driftDir !== 0,
        player.driftTier,
        player.nitroActive || player.boostTimer > 0,
        player.surface,
        this.lastPlayerThrottle
      );

      if (this.onlineRoom && (this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'finished')) {
        this.net.sendKartState({
          x: player.position.x,
          y: player.position.y,
          z: player.position.z,
          heading: player.heading,
          speed: player.speed,
          steerAngle: player.steerAngle,
          driftDir: player.driftDir,
          driftTier: player.driftTier,
          nitroActive: player.nitroActive || player.boostTimer > 0,
          lap: player.lap,
          progress: player.totalProgress,
          finished: player.finished,
          finishTime: player.finishTime,
        });

        // Host broadcasts authoritative state for all online AI bots in a single compact 20 Hz packet
        if (this.isOnlineHost()) {
          const botPayloads: Array<{ botId: string; state: RemoteKartState }> = [];
          for (let i = 0; i < this.racers.length; i++) {
            const br = this.racers[i];
            if (!br.isOnlineBot || br.isRemote) continue;
            botPayloads.push({
              botId: br.id,
              state: {
                x: br.position.x,
                y: br.position.y,
                z: br.position.z,
                heading: br.heading,
                speed: br.speed,
                steerAngle: br.steerAngle,
                driftDir: br.driftDir,
                driftTier: br.driftTier,
                nitroActive: br.nitroActive || br.boostTimer > 0,
                lap: br.lap,
                progress: br.totalProgress,
                finished: br.finished,
                finishTime: br.finishTime,
              },
            });
          }
          if (botPayloads.length > 0) {
            this.net.sendBotsState(botPayloads);
          }
        }
      }
    }

    if (!this.contextLost) {
      if (this.renderer.shadowMap.enabled) {
        this.shadowFrameCounter = (this.shadowFrameCounter + 1) & 1;
        // Re-render directional shadow map every 2nd frame (50% GPU shadow savings with silky visuals)
        if (this.shadowFrameCounter === 0 || this.phase !== 'racing') {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      this.drawFrame(dt);
    }
    this.emitHud(false);

    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick(performance.now()));
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleOrientationChange = (): void => {
    this.handleResize();
    window.setTimeout(() => {
      if (!this.disposed) this.handleResize();
    }, 180);
  };

  private emptyInput(): KartInput {
    return { accelerate: false, brake: false, left: false, right: false, drift: false, nitro: false };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const isTyping =
      target !== null &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

    if (e.code === 'Escape') {
      if (this.phase === 'racing' || this.phase === 'countdown') {
        e.preventDefault();
        this.togglePause();
      }
      return;
    }

    if (isTyping) return;
    // Espaço precisa alternar um interruptor em foco, em vez de virar nitro
    if (e.code === 'Space' && target?.getAttribute?.('role') === 'switch') return;

    if (e.code === 'KeyF' || e.code === 'KeyQ' || e.code === 'Enter') {
      if (!e.repeat && this.phase === 'racing' && !this.paused) {
        this.triggerUseItem();
      }
      return;
    }

    if (e.code === 'KeyE' || e.code === 'Space') {
      if (e.code === 'Space') {
        e.preventDefault();
      }
      if (!e.repeat && this.phase === 'racing' && !this.paused) {
        const player = this.racers[this.playerIndex];
        if (e.code === 'Space' && player?.airborne && !player.airTrickDone) {
          this.triggerAirTrick();
        } else if (e.code === 'KeyE' && player && (player.heldItem !== 'none' || player.rouletteTimer > 0)) {
          this.triggerUseItem();
        } else {
          this.toggleNitro();
        }
      }
      return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    this.sound.unlock();
    if (e.code === 'KeyM' && !e.repeat) {
      this.setMuted(!this.sound.isMuted());
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private stepRemoteRacer(r: RacerState, dt: number): void {
    const tgt = r.remoteTarget;
    if (!tgt) return;

    r.position.x = THREE.MathUtils.damp(r.position.x, tgt.x, 12, dt);
    r.position.y = THREE.MathUtils.damp(r.position.y, tgt.y, 12, dt);
    r.position.z = THREE.MathUtils.damp(r.position.z, tgt.z, 12, dt);

    let dh = tgt.heading - r.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    r.heading += dh * (1 - Math.exp(-12 * dt));

    r.speed = tgt.speed;
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, tgt.steerAngle, 12, dt);
    r.driftDir = tgt.driftDir;
    r.driftTier = tgt.driftTier;
    r.nitroActive = tgt.nitroActive;
    r.lap = tgt.lap;
    r.totalProgress = tgt.progress;
    r.finished = tgt.finished;
    r.finishTime = tgt.finishTime;

    // Realistic Ackermann steering & per-wheel v / R spin for remote racers too
    const rfPivots = r.rig.frontSteerPivots;
    for (let i = 0; i < rfPivots.length; i++) {
      const isLeft = i === 0;
      const isInner = (isLeft && r.steerAngle > 0) || (!isLeft && r.steerAngle < 0);
      rfPivots[i].rotation.y = r.steerAngle * (isInner ? 1.12 : 0.9);
    }
    const rSpinStep = r.speed * dt;
    r.wheelSpin += rSpinStep / 0.4;
    for (let i = 0; i < r.rig.allWheelSpinners.length; i++) {
      const radius = r.rig.wheelRadii[i] || 0.4;
      r.rig.allWheelSpinners[i].rotation.x += rSpinStep / radius;
    }
    const rBlurOpacity = Math.min(0.52, Math.max(0, (Math.abs(r.speed) - 14) / 28) * 0.52);
    for (let i = 0; i < r.rig.wheelBlurDiscs.length; i++) {
      const disc = r.rig.wheelBlurDiscs[i];
      disc.visible = rBlurOpacity > 0.02;
      if (disc.visible) {
        (disc.material as THREE.MeshBasicMaterial).opacity = rBlurOpacity;
      }
    }
    if (r.rig.steeringWheel) r.rig.steeringWheel.rotation.z = -r.steerAngle * 2.6;

    r.rig.root.position.copy(r.position);
    r.rig.root.rotation.set(0, r.heading, 0);
    r.rig.bodyPivot.rotation.y = THREE.MathUtils.damp(
      r.rig.bodyPivot.rotation.y,
      r.driftDir !== 0 ? r.driftDir * 0.34 : 0,
      9,
      dt
    );

    for (const flame of r.rig.nitroFlames) {
      flame.visible = r.nitroActive;
      if (r.nitroActive) flame.scale.set(1, 0.9 + Math.random() * 0.4, 1);
    }

    this.updateKartDriftVfx(r, dt, Math.abs(r.speed) > 8);

    if (r.rig.catDriverRig) {
      const playerRef = this.racers[this.playerIndex];
      if (!playerRef || r.position.distanceToSquared(playerRef.position) <= 7225) {
        _catAnimInput.steerAngle = r.steerAngle;
        _catAnimInput.driftDir = r.driftDir;
        _catAnimInput.driftTier = r.driftTier;
        _catAnimInput.forwardVel = r.speed;
        _catAnimInput.speedNorm = Math.min(1.4, Math.abs(r.speed) / r.topSpeed);
        _catAnimInput.accelerating = r.speed > 4;
        _catAnimInput.braking = false;
        _catAnimInput.boostActive = r.nitroActive;
        _catAnimInput.nitroActive = r.nitroActive;
        _catAnimInput.airborne = false;
        _catAnimInput.vy = 0;
        _catAnimInput.suspVel = 0;
        _catAnimInput.oilSpinning = false;
        _catAnimInput.roughSurface = false;
        _catAnimInput.celebration = r.finished ? 1.0 : r.nitroActive ? 0.65 : 0;
        _catAnimInput.animTime = this.animTime;
        updateCatDriverAnimation(r.rig.catDriverRig, _catAnimInput, dt);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.racers.forEach((r) => {
      this.scene.remove(r.rig.root);
      if (!this.pooledRigsSet.has(r.rig)) {
        disposeKartRig(r.rig);
      }
    });
    this.racers = [];
    this.pilotRigPool.forEach((entry) => {
      this.scene.remove(entry.rig.root);
      disposeKartRig(entry.rig);
    });
    this.pilotRigPool.clear();
    this.pilotRigInFlight.clear();
    this.pooledRigsSet.clear();
    this.net.dispose();
    this.sound.dispose();
    this.textures.dispose();
    this.track.pawBoostSystem.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.skidTex.dispose();
    this.clearActiveItemEntities();
    if (this.itemBoxSystem) {
      this.scene.remove(this.itemBoxSystem.group);
      this.itemBoxSystem.dispose();
    }
    this.yarnWoolTextures.forEach((tex) => tex.dispose());
    this.yarnWoolTextures = [];
    const disposeGroup = (grp: THREE.Object3D | undefined) => {
      if (!grp) return;
      const seenG = new Set<THREE.BufferGeometry>();
      const seenM = new Set<THREE.Material>();
      grp.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry && !seenG.has(m.geometry)) {
          seenG.add(m.geometry);
          m.geometry.dispose();
        }
        const ms = Array.isArray(m.material) ? m.material : [m.material];
        ms.forEach((mat) => {
          if (mat && !seenM.has(mat)) {
            seenM.add(mat);
            mat.dispose();
          }
        });
      });
    };
    this.giantYarns.forEach((y) => {
      disposeGroup(y.ballGroup);
      disposeGroup(y.warningGroup);
    });
    this.giantYarns = [];
    if (this.glbForest) {
      this.scene.remove(this.glbForest.group);
      this.glbForest.dispose();
      this.glbForest = null;
    }
    if (this.glbSceneryProps) {
      this.scene.remove(this.glbSceneryProps.group);
      this.glbSceneryProps.dispose();
      this.glbSceneryProps = null;
    }
    if (this.rainLines) {
      this.scene.remove(this.rainLines);
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
      this.rainLines = null;
    }
    if (this.snowPoints) {
      this.scene.remove(this.snowPoints);
      this.snowPoints.geometry.dispose();
      (this.snowPoints.material as THREE.Material).dispose();
      this.snowPoints = null;
    }
    if (this.fireworksPoints) {
      this.scene.remove(this.fireworksPoints);
      this.fireworksPoints.geometry.dispose();
      (this.fireworksPoints.material as THREE.Material).dispose();
      this.fireworksPoints = null;
    }
    if (this.fireworksTexture) {
      this.fireworksTexture.dispose();
      this.fireworksTexture = null;
    }
    if (this.fireworksFlashLight) {
      this.scene.remove(this.fireworksFlashLight);
      this.fireworksFlashLight = null;
    }
    if (this.skyDome) {
      this.skyDome.geometry.dispose();
      (this.skyDome.material as THREE.Material).dispose();
    }
    if (this.scene.environment) {
      this.scene.environment.dispose();
      this.scene.environment = null;
    }
    this.cinema?.dispose();
    this.wetRoad?.dispose();
    this.cloudCubes?.fair.dispose();
    this.cloudCubes?.overcast.dispose();
    this.skyEnvByWeather.forEach((t) => t.dispose());
    this.skyEnvByWeather.clear();
    this.itemPrototypes.children.forEach((c) => disposeObject3DTree(c));
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

void _vec3C;
