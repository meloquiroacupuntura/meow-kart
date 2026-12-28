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
  // Sol do deserto mais alto e menos rasante: menos brilho contra a luz na escolha de piloto
  deserto: new THREE.Vector3(0.58, 0.52, 0.62).normalize(),
};
const VALE_SUN_OFFSET = new THREE.Vector3(48, 72, 52);
const DESERT_SUN_OFFSET = new THREE.Vector3(58, 64, 58);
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

/** Câmera da vitrine na escolha de piloto: mais alta para o kart não ficar sob o painel */
const SELECT_CAM_LIFT = 3.1;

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
  private heroRigCache = new Map<PilotId, KartVisualRig>();
  private activeRigKey: string | null = null;
  private showcaseInitialized = false;
  private readonly playerIndex = 0;
  private racers: RacerState[] = [];
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private orbitAngle = 0;
  private camYawSmoothed = 0;
  private camBankSmoothed = 0;
  private lastAppliedFov = 0;
  private cameraDistance: CameraDistanceMode = 'normal';
  private animTime = 0;
  private raceTime = 0;
  private raceClock = 0;
  private lapStartTime = 0;
  private raceSeed = 1;
  private countdownTimer = 0;
  private countdownLabel: string | null = null;
  private goLabelTimer = 0;
  private particles: ParticleData[] = [];
  private sparks: SparkData[] = [];
  private skidMarks: THREE.Mesh[] = [];
  private skidIndex = 0;
  private particlesEnabled = true;
  private skidMarksEnabled = true;
  private nitroPickups: { mesh: THREE.Object3D; position: THREE.Vector3; respawnTimer: number }[] = [];
  private hudTimer = 0;
  private lastHudSnapshot: HudSnapshot | null = null;
  private records: PersistedRecords;
  private muted = false;
  private audioUnlocked = false;
  private weatherBaseExposure = 1.12;
  private weatherBaseSunIntensity = 1.0;
  private weatherBaseHemiIntensity = 1.0;
  private weatherBaseRimIntensity = 0.5;
  private brightness = 1;
  private displayPrefs: Record<string, unknown> = {};
  private handlingPrefs: Record<string, unknown> = {};
  private playerName = 'Jogador';
  private playerNickname = 'Jogador';
  private touchSteer = 0;
  private touchAccelerate = false;
  private touchBrake = false;
  private touchDrift = false;
  private touchNitro = false;
  private keys = new Set<string>();
  private gamepadConnected = false;
  private gamepadName = '';
  private gamepadLookBack = false;
  private lastGamepadItem = false;
  private lastGamepadDrift = false;
  private nitroToggled = false;
  private comboCount = 0;
  private comboTimer = 0;
  private cameraShake = 0;
  private raceTelemetry = { hardHits: 0, boosts: 0, drifts: 0, airTricks: 0 };
  private showcaseHoldTimer = 0;
  private countdownStartedAt = 0;
  private raceSummary: RaceSummary | null = null;
  private victoryTimer = 0;
  private victoryStage = 0;
  private fireworks: THREE.Points | null = null;
  private fireworksTimer = 0;
  private fireworksBursts: { pos: THREE.Vector3; vel: THREE.Vector3; life: number; color: number }[] = [];
  private giantYarns: FallingYarnInstance[] = [];
  private milkSpills: MilkSpillHazard[] = [];
  private yarnProjectiles: YarnProjectile[] = [];
  private itemBoxSystem: TrackItemBoxSystem | null = null;
  private loafTails: THREE.Mesh[] = [];
  private lastCountdownBeep = -1;
  private wrongWayNoticeTimer = 0;
  private net: MultiplayerClient | null = null;
  private onlineRoom: RoomState | null = null;
  private remoteKarts = new Map<string, RacerState>();
  private netSnapshotTimer = 0;
  private healthSnapshot: EngineHealthSnapshot | null = null;
  private watchdog: EngineWatchdog | null = null;
  private lastFrameStamp = 0;
  private frameDts: number[] = [];
  private perfMode: PerformanceMode = 'balanced';
  private trackId: TrackId;
  private disposed = false;
  private pausedAt = 0;
  private lastPauseStart = 0;
  private heroesReady = false;
  private loadingProgress = 0;
  private loadingStage = 'Iniciando...';
  private loadingError: string | null = null;
  private onLoadingProgress: ((state: AssetLoadingState) => void) | null = null;
  private onSpeed: ((speed: number, isLit: boolean, boostIntensity?: number) => void) | null = null;
  private onWaterSplash: ((intensity: number) => void) | null = null;
  private lastSpeedEmit = 0;
  private lastBoostEmit = 0;
  private lastWaterEmit = 0;
  private hudPrefs = { showMinimap: true, showFps: true, showSpeedLines: true };
  private ghostLapMesh: THREE.Mesh | null = null;
  private driftTrail: THREE.Mesh | null = null;
  private lastDriftTrail = 0;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void, trackId: TrackId = 'vale') {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.trackId = trackId;
    this.records = loadRecords(trackId);
    this.sunDirection.copy(SUN_BY_TRACK[trackId]);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xbfd5e8, this.baseFogDensity);
    this.baseFogColor.setHex(0xbfd5e8);

    this.camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      900
    );
    this.camera.position.set(0, 12, 26);

    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(environment, 0.04).texture;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(0xdfefff, 0x4a5a3c, 1.0);
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff2d8, 1.35);
    this.sunLight.position.set(this.sunDirection.x * 90, this.sunDirection.y * 90, this.sunDirection.z * 90);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 320;
    this.sunLight.shadow.camera.left = -70;
    this.sunLight.shadow.camera.right = 70;
    this.sunLight.shadow.camera.top = 70;
    this.sunLight.shadow.camera.bottom = -70;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0xffd9a0, 0.5);
    this.rimLight.position.set(-40, 26, -50);
    this.scene.add(this.rimLight);

    this.textures = createProceduralTextures(this.renderer);
    this.isSoftwareGl = this.detectSoftwareGl();
    this.isMobileOrTablet = detectMobileOrTablet();

    this.track = buildTrack(this.trackId, this.scene, this.textures, this.useLeanAssetsFlag);
    this.spawnRacers();
    this.prePositionHeroCamera();
    this.installListeners();
    this.installNetClient();
    this.installHudEmitters();
    this.emitHud(true);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  private detectSoftwareGl(): boolean {
    try {
      const gl = this.renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (!info) return false;
      const renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase();
      return renderer.includes('swiftshader') || renderer.includes('llvmpipe') || renderer.includes('software');
    } catch {
      return false;
    }
  }

  private prePositionHeroCamera(): void {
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
        heroPos.y + 3.45 + SELECT_CAM_LIFT,
        heroPos.z + Math.cos(this.orbitAngle) * radius
      );
      this.camLook.set(heroPos.x, heroPos.y + 1.15, heroPos.z);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = 50;
      this.lastAppliedFov = 50;
      this.camera.updateProjectionMatrix();
    }
  }
  PLACEHOLDER_BODY
}
