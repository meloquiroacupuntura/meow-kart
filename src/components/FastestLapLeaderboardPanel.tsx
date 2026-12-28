import { Crown, Trophy, X } from 'lucide-react';
import { CatAvatar } from './HudKit';
import {
  sanitizeNickname,
  toNicknameKey,
  type FastestLapEntry,
} from '../game/leaderboardService';

function formatLapTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

interface FastestLapLeaderboardPanelProps {
  entries: FastestLapEntry[];
  loading: boolean;
  error: string | null;
  currentUserId: string | null;
  nickname: string;
  onClose: () => void;
  variant: 'modal' | 'side';
  /** Visitante: mostra os tempos deste aparelho em vez do ranking da nuvem. */
  local?: boolean;
}

export function FastestLapLeaderboardPanel({
  entries,
  loading,
  error,
  currentUserId,
  nickname,
  onClose,
  variant,
  local = false,
}: FastestLapLeaderboardPanelProps) {
  const currentNickKey =
    sanitizeNickname(nickname).length >= 2 ? toNicknameKey(sanitizeNickname(nickname)) : '';

  const rankBadgeClass = (idx: number): string => {
    if (idx === 0) return 'bg-[#FACC15] text-[#0F172A] border-[#0F172A]';
    if (idx === 1) return 'bg-[#E2E8F0] text-[#0F172A] border-[#0F172A]';
    if (idx === 2) return 'bg-[#F59E0B] text-[#0F172A] border-[#0F172A]';
    return 'bg-[#1E293B] text-[#CBD5E1] border-[#0F172A]';
  };

  const cardBody = (
    <div
      className={`w-full bg-gradient-to-b from-[#233246] to-[#131D2B] border-[3px] border-[#0F172A] rounded-[24px] shadow-[0_10px_0_rgba(10,14,24,0.88)] text-white flex flex-col overflow-hidden ${
        variant === 'modal' ? 'max-w-md max-h-[86dvh]' : 'max-w-[330px] max-h-[58dvh]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b-2 border-[#0F172A]/80 bg-[#1B283A]/70 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-b from-[#FDE047] to-[#D97706] border-2 border-[#0F172A] flex items-center justify-center text-[#0F172A] shadow-[0_2px_0_#0F172A] shrink-0">
            <Trophy className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-extrabold text-base sm:text-lg leading-tight text-[#FACC15] truncate drop-shadow-[0_1.5px_0_#0F172A]">
              {local ? 'Ranking deste aparelho' : 'Ranking Online'}
            </h2>
            <p className="text-[11px] font-semibold text-[#CBD5E1] leading-none mt-0.5 truncate">
              {local ? 'Top 10 voltas · entre com Google para o online' : 'Top 10 · Volta Mais Rápida (automático)'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar ranking"
          className="w-8 h-8 rounded-full bg-[#334155] hover:bg-[#475569] border-2 border-[#0F172A] flex items-center justify-center text-white shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Top 10 List */}
      <div className="p-3 overflow-y-auto mobile-scroll-y flex-1">
        {loading ? (
          <div className="py-8 text-center text-xs font-semibold text-[#94A3B8]">
            Carregando ranking online...
          </div>
        ) : error ? (
          <div className="py-6 px-3 text-center text-xs font-semibold text-[#FCA5A5] bg-[#1E1418]/70 border border-[#7F1D1D] rounded-xl">
            {error}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-7 px-3 text-center">
            <div className="text-sm font-display font-extrabold text-[#FDE68A]">
              Pista pronta para o 1º recorde!
            </div>
            <p className="text-xs font-semibold text-[#94A3B8] mt-1">
              Complete 3 voltas e seu melhor tempo entra aqui automaticamente.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {entries.map((entry, idx) => {
              const isMe = Boolean(
                (currentUserId && entry.userId && entry.userId === currentUserId) ||
                  (!entry.userId && currentNickKey && entry.nicknameKey === currentNickKey)
              );
              return (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border-2 transition-colors ${
                    isMe
                      ? 'bg-gradient-to-r from-[#FEF3C7] to-[#FDE68A] border-[#0F172A] text-[#0F172A]'
                      : idx === 0
                        ? 'bg-gradient-to-r from-[#2D2512] to-[#1D2433] border-[#CA8A04]/80 text-white'
                        : 'bg-[#101826] border-[#0F172A] text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg border text-[11px] font-display font-extrabold flex items-center justify-center shrink-0 tabular-nums ${rankBadgeClass(
                        idx
                      )}`}
                    >
                      {idx === 0 ? <Crown className="w-3.5 h-3.5" /> : `${idx + 1}º`}
                    </span>

                    {entry.photoURL ? (
                      <img
                        src={entry.photoURL}
                        alt={entry.nickname}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full border border-[#0F172A] object-cover shrink-0 bg-[#1E293B]"
                      />
                    ) : (
                      <CatAvatar
                        name={entry.pilotName}
                        color={entry.pilotColor}
                        size={24}
                        className="shrink-0"
                      />
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display font-extrabold text-xs sm:text-sm leading-tight truncate">
                          {entry.nickname}
                        </span>
                        {isMe && (
                          <span className="text-[9px] uppercase font-display font-extrabold px-1.5 py-0.5 rounded bg-[#0F172A] text-[#FACC15] leading-none shrink-0">
                            Você
                          </span>
                        )}
                      </div>
                      <div
                        className={`flex items-center gap-1 text-[10px] font-semibold leading-tight truncate ${
                          isMe ? 'text-[#78350F]' : 'text-[#94A3B8]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full border border-[#0F172A] shrink-0"
                          style={{ backgroundColor: entry.pilotColor }}
                        />
                        <span className="truncate">{entry.pilotName}</span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={`font-mono font-extrabold text-xs sm:text-sm tabular-nums shrink-0 ${
                      isMe
                        ? 'text-[#78350F]'
                        : idx === 0
                          ? 'text-[#FDE047]'
                          : 'text-[#7DD3FC]'
                    }`}
                  >
                    {formatLapTime(entry.bestLapSec)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (variant === 'side') {
    return (
      <div className="pointer-events-auto fixed top-16 sm:top-20 right-3 sm:right-5 z-30 w-[calc(100vw-24px)] max-w-[330px]">
        {cardBody}
      </div>
    );
  }

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center safe-hud-pad bg-[#0B0F17]/82"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {cardBody}
    </div>
  );
}
