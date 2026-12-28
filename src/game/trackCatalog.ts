import type { TrackId } from './types';
import type { TrackData } from './trackCore';
import { buildTrackAndScenery } from './trackBuilder';
import { buildDesertTrack } from './desertTrack';

export interface TrackInfo {
  id: TrackId;
  name: string;
  tagline: string;
}

export const TRACKS: readonly TrackInfo[] = [
  { id: 'vale', name: 'Vale dos Gatos', tagline: 'Torre de sisal, rio e ponte de madeira' },
  { id: 'deserto', name: 'Deserto da Esfinge', tagline: 'Túnel da esfinge, salto da pirâmide e tempestade' },
];

export const trackName = (id: TrackId): string => TRACKS.find((t) => t.id === id)?.name ?? TRACKS[0].name;

const STORAGE_KEY = 'meow_kart_track_v1';

export const isTrackId = (value: unknown): value is TrackId => TRACKS.some((t) => t.id === value);

export function loadPreferredTrack(): TrackId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isTrackId(saved) ? saved : 'vale';
  } catch {
    return 'vale';
  }
}

export function savePreferredTrack(id: TrackId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // sem armazenamento: a escolha vale só nesta visita
  }
}

export function buildTrack(id: TrackId, ...args: Parameters<typeof buildTrackAndScenery>): TrackData {
  return id === 'deserto' ? buildDesertTrack(...args) : buildTrackAndScenery(...args);
}
