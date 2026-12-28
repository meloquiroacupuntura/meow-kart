import { Globe, Play, Settings, Trophy, User as UserIcon } from 'lucide-react';
import type { PublicRoomSummary } from '../game/netClient';
import { trackName } from '../game/trackCatalog';

interface TitleScreenProps {
  progress: number;
  stageLabel: string;
  ready: boolean;
  error: string | null;
  playerLabel: string;
  signedIn: boolean;
  onPlay: () => void;
  onSettings: () => void;
  onRanking: () => void;
  onAccount: () => void;
  onRetry: () => void;
  /** Sala aberta mais recente, para quem ainda está na tela inicial */
  room: PublicRoomSummary | null;
  onJoinRoom: (code: string) => void;
}

const SECONDARY_BUTTON =
  'flex-1 flex items-center justify-center gap-2 rounded-2xl border-[3px] border-[#0F172A] bg-[#1B283A] hover:bg-[#25364D] px-4 py-3 font-display font-extrabold text-sm sm:text-base text-white shadow-[0_5px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] cursor-pointer focus-visible:outline-3 focus-visible:outline-[#7DD3FC]';

/** Tela inicial: carrega o jogo inteiro e já oferece Jogar, Configurações e Ranking. */
export function TitleScreen({
  progress,
  stageLabel,
  ready,
  error,
  playerLabel,
  signedIn,
  onPlay,
  onSettings,
  onRanking,
  onAccount,
  onRetry,
  room,
  onJoinRoom,
}: TitleScreenProps) {
  const pct = ready ? 100 : Math.max(1, Math.min(99, Math.round(progress)));

  return (
    <div className="pointer-events-auto absolute inset-0 z-[35] overflow-y-auto safe-hud-pad">
      {/* Fundo opaco enquanto carrega; depois revela a pista 3D ao vivo */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 bg-[#0B1836] transition-opacity duration-700 motion-reduce:transition-none ${
          ready ? 'opacity-0' : 'opacity-100'
        }`}
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-t from-[#0B1836] via-[#0B1836]/45 to-[#0B1836]/20"
      />

      <div className="relative min-h-full flex flex-col items-center justify-between gap-6 py-4 sm:py-8">
        <h1 className="font-display font-extrabold text-center leading-[0.86] tracking-tight text-[clamp(3.4rem,13vmin,7.5rem)] text-[#FACC15] [text-shadow:0_6px_0_#0F172A]">
          Meow
          <span className="block text-white">Kart</span>
        </h1>

        <div className="w-full max-w-md flex flex-col gap-3">
          {room && (
            <div
              role="status"
              className="flex items-center gap-3 rounded-2xl border-[3px] border-[#0F172A] bg-[#0F1826] px-4 py-2.5 text-sm font-semibold text-white"
            >
              <Globe className="w-5 h-5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{room.hostName} abriu uma sala</span>
                <span className="block truncate text-xs text-[#7DD3FC] tabular-nums">
                  {trackName(room.trackId)}, {room.playerCount} de {room.maxPlayers} jogadores
                </span>
              </span>
              <button
                type="button"
                disabled={!ready}
                onClick={() => onJoinRoom(room.code)}
                className="shrink-0 rounded-xl border-2 border-[#0F172A] bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-50 px-3.5 py-2 font-display font-extrabold text-[#0F172A] cursor-pointer disabled:cursor-progress"
              >
                Entrar
              </button>
            </div>
          )}
          {error ? (
            <div
              role="alert"
              className="rounded-2xl border-[3px] border-[#0F172A] bg-[#2A1419] px-4 py-3 text-sm font-semibold text-[#FCA5A5]"
            >
              {error}
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 block rounded-xl bg-[#FACC15] px-4 py-2 font-display font-extrabold text-[#0F172A] cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          ) : (
            /* O próprio botão Jogar é a barra de carregamento */
            <button
              type="button"
              disabled={!ready}
              onClick={onPlay}
              className={`relative w-full overflow-hidden rounded-2xl border-[3px] border-[#0F172A] py-4 font-display font-extrabold text-2xl shadow-[0_6px_0_#0F172A] focus-visible:outline-3 focus-visible:outline-white ${
                ready
                  ? 'text-[#0F172A] cursor-pointer active:translate-y-0.5 active:shadow-[0_3px_0_#0F172A]'
                  : 'bg-[#1B283A] text-white cursor-progress'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-0 origin-left transition-transform duration-200 ease-out motion-reduce:transition-none ${
                  ready ? 'bg-[#FACC15] hover:bg-[#FDE047]' : 'bg-[#B45309]'
                }`}
                style={{ transform: `scaleX(${pct / 100})` }}
              />
              <span className="pointer-events-none relative flex items-center justify-center gap-2.5 tabular-nums">
                {ready ? <Play className="w-6 h-6 fill-current" /> : null}
                {ready ? 'Jogar' : `Carregando ${pct}%`}
              </span>
            </button>
          )}

          <div className="flex gap-3">
            <button type="button" onClick={onSettings} className={SECONDARY_BUTTON}>
              <Settings className="w-5 h-5 shrink-0" />
              Configurações
            </button>
            <button type="button" onClick={onRanking} className={SECONDARY_BUTTON}>
              <Trophy className="w-5 h-5 shrink-0 text-[#FACC15]" />
              Ranking
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 min-h-8 text-sm font-semibold text-sky-100">
            <span role="status" className="truncate">
              {ready || error ? '' : stageLabel}
            </span>
            <button
              type="button"
              onClick={onAccount}
              className="shrink-0 flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-white/10 cursor-pointer"
            >
              <UserIcon className="w-4 h-4" />
              {signedIn ? playerLabel : 'Entrar com Google'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
