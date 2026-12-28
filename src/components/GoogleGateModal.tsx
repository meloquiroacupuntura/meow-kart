import { useEffect, useState } from 'react';
import { Check, LogOut, Trophy, User as UserIcon, X } from 'lucide-react';
import { PLAYABLE_CHARACTERS } from '../game/characters';
import {
  sanitizeNickname,
  type PlayerCloudProfile,
} from '../game/leaderboardService';
import { CatAvatar } from './HudKit';

function formatStatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function GoogleLogoSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v2.98h3.88c2.27-2.09 3.54-5.17 3.54-8.8z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.93l-3.88-2.98c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.08C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29c-.24-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.63H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.37l3.99-3.08z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.63l3.99 3.08c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

interface GoogleGateModalProps {
  mode: 'gate' | 'profile';
  authReady: boolean;
  isSignedIn: boolean;
  needsNameSetup: boolean;
  defaultDisplayName: string;
  photoURL: string;
  profile: PlayerCloudProfile | null;
  authError: string | null;
  busy: boolean;
  onSignInGoogle: () => void;
  onSaveProfileName: (displayName: string) => Promise<void>;
  onSignOut: () => void;
  onPlayAsGuest?: () => void;
  onClose?: () => void;
}

export function GoogleGateModal({
  mode,
  authReady,
  isSignedIn,
  needsNameSetup,
  defaultDisplayName,
  photoURL,
  profile,
  authError,
  busy,
  onSignInGoogle,
  onSaveProfileName,
  onSignOut,
  onPlayAsGuest,
  onClose,
}: GoogleGateModalProps) {
  const [nameInput, setNameInput] = useState(defaultDisplayName);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setNameInput(defaultDisplayName);
  }, [defaultDisplayName]);

  const cleanName = sanitizeNickname(nameInput);

  const handleConfirmName = async () => {
    if (savingName) return;
    if (cleanName.length < 2) {
      setNameError('Digite um nome de piloto com pelo menos 2 letras.');
      return;
    }
    setSavingName(true);
    setNameError(null);
    try {
      await onSaveProfileName(cleanName);
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 1800);
    } catch (err) {
      const msg =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Não foi possível salvar seu nome agora. Tente novamente.';
      setNameError(msg);
    } finally {
      setSavingName(false);
    }
  };

  if (mode === 'gate' && !authReady) {
    return (
      <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center safe-hud-pad bg-[#0B1220]/78">
        <div className="bg-gradient-to-b from-[#233246] to-[#131D2B] border-[3px] border-[#0F172A] rounded-[24px] px-6 py-5 shadow-[0_10px_0_rgba(10,14,24,0.88)] text-center text-white">
          <div className="font-display font-extrabold text-lg text-[#FACC15]">Meow Kart</div>
          <p className="text-xs font-semibold text-[#CBD5E1] mt-1">
            Sincronizando sua conta Google...
          </p>
          {onPlayAsGuest && (
            <button
              type="button"
              onClick={onPlayAsGuest}
              className="mt-4 w-full px-4 py-3 rounded-2xl border-[3px] border-[#0F172A] bg-[#334155] hover:bg-[#475569] text-white font-display font-extrabold text-sm sm:text-base shadow-[0_5px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] cursor-pointer"
            >
              Jogar como visitante
            </button>
          )}
        </div>
      </div>
    );
  }

  const totalWins = profile
    ? profile.winsByPilot.pilot_1 +
      profile.winsByPilot.pilot_2 +
      profile.winsByPilot.pilot_3 +
      profile.winsByPilot.pilot_4
    : 0;

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center safe-hud-pad bg-[#0B1220]/80"
      onClick={(e) => {
        if (onClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto mobile-scroll-y bg-gradient-to-b from-[#25354A] to-[#131D2B] border-[3px] border-[#0F172A] rounded-[26px] p-5 sm:p-6 shadow-[0_12px_0_rgba(10,14,24,0.9)] text-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-display font-extrabold uppercase tracking-wider text-[#FDE68A]">
              <Trophy className="w-3.5 h-3.5 text-[#FACC15]" />
              {mode === 'profile' ? 'Conta Google Sincronizada' : 'Meow Kart · Grand Prix'}
            </div>
            <h2 className="font-display font-extrabold text-2xl sm:text-[26px] leading-tight text-white mt-0.5 drop-shadow-[0_2px_0_#0F172A]">
              {mode === 'profile'
                ? profile?.displayName || 'Seu Perfil'
                : !isSignedIn
                  ? 'Como você quer jogar?'
                  : 'Escolha seu Nome de Piloto'}
            </h2>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="w-8 h-8 rounded-full bg-[#334155] hover:bg-[#475569] border-2 border-[#0F172A] flex items-center justify-center text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* STEP 1: Sign In with Google */}
        {!isSignedIn ? (
          <div className="mt-4">
            <p className="text-xs sm:text-sm font-semibold text-[#CBD5E1] leading-relaxed">
              Com a conta Google, seus recordes vão para o{' '}
              <span className="text-[#FDE68A] font-bold">Ranking Online</span> e aparecem em qualquer
              aparelho. Como visitante, você joga na hora e os recordes ficam só neste aparelho.
            </p>

            <button
              type="button"
              disabled={busy}
              onClick={onSignInGoogle}
              className="mt-5 w-full flex items-center justify-center gap-3 px-4 py-3.5 rounded-2xl border-[3px] border-[#0F172A] bg-white hover:bg-[#F8FAFC] disabled:opacity-60 text-[#0F172A] font-display font-extrabold text-sm sm:text-base shadow-[0_5px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              <GoogleLogoSvg className="w-5 h-5 shrink-0" />
              <span>{busy ? 'Conectando...' : 'Entrar com conta Google'}</span>
            </button>

            {onPlayAsGuest && (
            <button
              type="button"
              onClick={onPlayAsGuest}
              className="mt-3 w-full px-4 py-3 rounded-2xl border-[3px] border-[#0F172A] bg-[#334155] hover:bg-[#475569] text-white font-display font-extrabold text-sm sm:text-base shadow-[0_5px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] cursor-pointer"
            >
              Jogar como visitante
            </button>
            )}

            {authError && (
              <div className="mt-3 px-3 py-2 rounded-xl bg-[#2A1419] border border-[#EF4444]/60 text-xs font-semibold text-[#FCA5A5]">
                {authError}
              </div>
            )}
          </div>
        ) : (
          /* STEP 2: Confirm / Edit Racing Name + Synced Cloud Profile */
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex items-center gap-3 bg-[#0E1624] border-2 border-[#0F172A] rounded-2xl p-3">
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={cleanName || 'Foto do piloto'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full border-2 border-[#FACC15] object-cover shrink-0 bg-[#1E293B]"
                />
              ) : (
                <div className="w-12 h-12 rounded-full border-2 border-[#FACC15] bg-[#1E293B] flex items-center justify-center text-[#FACC15] shrink-0">
                  <UserIcon className="w-6 h-6" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <label className="block text-[11px] font-display font-bold text-[#94A3B8] mb-1">
                  Seu nome de piloto no Ranking Online
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleConfirmName();
                  }}
                  placeholder="Ex: Relâmpago"
                  maxLength={18}
                  autoFocus={needsNameSetup}
                  className="w-full bg-[#1B283A] border-2 border-[#0F172A] rounded-xl px-3 py-1.5 text-sm font-bold text-white placeholder:text-white/35 focus:outline-none focus:border-[#FACC15]"
                />
              </div>
            </div>

            {nameError && (
              <div className="px-3 py-2 rounded-xl bg-[#2A1419] border border-[#EF4444]/60 text-xs font-semibold text-[#FCA5A5]">
                {nameError}
              </div>
            )}

            {/* Profile Stats Grid (shown in Profile modal) */}
            {mode === 'profile' && profile && (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-[#0E1624] border-2 border-[#0F172A] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] font-display font-bold uppercase text-[#94A3B8]">
                      Melhor Volta
                    </div>
                    <div className="font-mono font-extrabold text-sm text-[#FDE047] mt-0.5 tabular-nums">
                      {formatStatTime(profile.bestLapSec)}
                    </div>
                  </div>
                  <div className="bg-[#0E1624] border-2 border-[#0F172A] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] font-display font-bold uppercase text-[#94A3B8]">
                      Melhor Corrida
                    </div>
                    <div className="font-mono font-extrabold text-sm text-[#7DD3FC] mt-0.5 tabular-nums">
                      {formatStatTime(profile.bestRaceSec)}
                    </div>
                  </div>
                  <div className="bg-[#0E1624] border-2 border-[#0F172A] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] font-display font-bold uppercase text-[#94A3B8]">
                      Vitórias
                    </div>
                    <div className="font-display font-extrabold text-sm text-[#34D399] mt-0.5 tabular-nums">
                      {totalWins}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {PLAYABLE_CHARACTERS.map((pilot) => (
                    <div
                      key={pilot.id}
                      className="bg-[#0E1624] border border-[#0F172A] rounded-xl px-2 py-1.5 flex flex-col items-center gap-0.5"
                    >
                      <CatAvatar name={pilot.name} color={pilot.primaryColor} size={22} />
                      <span className="text-[10px] font-display font-bold text-white/85 truncate max-w-full">
                        {pilot.name}
                      </span>
                      <span className="text-[10px] font-mono font-extrabold text-[#FDE68A] tabular-nums">
                        {profile.winsByPilot[pilot.id]}v
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                disabled={savingName || cleanName.length < 2}
                onClick={() => void handleConfirmName()}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-[3px] border-[#0F172A] bg-gradient-to-b from-[#FDE047] to-[#EAB308] hover:brightness-105 disabled:opacity-45 text-[#0F172A] font-display font-extrabold text-sm shadow-[0_4px_0_#0F172A] active:translate-y-0.5 transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {savedFeedback ? <Check className="w-4 h-4 stroke-[2.75]" /> : null}
                <span>
                  {savingName
                    ? 'Salvando...'
                    : savedFeedback
                      ? 'Nome salvo!'
                      : mode === 'profile'
                        ? 'Salvar nome'
                        : 'Confirmar e Jogar'}
                </span>
              </button>

              <button
                type="button"
                disabled={busy || savingName}
                onClick={onSignOut}
                className="px-3.5 py-3 rounded-2xl border-[2.5px] border-[#0F172A] bg-[#1E293B] hover:bg-[#334155] text-white/85 hover:text-white font-display font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-[0_3px_0_#0F172A] active:translate-y-0.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Trocar conta</span>
              </button>
            </div>
            {onPlayAsGuest && (
            <button
              type="button"
              onClick={onPlayAsGuest}
              className=" w-full px-4 py-3 rounded-2xl border-[3px] border-[#0F172A] bg-[#334155] hover:bg-[#475569] text-white font-display font-extrabold text-sm sm:text-base shadow-[0_5px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] cursor-pointer"
            >
              Jogar como visitante
            </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
