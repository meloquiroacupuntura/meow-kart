import { Droplet, Flame, Tornado, Volleyball, Waves } from 'lucide-react';
import type { TrackHazardSettings, TrackId } from '../game/types';

const HAZARDS: Array<{
  id: keyof TrackHazardSettings;
  label: string;
  name: string;
  icon: typeof Droplet;
  tint: string;
  only?: TrackId;
}> = [
  { id: 'oil', label: 'Óleo', name: 'Manchas de óleo na pista', icon: Droplet, tint: 'text-[#D8B4FE]' },
  { id: 'water', label: 'Água', name: 'Poças de água na pista', icon: Waves, tint: 'text-[#38BDF8]' },
  { id: 'yarn', label: 'Novelos', name: 'Novelos gigantes caindo do céu', icon: Volleyball, tint: 'text-[#FB7185]' },
  { id: 'storm', label: 'Tempestade', name: 'Tempestade de areia', icon: Tornado, tint: 'text-[#FBBF24]', only: 'deserto' },
  { id: 'traps', label: 'Armadilhas', name: 'Patas, pedras, chamas e vento', icon: Flame, tint: 'text-[#FB923C]', only: 'deserto' },
];

export const hazardsOfTrack = (trackId: TrackId) => HAZARDS.filter((h) => !h.only || h.only === trackId);

/** Interruptores independentes dos perigos da pista (seleção solo e sala online). */
export function TrackHazardToggles({
  hazards,
  trackId,
  canChange,
  onChange,
}: {
  hazards: TrackHazardSettings;
  trackId: TrackId;
  canChange: boolean;
  onChange: (patch: Partial<TrackHazardSettings>) => void;
}) {
  return (
    <div
      id="track-hazard-options"
      role="group"
      aria-label="Perigos da pista"
      className="max-sm:w-full min-w-0"
      onKeyDown={(e) => {
        // O motor cancela o Espaço na janela; sem isto ele não aciona o interruptor focado.
        if (e.code === 'Space') e.stopPropagation();
      }}
    >
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0E1624] rounded-xl border-2 border-[#0F172A]">
        {hazardsOfTrack(trackId).map(({ id, label, name, icon: Icon, tint }) => {
          const isOn = hazards[id];
          return (
            <button
              key={id}
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-label={name}
              disabled={!canChange}
              onClick={() => onChange({ [id]: !isOn })}
              className={`max-sm:flex-1 min-h-10 sm:min-h-8 flex items-center justify-center gap-1 px-1.5 rounded-lg text-left font-display whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#FACC15] ${
                isOn ? 'bg-[#1B2D44] text-white' : 'text-white/75'
              } ${canChange ? 'hover:bg-[#25364D] cursor-pointer' : 'cursor-not-allowed'}`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isOn ? tint : 'text-[#64748B]'}`} aria-hidden="true" />
              <span className="flex flex-col leading-none gap-0.5">
                <span className="text-xs leading-none font-extrabold">{label}</span>
                <span className={`text-[10px] leading-none font-bold ${isOn ? 'text-[#6EE7B7]' : 'text-[#CBD5E1]'}`}>
                  {isOn ? 'Ligado' : 'Desligado'}
                </span>
              </span>
              {canChange && (
                <span
                  aria-hidden="true"
                  className={`relative w-6 h-3.5 rounded-full border border-[#0F172A] shrink-0 transition-colors ${
                    isOn ? 'bg-[#34D399]' : 'bg-[#475569]'
                  }`}
                >
                  <span
                    className={`absolute top-px left-px w-2.5 h-2.5 rounded-full bg-white transition-transform ${
                      isOn ? 'translate-x-2.5' : ''
                    }`}
                  />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!canChange && (
        <p className="mt-1 px-1 text-[11px] font-semibold text-[#CBD5E1]">Só o anfitrião da sala muda os perigos.</p>
      )}
    </div>
  );
}
