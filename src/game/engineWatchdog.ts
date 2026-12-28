import type {
  AutoFixEvent,
  DiagnosticCategory,
  EngineHealthSnapshot,
  PerformanceMode,
  PerformanceTier,
} from './types';

export interface PerformanceBudget {
  tier: PerformanceTier;
  maxPixelRatio: number;
  enableShadows: boolean;
  particleBudgetScale: number;
  weatherDensityScale: number;
  hudIntervalMs: number;
  /** Multiplicador da resolução 3D (ajustado sozinho para manter a fluidez). */
  renderScale: number;
}

/** Degraus de resolução usados antes de cortar qualquer efeito visual. */
const RENDER_SCALE_STEPS = [1, 0.9, 0.8, 0.7];

const PERF_MODE_STORAGE_KEY = 'meow_kart_perf_mode_v1';
const MAX_RECENT_FIXES = 12;

const BUDGET_BY_TIER: Record<PerformanceTier, Omit<PerformanceBudget, 'renderScale'>> = {
  high: {
    tier: 'high',
    maxPixelRatio: 1.5,
    enableShadows: true,
    particleBudgetScale: 0.92,
    weatherDensityScale: 0.9,
    hudIntervalMs: 140,
  },
  balanced: {
    tier: 'balanced',
    maxPixelRatio: 1.25,
    enableShadows: true,
    particleBudgetScale: 0.68,
    weatherDensityScale: 0.72,
    hudIntervalMs: 160,
  },
  light: {
    tier: 'light',
    maxPixelRatio: 1.0,
    enableShadows: false,
    particleBudgetScale: 0.42,
    weatherDensityScale: 0.5,
    hudIntervalMs: 180,
  },
};

function loadSavedPerformanceMode(): PerformanceMode {
  try {
    const raw = window.localStorage.getItem(PERF_MODE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'high' || raw === 'light') {
      return raw;
    }
  } catch {
    // Ignore restricted storage access
  }
  return 'auto';
}

function savePerformanceMode(mode: PerformanceMode): void {
  try {
    window.localStorage.setItem(PERF_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore restricted storage access
  }
}

export function detectMobileOrTablet(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
    Boolean(window.matchMedia?.('(any-pointer: coarse)').matches);
  const touchPts = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua);
  // Also catch iPadOS 13+ reporting Macintosh UA with multi-touch support
  const ipadDesktopUa = /Macintosh/i.test(ua) && touchPts > 1;
  const smallTouchScreen =
    touchPts > 0 && Math.min(window.screen?.width ?? window.innerWidth, window.screen?.height ?? window.innerHeight) <= 1024;
  return coarse || mobileUa || ipadDesktopUa || smallTouchScreen;
}

export class EngineWatchdog {
  private preferredMode: PerformanceMode;
  private activeTier: PerformanceTier;
  private isSoftwareGl: boolean;
  private isMobileOrTablet: boolean;
  private emaFrameMs = 16.67;
  private lowFpsTimer = 0;
  private highFpsTimer = 0;
  private transitionCooldown = 1.8;
  private scaleStep = 0;
  private sinceStepUp = Infinity;
  private stepUpWait = 8;

  private webglStatus: 'ok' | 'recovered' | 'context_lost' = 'ok';
  private totalAutoFixes = 0;
  private nextFixId = 1;
  private recentFixes: AutoFixEvent[] = [];
  private dedupeTimestamps = new Map<string, number>();

  private lastAuditAt: number | null = null;
  private lastAuditSummary: string | null = null;

  constructor(isSoftwareGl: boolean, isMobileOrTablet = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.isMobileOrTablet = isMobileOrTablet;
    this.preferredMode = loadSavedPerformanceMode();
    this.activeTier = this.computeInitialTier();
  }

  /** `?gfx=high|balanced|light` na URL força um perfil (útil para testar). */
  private forced: PerformanceTier | null = (() => {
    const v = typeof window !== 'undefined' ? new URLSearchParams(window.location?.search ?? '').get('gfx') : null;
    return v === 'high' || v === 'balanced' || v === 'light' ? v : null;
  })();

  public isForced(): boolean {
    return this.forced !== null;
  }

  private computeInitialTier(): PerformanceTier {
    if (this.forced) return this.forced;
    if (this.preferredMode === 'high') return 'high';
    if (this.preferredMode === 'light') return 'light';
    if (this.isSoftwareGl) return 'light';
    // Prioritize crisp Retina sharpness & vivid visuals on phones & tablets (adaptive 45-60 FPS)
    return 'high';
  }

  public getPerformanceMode(): PerformanceMode {
    return this.preferredMode;
  }

  public getActiveTier(): PerformanceTier {
    return this.activeTier;
  }

  public getBudget(): PerformanceBudget {
    const base = { ...BUDGET_BY_TIER[this.activeTier], renderScale: RENDER_SCALE_STEPS[this.scaleStep] };
    if (this.isSoftwareGl) {
      return {
        ...base,
        maxPixelRatio: Math.min(base.maxPixelRatio, 0.95),
        enableShadows: false,
      };
    }
    if (this.isMobileOrTablet) {
      if (this.preferredMode === 'high') {
        return {
          ...base,
          maxPixelRatio: 1.6,
          enableShadows: true,
          particleBudgetScale: 0.8,
          weatherDensityScale: 0.8,
          hudIntervalMs: 145,
        };
      }
      if (this.activeTier === 'high') {
        return {
          ...base,
          maxPixelRatio: 1.45,
          enableShadows: true,
          particleBudgetScale: 0.72,
          weatherDensityScale: 0.75,
          hudIntervalMs: 150,
        };
      }
      if (this.activeTier === 'balanced') {
        return {
          ...base,
          maxPixelRatio: 1.2,
          // Ligar/desligar sombras no meio da corrida recompila todos os shaders e trava
          enableShadows: true,
          particleBudgetScale: 0.54,
          weatherDensityScale: 0.62,
          hudIntervalMs: 165,
        };
      }
      return {
        ...base,
        maxPixelRatio: 1.0,
        enableShadows: false,
        particleBudgetScale: 0.4,
        weatherDensityScale: 0.5,
        hudIntervalMs: 185,
      };
    }
    return base;
  }

  public setPerformanceMode(mode: PerformanceMode): { tierChanged: boolean; budget: PerformanceBudget } {
    this.preferredMode = mode;
    savePerformanceMode(mode);
    const prev = this.activeTier;
    if (mode === 'high') {
      this.activeTier = 'high';
    } else if (mode === 'light') {
      this.activeTier = 'light';
    } else {
      this.activeTier = this.isSoftwareGl ? 'light' : 'high';
    }
    this.scaleStep = 0;
    this.stepUpWait = 8;
    this.sinceStepUp = Infinity;
    this.lowFpsTimer = 0;
    this.highFpsTimer = 0;
    this.transitionCooldown = 1.8;
    return {
      tierChanged: prev !== this.activeTier,
      budget: this.getBudget(),
    };
  }

  /**
   * Samples real frame duration and smoothly adapts visual tier using hysteresis
   * so mobile/tablet stays crisp & vibrant at 45-60 FPS without blurry drops.
   */
  public recordFrameSample(
    rawDtSec: number,
    isPaused: boolean
  ): { tierChanged: boolean; budget: PerformanceBudget } {
    if (isPaused || !Number.isFinite(rawDtSec) || rawDtSec <= 0.001 || rawDtSec > 0.14) {
      return { tierChanged: false, budget: this.getBudget() };
    }

    const frameMs = rawDtSec * 1000;
    this.emaFrameMs = this.emaFrameMs * 0.92 + frameMs * 0.08;

    if (this.preferredMode !== 'auto') {
      return { tierChanged: false, budget: this.getBudget() };
    }

    this.sinceStepUp += rawDtSec;
    if (this.transitionCooldown > 0) {
      this.transitionCooldown = Math.max(0, this.transitionCooldown - rawDtSec);
      return { tierChanged: false, budget: this.getBudget() };
    }

    const prevTier = this.activeTier;
    const prevScale = this.scaleStep;

    // Abaixo de ~54 FPS sustentados: reduz a resolução um degrau, depois os efeitos.
    // O perfil "light" nunca entra sozinho: trocá-lo na corrida recompila todos os shaders.
    if (this.emaFrameMs > 18.5) {
      this.lowFpsTimer += rawDtSec;
      this.highFpsTimer = 0;
      if (this.lowFpsTimer >= 0.8) {
        if (this.activeTier === 'high' && this.scaleStep >= 2) {
          this.activeTier = 'balanced';
        } else if (this.scaleStep < RENDER_SCALE_STEPS.length - 1) {
          this.scaleStep += 1;
        }
        // Subiu e caiu logo em seguida: espera o dobro antes de tentar de novo (não fica oscilando)
        if (this.sinceStepUp < 12) this.stepUpWait = Math.min(120, this.stepUpWait * 2);
        this.lowFpsTimer = 0;
        this.transitionCooldown = 1.5;
      }
    } else if (this.emaFrameMs < 17.3) {
      this.highFpsTimer += rawDtSec;
      this.lowFpsTimer = 0;
      if (this.highFpsTimer >= this.stepUpWait) {
        if (this.scaleStep > 0 && !(this.activeTier === 'balanced' && this.scaleStep <= 2)) {
          this.scaleStep -= 1;
          this.sinceStepUp = 0;
        } else if (this.activeTier === 'balanced' && !this.isSoftwareGl) {
          this.activeTier = 'high';
          this.sinceStepUp = 0;
        }
        this.highFpsTimer = 0;
        this.transitionCooldown = 1.5;
      }
    } else {
      this.lowFpsTimer = Math.max(0, this.lowFpsTimer - rawDtSec * 0.5);
      this.highFpsTimer = Math.max(0, this.highFpsTimer - rawDtSec * 0.5);
    }

    return {
      tierChanged: prevTier !== this.activeTier || prevScale !== this.scaleStep,
      budget: this.getBudget(),
    };
  }

  public recordAutoFix(
    category: DiagnosticCategory,
    message: string,
    dedupeKey?: string
  ): boolean {
    const now = Date.now();
    if (dedupeKey) {
      const lastTs = this.dedupeTimestamps.get(dedupeKey);
      if (lastTs !== undefined && now - lastTs < 2500) {
        return false;
      }
      this.dedupeTimestamps.set(dedupeKey, now);
    }

    this.totalAutoFixes += 1;
    const entry: AutoFixEvent = {
      id: this.nextFixId++,
      category,
      message,
      timestamp: now,
    };
    this.recentFixes.unshift(entry);
    if (this.recentFixes.length > MAX_RECENT_FIXES) {
      this.recentFixes.length = MAX_RECENT_FIXES;
    }
    return true;
  }

  public markWebglContextLost(): void {
    this.webglStatus = 'context_lost';
    this.recordAutoFix('render', 'Contexto WebGL interrompido — aguardando recuperação segura.', 'webgl_lost');
  }

  public markWebglContextRestored(): { tierChanged: boolean; budget: PerformanceBudget } {
    this.webglStatus = 'recovered';
    const prev = this.activeTier;
    if (this.preferredMode === 'auto' && this.activeTier === 'high') {
      this.activeTier = 'balanced';
    }
    this.transitionCooldown = 3.0;
    this.recordAutoFix(
      'render',
      'Contexto gráfico WebGL restaurado e iluminação/resolução reajustadas automaticamente.',
      'webgl_restored'
    );
    return {
      tierChanged: prev !== this.activeTier,
      budget: this.getBudget(),
    };
  }

  public recordManualAudit(summary: string): void {
    this.lastAuditAt = Date.now();
    this.lastAuditSummary = summary;
  }

  public getSnapshot(): EngineHealthSnapshot {
    const safeFrameMs = Math.max(1, Math.min(250, this.emaFrameMs));
    return {
      preferredMode: this.preferredMode,
      activeTier: this.activeTier,
      fpsAverage: Math.min(120, Math.round(1000 / safeFrameMs)),
      frameTimeMs: Math.round(safeFrameMs * 10) / 10,
      webglStatus: this.webglStatus,
      totalAutoFixes: this.totalAutoFixes,
      recentFixes: this.recentFixes.slice(),
      lastAuditAt: this.lastAuditAt,
      lastAuditSummary: this.lastAuditSummary,
    };
  }
}
