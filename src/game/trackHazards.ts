import type { TrackHazardSettings } from './types';

const TRACK_HAZARDS_STORAGE_KEY = 'meow_kart_track_hazards_v1';

export const DEFAULT_TRACK_HAZARDS: TrackHazardSettings = {
  oil: true,
  water: true,
  yarn: true,
  storm: true,
  traps: true,
};

/** Só um `false` explícito desliga: campo ausente ou inválido (sala antiga, dado corrompido) fica ligado. */
export function parseTrackHazards(raw: unknown): TrackHazardSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    oil: src.oil !== false,
    water: src.water !== false,
    yarn: src.yarn !== false,
    storm: src.storm !== false,
    traps: src.traps !== false,
  };
}

export function loadTrackHazards(): TrackHazardSettings {
  try {
    return parseTrackHazards(JSON.parse(localStorage.getItem(TRACK_HAZARDS_STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_TRACK_HAZARDS };
  }
}

export function saveTrackHazards(settings: TrackHazardSettings): void {
  try {
    localStorage.setItem(TRACK_HAZARDS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}
