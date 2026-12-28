import { Mountain, Pyramid } from 'lucide-react';
import { TRACKS } from '../game/trackCatalog';
import type { TrackId } from '../game/types';

const LOOK: Record<TrackId, { icon: typeof Pyramid; active: string }> = {
  vale: { icon: Mountain, active: 'bg-[#34D399]' },
  deserto: { icon: Pyramid, active: 'bg-[#FBBF24]' },
};

/** Escolha da pista (solo, ou o anfitrião da sala online). */
export function TrackPicker({
  value,
  canChange,
  onChange,
}: {
  value: TrackId;
  canChange: boolean;
  onChange: (id: TrackId) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Pista"
      title={canChange ? undefined : 'Só o anfitrião da sala escolhe a pista'}
      className="max-sm:w-full inline-flex items-center gap-1 p-1 bg-[#0E1624] border-2 border-[#0F172A] rounded-xl"
      onKeyDown={(e) => {
        // O motor cancela o Espaço na janela; sem isto ele não aciona o botão focado.
        if (e.code === 'Space') e.stopPropagation();
      }}
    >
      {TRACKS.map((track) => {
        const { icon: Icon, active } = LOOK[track.id];
        const isActive = track.id === value;
        return (
          <button
            key={track.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={track.tagline}
            disabled={!canChange && !isActive}
            onClick={() => canChange && !isActive && onChange(track.id)}
            className={`max-sm:flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-display font-extrabold rounded-lg whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#FACC15] ${
              isActive
                ? `${active} text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]`
                : canChange
                  ? 'text-[#CBD5E1] hover:text-white cursor-pointer'
                  : 'text-white/35 cursor-not-allowed'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            {track.name}
          </button>
        );
      })}
    </div>
  );
}
