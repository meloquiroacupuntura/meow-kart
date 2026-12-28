import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Award,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Flag,
  Flame,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  RotateCcw,
  Shield,
  Smartphone,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { CAT_ITEM_META } from '../game/catItems';
import type {
  AlertEvent,
  AlertKind,
  CatItemKind,
  KartInput,
  RaceMedal,
  RaceStanding,
  RaceSummary,
  SurfaceType,
  WeatherKind,
} from '../game/types';

function formatTimeShort(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function getCatFurColor(name: string, fallbackColor: string): { fur: string; ear: string; stripe: string; isDark: boolean } {
  const lower = name.toLowerCase();
  if (lower.includes('tigrão') || lower.includes('tigrao') || lower.includes('nene')) {
    return { fur: '#F59E42', ear: '#FBC2B5', stripe: '#C25E14', isDark: false };
  }
  if (lower.includes('luna') || lower.includes('banguela')) {
    return { fur: '#333A48', ear: '#B695A2', stripe: '#1E2430', isDark: true };
  }
  if (lower.includes('harry')) {
    return { fur: '#64748B', ear: '#6EE7B7', stripe: '#334155', isDark: false };
  }
  if (lower.includes('ozzy')) {
    return { fur: '#4C3D6E', ear: '#C4B5FD', stripe: '#2E1F4F', isDark: true };
  }
  return { fur: fallbackColor, ear: '#F3B4A4', stripe: '#1E293B', isDark: false };
}

/** Cute dynamic SVG cat portrait used in Leaderboard, Pilot Cards & Minimap markers */
export function CatAvatar({
  name,
  color,
  size = 24,
  className = '',
}: {
  name: string;
  color: string;
  size?: number;
  className?: string;
}) {
  const p = getCatFurColor(name, color);
  const eyeColor = p.isDark ? '#FACC15' : '#1E293B';
  const cheek = p.isDark ? 'rgba(244,114,182,0.35)' : 'rgba(251,113,133,0.45)';
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      {/* Ears */}
      <path d="M8 17 L6 5 L17 11 Z" fill={p.fur} stroke="#141C2B" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M32 17 L34 5 L23 11 Z" fill={p.fur} stroke="#141C2B" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M9.5 14 L8.5 8.5 L14.5 12 Z" fill={p.ear} />
      <path d="M30.5 14 L31.5 8.5 L25.5 12 Z" fill={p.ear} />
      {/* Head */}
      <ellipse cx="20" cy="23" rx="14.5" ry="12.5" fill={p.fur} stroke="#141C2B" strokeWidth="2.4" />
      {/* Forehead tabby stripes */}
      {!p.isDark && (
        <g stroke={p.stripe} strokeWidth="2" strokeLinecap="round" opacity="0.85">
          <line x1="20" y1="12" x2="20" y2="16.5" />
          <line x1="15.5" y1="13" x2="16.5" y2="16.5" />
          <line x1="24.5" y1="13" x2="23.5" y2="16.5" />
        </g>
      )}
      {/* Cheeks */}
      <ellipse cx="12" cy="26" rx="2.6" ry="1.6" fill={cheek} />
      <ellipse cx="28" cy="26" rx="2.6" ry="1.6" fill={cheek} />
      {/* Eyes */}
      <circle cx="14.5" cy="22" r="2.6" fill={eyeColor} />
      <circle cx="25.5" cy="22" r="2.6" fill={eyeColor} />
      <circle cx="15.4" cy="21" r="0.9" fill="#FFFFFF" />
      <circle cx="26.4" cy="21" r="0.9" fill="#FFFFFF" />
      {/* Nose & smile */}
      <path d="M18.4 25 L21.6 25 L20 27 Z" fill="#F472B6" />
      <path
        d="M17.2 28 Q20 30.2 20 27.6 Q20 30.2 22.8 28"
        fill="none"
        stroke="#141C2B"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Whiskers */}
      <g stroke={p.isDark ? '#CBD5E1' : '#1E293B'} strokeWidth="1.3" strokeLinecap="round" opacity="0.85">
        <line x1="5" y1="23.5" x2="10" y2="24.5" />
        <line x1="4.5" y1="27" x2="10" y2="26.5" />
        <line x1="35" y1="23.5" x2="30" y2="24.5" />
        <line x1="35.5" y1="27" x2="30" y2="26.5" />
      </g>
    </svg>
  );
}

/** Tiny decorative paw SVG */
function PawIcon({ className = 'w-4 h-4', fill = 'currentColor' }: { className?: string; fill?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={fill} aria-hidden="true">
      <circle cx="6.2" cy="9.2" r="2.4" />
      <circle cx="10.2" cy="5.8" r="2.4" />
      <circle cx="14.8" cy="5.8" r="2.4" />
      <circle cx="18.5" cy="9.4" r="2.3" />
      <path d="M7.2 15.2 C7.2 11.8, 17.2 11.8, 17.2 15.2 C17.2 18.8, 14.5 19.6, 12.2 18.6 C9.8 19.6, 7.2 18.8, 7.2 15.2 Z" />
    </svg>
  );
}

/** Position Badge with golden crown, flanking cat paws, and live Top-2 leaderboard */
export function PositionBadge({
  position,
  totalRacers,
  standings,
}: {
  position: number;
  totalRacers: number;
  standings: RaceStanding[];
}) {
  const topTwo = standings.slice(0, 2);

  return (
    <div className="relative flex flex-col items-center select-none pt-5">
      {/* Flanking cute paw ears + golden crown */}
      <svg
        width="136"
        height="46"
        viewBox="0 0 136 46"
        className="absolute top-0 left-1/2 -translate-x-1/2 pointer-events-none z-10"
        aria-hidden="true"
      >
        {/* Left paw */}
        <g transform="translate(8, 10) rotate(-18)">
          <rect x="2" y="10" width="28" height="24" rx="12" fill="#475569" stroke="#0F172A" strokeWidth="2.8" />
          <ellipse cx="16" cy="24" rx="6.5" ry="5" fill="#F9A8B8" />
          <circle cx="9.5" cy="17" r="2.8" fill="#F9A8B8" />
          <circle cx="16" cy="14.5" r="2.8" fill="#F9A8B8" />
          <circle cx="22.5" cy="17" r="2.8" fill="#F9A8B8" />
        </g>
        {/* Right paw */}
        <g transform="translate(94, 2) rotate(18)">
          <rect x="2" y="10" width="28" height="24" rx="12" fill="#475569" stroke="#0F172A" strokeWidth="2.8" />
          <ellipse cx="16" cy="24" rx="6.5" ry="5" fill="#F9A8B8" />
          <circle cx="9.5" cy="17" r="2.8" fill="#F9A8B8" />
          <circle cx="16" cy="14.5" r="2.8" fill="#F9A8B8" />
          <circle cx="22.5" cy="17" r="2.8" fill="#F9A8B8" />
        </g>
        {/* Golden crown */}
        <path
          d="M47 32 L44 12 L58 20 L68 6 L78 20 L92 12 L89 32 Z"
          fill="#FBBF24"
          stroke="#0F172A"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect x="47" y="29" width="42" height="6" rx="2.5" fill="#F59E0B" stroke="#0F172A" strokeWidth="2.2" />
        <circle cx="68" cy="21" r="2.8" fill="#EF4444" />
        <circle cx="55" cy="23" r="1.9" fill="#38BDF8" />
        <circle cx="81" cy="23" r="1.9" fill="#38BDF8" />
      </svg>

      {/* Main position badge */}
      <div className="relative z-0 bg-gradient-to-b from-[#64748B] to-[#3B4B61] border-[3px] border-[#0F172A] rounded-2xl px-4 sm:px-6 py-1.5 sm:py-2 shadow-[0_6px_0_rgba(15,23,42,0.65)] min-w-[108px] sm:min-w-[136px] text-center">
        <div className="font-display font-extrabold leading-none tabular-nums flex items-baseline justify-center gap-0.5 pt-2">
          <span className="text-[32px] sm:text-[42px] text-[#FACC15] drop-shadow-[0_3px_0_#78350F]">{position}º</span>
          <span className="text-base sm:text-xl text-white/95 drop-shadow-[0_2px_0_#0F172A]">/{totalRacers}</span>
        </div>
      </div>
    </div>
  );
}

/** Dynamic cat-themed Live Race Standings Tower for the top-left HUD corner */
export function LiveStandingsTower({ standings }: { standings: RaceStanding[] }) {
  const prevPosRef = useRef<Record<string, { pos: number; delta: number; until: number }>>({});
  const now = performance.now();

  if (standings.length === 0) return null;

  // Detect live position changes for smooth ▲ / ▼ overtake indicators
  const deltas: Record<string, number> = {};
  for (let i = 0; i < standings.length; i++) {
    const row = standings[i];
    const prev = prevPosRef.current[row.id];
    if (!prev) {
      prevPosRef.current[row.id] = { pos: row.position, delta: 0, until: 0 };
      deltas[row.id] = 0;
    } else if (prev.pos !== row.position) {
      const d = prev.pos - row.position; // positive = moved UP (overtook!)
      prevPosRef.current[row.id] = { pos: row.position, delta: d, until: now + 2200 };
      deltas[row.id] = d;
    } else {
      deltas[row.id] = now < prev.until ? prev.delta : 0;
    }
  }

  // Keep stable React key order sorted by ID so CSS transform smoothly slides rows past each other!
  const stableRows = [...standings].sort((a, b) => a.id.localeCompare(b.id));
  const ROW_HEIGHT = 36;
  const ROW_GAP = 4;
  const listHeight = standings.length * ROW_HEIGHT + Math.max(0, standings.length - 1) * ROW_GAP;

  return (
    <div className="relative select-none w-[192px] sm:w-[238px] pt-2.5">
      {/* Subtle sculpted cat ears perched atop the standings board */}
      <svg
        width="100%"
        height="16"
        viewBox="0 0 238 16"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 pointer-events-none z-0"
        aria-hidden="true"
      >
        <path d="M18 16 L28 2 L46 16 Z" fill="#1E293B" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M25 14 L30 6.5 L39 14 Z" fill="#F9A8B8" opacity="0.88" />
        <path d="M192 16 L210 2 L220 16 Z" fill="#1E293B" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M199 14 L208 6.5 L213 14 Z" fill="#F9A8B8" opacity="0.88" />
      </svg>

      {/* Main themed board (solid dark obsidian — zero backdrop-blur over WebGL) */}
      <div className="relative z-10 bg-[#141D2D]/94 border-[2.5px] border-[#0F172A] rounded-2xl px-2 py-2 shadow-[0_6px_0_rgba(15,23,42,0.62)]">
        {/* Header bar */}
        <div className="flex items-center justify-between px-1.5 pb-1.5 mb-1.5 border-b border-white/10">
          <div className="flex items-center gap-1.5">
            <PawIcon className="w-3.5 h-3.5 text-[#FACC15]" />
            <span className="font-display font-extrabold text-[11px] tracking-wider uppercase text-white/95">
              Posições
            </span>
          </div>
          <span className="text-[10px] font-display font-bold text-[#FDE68A] tracking-wide uppercase">
            Ao Vivo
          </span>
        </div>

        {/* Animated rank container — rows slide via GPU transform when overtakes happen */}
        <div className="relative w-full" style={{ height: `${listHeight}px` }}>
          {stableRows.map((row) => {
            const rankIdx = Math.max(0, row.position - 1);
            const yOffset = rankIdx * (ROW_HEIGHT + ROW_GAP);
            const delta = deltas[row.id] ?? 0;
            const isLeader = row.position === 1;

            const rankBadgeClass =
              row.position === 1
                ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0F172A]'
                : row.position === 2
                  ? 'bg-gradient-to-b from-[#E2E8F0] to-[#94A3B8] text-[#0F172A]'
                  : row.position === 3
                    ? 'bg-gradient-to-b from-[#FDBA74] to-[#C2410C] text-white'
                    : 'bg-[#334155] text-white/90';

            return (
              <div
                key={row.id}
                style={{
                  height: `${ROW_HEIGHT}px`,
                  transform: `translate3d(0, ${yOffset}px, 0)`,
                }}
                className={`absolute left-0 right-0 flex items-center gap-1.5 px-1.5 rounded-xl border-2 transition-transform duration-300 ease-out will-change-transform ${
                  row.isPlayer
                    ? 'bg-gradient-to-r from-[#FEF3C7] via-[#FDE68A] to-[#FCD34D] border-[#0F172A] text-[#0F172A] shadow-[0_2px_0_rgba(15,23,42,0.5)] z-20'
                    : isLeader
                      ? 'bg-[#1E2B42]/95 border-[#F59E0B]/70 text-white z-10'
                      : 'bg-[#1B2538]/92 border-[#0F172A]/85 text-white z-0'
                }`}
              >
                {/* Position badge with leader crown */}
                <div
                  className={`relative w-6 h-6 rounded-lg flex items-center justify-center font-display font-extrabold text-[11px] leading-none shrink-0 border border-[#0F172A]/70 tabular-nums ${rankBadgeClass}`}
                >
                  {isLeader && (
                    <svg
                      width="12"
                      height="8"
                      viewBox="0 0 12 8"
                      className="absolute -top-2 left-1/2 -translate-x-1/2 drop-shadow-[0_1px_0_#0F172A]"
                      aria-hidden="true"
                    >
                      <path
                        d="M1 7 L1.5 2 L4.2 4.4 L6 1 L7.8 4.4 L10.5 2 L11 7 Z"
                        fill="#FACC15"
                        stroke="#0F172A"
                        strokeWidth="1.1"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                  {row.position}º
                </div>

                {/* Pilot color stripe + cat portrait */}
                <span
                  className="max-sm:hidden w-1 h-4 rounded-full shrink-0"
                  style={{ backgroundColor: row.color }}
                />
                <CatAvatar name={row.name} color={row.color} size={22} className="shrink-0" />

                {/* Pilot Name & Number */}
                <div className="min-w-0 flex-1 flex items-baseline gap-1">
                  <span className="font-display font-extrabold text-xs truncate leading-none">
                    {row.name}
                  </span>
                  {row.number && (
                    <span
                      className={`max-sm:hidden font-display font-bold text-[10px] leading-none shrink-0 tabular-nums ${
                        row.isPlayer ? 'text-[#78350F]' : 'text-white/60'
                      }`}
                    >
                      {row.number}
                    </span>
                  )}
                </div>

                {/* Overtake arrow + Live Gap / Leader badge */}
                <div className="flex items-center gap-1 shrink-0 tabular-nums">
                  {delta !== 0 && (
                    <span
                      className={`text-[10px] font-extrabold leading-none ${
                        delta > 0
                          ? row.isPlayer
                            ? 'text-[#047857]'
                            : 'text-[#34D399]'
                          : row.isPlayer
                            ? 'text-[#B91C1C]'
                            : 'text-[#FB7185]'
                      }`}
                    >
                      {delta > 0 ? '▲' : '▼'}
                    </span>
                  )}
                  <span
                    className={`font-mono font-bold text-[10px] leading-none px-1.5 py-0.5 rounded-md ${
                      row.finished
                        ? 'bg-[#10B981]/25 text-[#34D399]'
                        : isLeader
                          ? row.isPlayer
                            ? 'bg-[#78350F] text-[#FEF3C7]'
                            : 'bg-[#F59E0B]/25 text-[#FDE047]'
                          : row.isPlayer
                            ? 'bg-[#0F172A]/15 text-[#0F172A]'
                            : 'bg-white/8 text-white/75'
                    }`}
                  >
                    {row.finished ? 'FIM' : isLeader ? 'LÍDER' : `+${Math.max(1, Math.round(row.gapMeters))}m`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Lap counter badge topped with cute yarn ball + fish food can */
export function LapBadge({ lap, totalLaps }: { lap: number; totalLaps: number }) {
  return (
    <div className="relative flex flex-col items-center select-none pt-5">
      {/* Yarn ball & cat food can topper */}
      <svg
        width="88"
        height="40"
        viewBox="0 0 88 40"
        className="absolute top-0 left-1/2 -translate-x-1/2 pointer-events-none z-10"
        aria-hidden="true"
      >
        {/* Yarn ball */}
        <circle cx="24" cy="24" r="13.5" fill="#F97316" stroke="#0F172A" strokeWidth="2.6" />
        <path d="M14 19 Q24 14 34 22" fill="none" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
        <path d="M12 26 Q24 31 35 24" fill="none" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
        <path d="M22 11 Q28 24 20 36" fill="none" stroke="#FDBA74" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M13 33 Q6 36 4 30" fill="none" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" />
        {/* Cat food can */}
        <g transform="translate(46, 7) rotate(12)">
          <rect x="0" y="6" width="32" height="22" rx="4" fill="#94A3B8" stroke="#0F172A" strokeWidth="2.6" />
          <ellipse cx="16" cy="6" rx="16" ry="5.5" fill="#CBD5E1" stroke="#0F172A" strokeWidth="2.4" />
          <ellipse cx="16" cy="6" rx="11" ry="3.2" fill="#64748B" />
          <rect x="2" y="13" width="28" height="10" fill="#60A5FA" opacity="0.9" />
          {/* Tiny fish icon on label */}
          <path d="M10 18 Q16 14 21 18 Q16 22 10 18 Z M21 18 L24 15.5 L24 20.5 Z" fill="#F8FAFC" />
        </g>
      </svg>

      {/* Main circle */}
      <div className="w-[70px] h-[70px] sm:w-[84px] sm:h-[84px] rounded-full bg-gradient-to-b from-[#64748B] to-[#3B4B61] border-[3px] border-[#0F172A] shadow-[0_6px_0_rgba(15,23,42,0.65)] flex flex-col items-center justify-center pt-1.5 sm:pt-2">
        <div className="font-display font-extrabold text-2xl sm:text-3xl text-white leading-none tabular-nums drop-shadow-[0_2px_0_#0F172A]">
          {lap}
          <span className="text-sm sm:text-lg text-white/80">/{totalLaps}</span>
        </div>
        <div className="text-[9px] sm:text-[10px] font-display font-extrabold tracking-wider text-[#FDE68A] uppercase mt-0.5 leading-none">
          Volta
        </div>
      </div>
    </div>
  );
}

/** Cat-ear race timer badge with fishbones & best lap time */
export function TimerCatBadge({
  raceTime,
  bestLap,
}: {
  raceTime: number;
  bestLap: number | null;
}) {
  return (
    <div className="relative pt-3.5 select-none">
      {/* Cat ears behind timer pill */}
      <svg
        width="172"
        height="26"
        viewBox="0 0 172 26"
        className="absolute top-0 left-1/2 -translate-x-1/2 pointer-events-none z-0"
        aria-hidden="true"
      >
        <path d="M18 24 L26 2 L48 16 Z" fill="#526277" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M25 20 L29 8 L41 16 Z" fill="#CBD5E1" opacity="0.55" />
        <path d="M154 24 L146 2 L124 16 Z" fill="#526277" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M147 20 L143 8 L131 16 Z" fill="#CBD5E1" opacity="0.55" />
      </svg>

      <div className="relative z-10 bg-gradient-to-b from-[#5B6B82] to-[#3B4B61] border-[3px] border-[#0F172A] rounded-2xl px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.65)] min-w-[172px] text-center">
        {/* Decorative tiny fishbones on left & right */}
        <svg viewBox="0 0 28 12" className="w-6 h-3 absolute left-1.5 top-1.5 opacity-60" aria-hidden="true">
          <path d="M4 6 H22 M22 6 L26 2.5 M22 6 L26 9.5 M9 2.5 V9.5 M13 3 V9 M17 3.5 V8.5" stroke="#E2E8F0" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <svg viewBox="0 0 28 12" className="w-6 h-3 absolute right-1.5 top-1.5 opacity-60 scale-x-[-1]" aria-hidden="true">
          <path d="M4 6 H22 M22 6 L26 2.5 M22 6 L26 9.5 M9 2.5 V9.5 M13 3 V9 M17 3.5 V8.5" stroke="#E2E8F0" strokeWidth="1.5" strokeLinecap="round" />
        </svg>

        <div className="font-display font-extrabold text-[22px] text-white tabular-nums leading-tight drop-shadow-[0_2px_0_#0F172A]">
          {formatTimeShort(raceTime)}
        </div>
        <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-[#E2E8F0] tabular-nums leading-none mt-0.5">
          <PawIcon className="w-2.5 h-2.5 text-[#CBD5E1]" />
          <span>Melhor: {formatTimeShort(bestLap)}</span>
          <PawIcon className="w-2.5 h-2.5 text-[#CBD5E1]" />
        </div>
      </div>
    </div>
  );
}

/** Compact dynamic FPS badge matching the kit pill */
export function FpsCatPill({ fps }: { fps: number }) {
  const tone =
    fps >= 50
      ? 'text-[#4ADE80]'
      : fps >= 30
        ? 'text-[#FACC15]'
        : 'text-[#F87171]';
  return (
    <div
      className={`bg-[#1E293B]/92 border-2 border-[#0F172A] rounded-full px-3 py-1 shadow-md text-[11px] font-display font-extrabold tabular-nums leading-none ${tone}`}
    >
      {fps} FPS
    </div>
  );
}

/** Round comic cat-ear button for Pause and Mute */
export function RoundCatButton({
  onClick,
  ariaLabel,
  title,
  children,
}: {
  onClick: () => void;
  ariaLabel: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className="relative group w-11 h-11 flex items-center justify-center cursor-pointer transition-transform active:translate-y-0.5"
    >
      <svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        className="absolute inset-0 pointer-events-none"
        aria-hidden="true"
      >
        <path d="M8 20 L7 6 L19 13 Z" fill="#526277" stroke="#0F172A" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M36 20 L37 6 L25 13 Z" fill="#526277" stroke="#0F172A" strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx="22" cy="24" r="17" fill="#526277" stroke="#0F172A" strokeWidth="2.8" />
        <circle cx="22" cy="24" r="13.5" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
      </svg>
      <span className="relative z-10 text-white pt-1.5 group-hover:scale-110 transition-transform">
        {children}
      </span>
    </button>
  );
}

const SURFACE_LABELS: Partial<Record<SurfaceType, { label: string; text: string }>> = {
  grass: { label: 'Grama', text: 'text-[#A3E635]' },
  mud: { label: 'Lama', text: 'text-[#FDBA74]' },
  oil: { label: 'Óleo', text: 'text-[#D8B4FE]' },
  water: { label: 'Água rasa', text: 'text-[#7DD3FC]' },
  boost: { label: 'Turbo!', text: 'text-[#FDE047]' },
};
const DESERT_SURFACE_LABELS: typeof SURFACE_LABELS = {
  ...SURFACE_LABELS,
  grass: { label: 'Areia', text: 'text-[#FCD34D]' },
  mud: { label: 'Areia movediça', text: 'text-[#FDBA74]' },
};

const GAUGE_MAX = 220;
const GAUGE_START_DEG = -130;
const GAUGE_END_DEG = 130;
const GAUGE_SWEEP_DEG = GAUGE_END_DEG - GAUGE_START_DEG;
const GAUGE_CX = 96;
const GAUGE_CY = 96;
const GAUGE_ARC_R = 54;

function polarPt(cx: number, cy: number, r: number, degFromTop: number): { x: number; y: number } {
  const rad = ((degFromTop - 90) * Math.PI) / 180;
  return { x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r };
}

function gaugeArcPath(r: number, startDeg: number, endDeg: number): string {
  const s = polarPt(GAUGE_CX, GAUGE_CY, r, startDeg);
  const e = polarPt(GAUGE_CX, GAUGE_CY, r, endDeg);
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M${s.x.toFixed(2)} ${s.y.toFixed(2)} A${r} ${r} 0 ${large} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

function speedToDeg(speedKmh: number): number {
  const pct = Math.max(0, Math.min(1, speedKmh / GAUGE_MAX));
  return GAUGE_START_DEG + pct * GAUGE_SWEEP_DEG;
}

const FULL_ARC_PATH = gaugeArcPath(GAUGE_ARC_R, GAUGE_START_DEG, GAUGE_END_DEG);
const ZONE_CYAN_PATH = gaugeArcPath(GAUGE_ARC_R, speedToDeg(0), speedToDeg(100));
const ZONE_AMBER_PATH = gaugeArcPath(GAUGE_ARC_R, speedToDeg(100), speedToDeg(160));
const ZONE_RED_PATH = gaugeArcPath(GAUGE_ARC_R, speedToDeg(160), speedToDeg(220));
const TICK_VALUES = Array.from({ length: 23 }, (_, i) => i * 10); // 0..220 step 10
const LABEL_VALUES = [0, 40, 80, 120, 160, 200];

/** Dynamic 0-220 km/h cat-ear analog speedometer + fish surface pill + animated Nitro bottle toggle button */
export function SpeedometerNitroHud({
  speedKmh,
  nitro,
  nitroActive,
  nitroArmed,
  driftTier,
  surface,
  desert,
  onToggleNitro,
  subscribeSpeed,
}: {
  speedKmh: number;
  nitro: number;
  nitroActive: boolean;
  nitroArmed: boolean;
  driftTier: 0 | 1 | 2 | 3;
  surface: SurfaceType;
  desert: boolean;
  onToggleNitro: () => void;
  subscribeSpeed?: (cb: (speed: number, isLit: boolean, boostIntensity?: number) => void) => () => void;
}) {
  const needleRef = useRef<SVGGElement | null>(null);
  const activeArcRef = useRef<SVGPathElement | null>(null);
  const digitalSpeedRef = useRef<SVGTextElement | null>(null);

  const applyLiveSpeed = (rawSpeed: number, liveLit: boolean) => {
    const clamped = Math.max(0, Math.min(GAUGE_MAX, rawSpeed));
    const pct = clamped / GAUGE_MAX;
    const angle = GAUGE_START_DEG + pct * GAUGE_SWEEP_DEG;
    const rounded = Math.round(clamped);
    const activeColor = liveLit
      ? '#FACC15'
      : clamped >= 160
        ? '#EF4444'
        : clamped >= 100
          ? '#F59E0B'
          : '#38BDF8';

    if (needleRef.current) {
      needleRef.current.setAttribute('transform', `translate(${GAUGE_CX}, ${GAUGE_CY}) rotate(${angle.toFixed(2)})`);
    }
    if (activeArcRef.current) {
      activeArcRef.current.setAttribute('stroke-dashoffset', (1000 * (1 - pct)).toFixed(1));
      activeArcRef.current.setAttribute('stroke', activeColor);
    }
    if (digitalSpeedRef.current) {
      digitalSpeedRef.current.textContent = String(rounded);
      digitalSpeedRef.current.setAttribute('fill', liveLit ? '#FACC15' : '#FFFFFF');
    }
  };

  useEffect(() => {
    if (!subscribeSpeed) return;
    return subscribeSpeed((liveSpeed, liveLit) => {
      applyLiveSpeed(liveSpeed, liveLit);
    });
  }, [subscribeSpeed]);

  useEffect(() => {
    if (subscribeSpeed) return;
    applyLiveSpeed(speedKmh, nitroActive || nitroArmed);
  }, [speedKmh, nitroActive, nitroArmed, subscribeSpeed]);

  const clamped = Math.max(0, Math.min(GAUGE_MAX, speedKmh));
  const initPct = clamped / GAUGE_MAX;
  const initAngle = GAUGE_START_DEG + initPct * GAUGE_SWEEP_DEG;
  const initLit = nitroActive || nitroArmed;
  const initColor = initLit
    ? '#FACC15'
    : clamped >= 160
      ? '#EF4444'
      : clamped >= 100
        ? '#F59E0B'
        : '#38BDF8';

  const fillPct = Math.max(0, Math.min(100, nitro));
  const isLit = nitroActive || nitroArmed;

  const driftPill =
    driftTier === 3
      ? { label: 'Drift Roxo', text: 'text-[#E9D5FF]' }
      : driftTier === 2
        ? { label: 'Drift Laranja', text: 'text-[#FDBA74]' }
        : driftTier === 1
          ? { label: 'Drift Azul', text: 'text-[#7DD3FC]' }
          : null;
  const surfPill = driftPill ?? (desert ? DESERT_SURFACE_LABELS : SURFACE_LABELS)[surface] ?? { label: 'Asfalto', text: 'text-white' };

  return (
    <div className="flex items-end gap-2.5 select-none">
      {/* Cat-Ear Analog Speedometer (0–220 km/h) stacked cleanly above Fish Surface Pill */}
      <div className="flex flex-col items-center pointer-events-none">
        <svg
          viewBox="0 0 192 172"
          className="w-[186px] h-[166px] drop-shadow-[0_6px_14px_rgba(0,0,0,0.5)]"
        >
          {/* Outer cat ears */}
          <path d="M26 70 L31 15 L73 42 Z" fill="#64748B" stroke="#0F172A" strokeWidth="4" strokeLinejoin="round" />
          <path d="M36 58 L39 28 L60 44 Z" fill="#CBD5E1" opacity="0.55" />
          <path d="M166 70 L161 15 L119 42 Z" fill="#64748B" stroke="#0F172A" strokeWidth="4" strokeLinejoin="round" />
          <path d="M156 58 L153 28 L132 44 Z" fill="#CBD5E1" opacity="0.55" />

          {/* Metallic bezel & deep slate dial face */}
          <circle cx={GAUGE_CX} cy={GAUGE_CY} r="70" fill="#526277" stroke="#0F172A" strokeWidth="4" />
          <circle cx={GAUGE_CX} cy={GAUGE_CY} r="64" fill="#334155" />
          <circle cx={GAUGE_CX} cy={GAUGE_CY} r="61" fill="#111827" stroke="#0F172A" strokeWidth="2.4" />

          {/* Base track rail */}
          <path
            d={FULL_ARC_PATH}
            fill="none"
            stroke="#1E293B"
            strokeWidth="9"
            strokeLinecap="round"
          />

          {/* Seamless subtle speed zone bands (0–100 cyan, 100–160 amber, 160–220 red) */}
          <path d={ZONE_CYAN_PATH} fill="none" stroke="#38BDF8" strokeWidth="3.2" opacity="0.4" />
          <path d={ZONE_AMBER_PATH} fill="none" stroke="#FACC15" strokeWidth="3.2" opacity="0.45" />
          <path d={ZONE_RED_PATH} fill="none" stroke="#EF4444" strokeWidth="3.6" opacity="0.55" />

          {/* Live glowing progress arc synchronized at 60 FPS */}
          <path
            ref={activeArcRef}
            d={FULL_ARC_PATH}
            fill="none"
            stroke={initColor}
            strokeWidth="7.5"
            strokeLinecap="round"
            pathLength={1000}
            strokeDasharray="1000"
            strokeDashoffset={(1000 * (1 - initPct)).toFixed(1)}
          />

          {/* Radial major (every 20) & minor (every 10) tick marks */}
          {TICK_VALUES.map((v) => {
            const deg = speedToDeg(v);
            const isMajor = v % 20 === 0;
            const inner = polarPt(GAUGE_CX, GAUGE_CY, isMajor ? 44.5 : 47, deg);
            const outer = polarPt(GAUGE_CX, GAUGE_CY, 50, deg);
            const strokeColor = v >= 160 ? '#FCA5A5' : isMajor ? '#F8FAFC' : '#94A3B8';
            return (
              <line
                key={v}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={strokeColor}
                strokeWidth={isMajor ? 2.1 : 1.15}
                strokeLinecap="round"
              />
            );
          })}

          {/* Crisp numeric scale labels well inside the needle tip path */}
          {LABEL_VALUES.map((v) => {
            const deg = speedToDeg(v);
            const pt = polarPt(GAUGE_CX, GAUGE_CY, 34, deg);
            return (
              <text
                key={v}
                x={pt.x}
                y={pt.y + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                fill={v >= 200 ? '#FCA5A5' : '#E2E8F0'}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {v}
              </text>
            );
          })}

          {/* Digital center-lower readout (clear of needle sweep) */}
          <text
            ref={digitalSpeedRef}
            x={GAUGE_CX}
            y="133"
            textAnchor="middle"
            fontSize="22"
            fontWeight="900"
            fill={initLit ? '#FACC15' : '#FFFFFF'}
            className="font-display"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {Math.round(clamped)}
          </text>
          <text x={GAUGE_CX} y="142.5" textAnchor="middle" fontSize="8" fontWeight="800" fill="#94A3B8">
            km/h
          </text>

          {/* Smooth 60 FPS tapered needle + metallic pivot cap */}
          <g ref={needleRef} transform={`translate(${GAUGE_CX}, ${GAUGE_CY}) rotate(${initAngle.toFixed(2)})`}>
            <polygon
              points="0,-42 3.8,5 0,12 -3.8,5"
              fill="#F97316"
              stroke="#0F172A"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <circle cx="0" cy="0" r="6.5" fill="#E2E8F0" stroke="#0F172A" strokeWidth="2.2" />
            <circle cx="0" cy="0" r="2.5" fill="#334155" />
          </g>
        </svg>

        {/* Fish-shaped surface/drift pill docked cleanly beneath dial rim */}
        <div className="-mt-2.5 relative flex items-center justify-center">
          <svg viewBox="0 0 132 34" className="w-[128px] h-[32px] drop-shadow-[0_3px_5px_rgba(0,0,0,0.4)]" aria-hidden="true">
            <path
              d="M8 17 L2 6 L16 12 Q48 2 98 11 Q116 14 128 17 Q116 20 98 23 Q48 32 16 22 L2 28 Z"
              fill="#475569"
              stroke="#0F172A"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            <circle cx="110" cy="14" r="2.1" fill="#0F172A" />
          </svg>
          <span
            className={`absolute font-display font-extrabold text-[11px] leading-none pr-3 ${surfPill.text}`}
          >
            {surfPill.label}
          </span>
        </div>
      </div>

      {/* Interactive Dynamic Nitro Bottle Button (E or Espaço toggles turbo!) */}
      <button
        type="button"
        disabled={!nitroArmed && nitro < 2}
        onClick={onToggleNitro}
        aria-label={nitroArmed ? 'Desativar nitro (E ou Espaço)' : 'Ativar nitro (E ou Espaço)'}
        className={`relative flex flex-col items-center cursor-pointer transition-transform active:scale-95 ${
          !nitroArmed && nitro < 2 ? 'opacity-65 cursor-not-allowed' : ''
        }`}
      >
        {/* Prominent outer ready/active glow aura */}
        {(isLit || fillPct >= 15) && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-2 rounded-3xl blur-md transition-opacity ${
              isLit
                ? 'bg-[#FACC15]/55 opacity-100'
                : 'bg-[#38BDF8]/40 opacity-85 animate-pulse'
            }`}
          />
        )}

        <svg
          width="90"
          height="136"
          viewBox="0 0 90 136"
          className="relative z-10 drop-shadow-[0_7px_14px_rgba(0,0,0,0.55)] overflow-visible"
        >
          {/* Prominent roaring flame nozzle when nitro is active/armed, subtle spark crest when ready */}
          {isLit ? (
            <g>
              <path
                d="M45 0 C28 19, 25 32, 45 36 C65 32, 62 19, 45 0 Z"
                fill="#F97316"
                stroke="#0F172A"
                strokeWidth="2.4"
              />
              <path d="M45 9 C35 21, 35 30, 45 33 C55 30, 55 21, 45 9 Z" fill="#FDE047" />
              <path d="M45 17 C40 24, 40 29, 45 31 C50 29, 50 24, 45 17 Z" fill="#FFFFFF" />
            </g>
          ) : (
            fillPct >= 15 && (
              <g opacity="0.92">
                <path
                  d="M45 10 C37 20, 36 27, 45 30 C54 27, 53 20, 45 10 Z"
                  fill="#38BDF8"
                  stroke="#0F172A"
                  strokeWidth="2"
                />
                <path d="M45 16 C41 22, 41 26, 45 28 C49 26, 49 22, 45 16 Z" fill="#E0F2FE" />
              </g>
            )
          )}

          {/* Bottle neck & metallic cap */}
          <rect x="33" y="29" width="24" height="11" rx="3.5" fill="#94A3B8" stroke="#0F172A" strokeWidth="2.8" />
          <rect x="29" y="25" width="32" height="7" rx="3" fill="#E2E8F0" stroke="#0F172A" strokeWidth="2.4" />

          {/* Glass bottle clip */}
          <defs>
            <clipPath id="nitro-bottle-clip">
              <rect x="13" y="40" width="64" height="76" rx="18" />
            </clipPath>
          </defs>

          {/* Outer glowing rim when charged or lit */}
          {(isLit || fillPct >= 15) && (
            <rect
              x="8.5"
              y="35.5"
              width="73"
              height="85"
              rx="22"
              fill="none"
              stroke={isLit ? '#FACC15' : '#38BDF8'}
              strokeWidth="3"
              opacity={isLit ? '0.95' : '0.72'}
            />
          )}

          {/* Bottle shell */}
          <rect
            x="11"
            y="38"
            width="68"
            height="80"
            rx="20"
            fill="#0F172A"
            stroke="#0F172A"
            strokeWidth="3.6"
          />
          <rect
            x="13"
            y="40"
            width="64"
            height="76"
            rx="18"
            fill="#1E293B"
          />

          <g clipPath="url(#nitro-bottle-clip)">
            {/* Dynamic liquid level (scaled to 76px chamber: y=116 empty -> y=40 full) */}
            {(() => {
              const liqTop = 116 - (fillPct / 100) * 76;
              return (
                <>
                  <rect
                    x="12"
                    y={liqTop}
                    width="66"
                    height={118 - liqTop}
                    fill={isLit ? '#F59E0B' : '#0EA5E9'}
                  />
                  <rect
                    x="12"
                    y={liqTop}
                    width="66"
                    height="9"
                    fill={isLit ? '#FEF08A' : '#7DD3FC'}
                  />
                </>
              );
            })()}
            {/* Energy bubbles + glass highlight */}
            <circle cx="24" cy="94" r="3" fill="#FFFFFF" opacity="0.35" />
            <circle cx="64" cy="82" r="2.4" fill="#FFFFFF" opacity="0.32" />
            <circle cx="59" cy="100" r="2" fill="#FFFFFF" opacity="0.28" />
            <rect x="19" y="45" width="7" height="64" rx="3.5" fill="#FFFFFF" opacity="0.28" />
          </g>

          {/* Bold, unmistakably visible Nitro Flame + Lightning Emblem */}
          <g transform="translate(45, 72)">
            <circle
              cx="0"
              cy="0"
              r="21"
              fill={isLit ? '#FEF08A' : fillPct >= 2 ? '#FFFBEB' : '#334155'}
              stroke="#0F172A"
              strokeWidth="2.8"
            />
            {/* Fiery outer flame */}
            <path
              d="M0 -16 C9 -8, 13 -1, 11 7 C9 13, 4 16, 0 16 C-5 16, -10 13, -11 7 C-13 -1, -8 -7, -3 -11 C-3 -7, -1 -5, 0 -16 Z"
              fill={isLit ? '#EA580C' : fillPct >= 2 ? '#F97316' : '#64748B'}
              stroke="#0F172A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {/* High-contrast electric bolt inside flame */}
            <polygon
              points="2,-11 -7,1 -1,1 -4,12 8,-2 1,-2"
              fill={isLit ? '#FFFFFF' : fillPct >= 2 ? '#FDE047' : '#94A3B8'}
              stroke="#0F172A"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </g>

          {/* Crisp high-contrast charge percentage */}
          <text
            x="45"
            y="109"
            textAnchor="middle"
            fontSize="14"
            fontWeight="900"
            fill="#FFFFFF"
            stroke="#0F172A"
            strokeWidth="3.5"
            paintOrder="stroke"
            className="font-display tabular-nums"
          >
            {fillPct}%
          </text>
        </svg>

        <span
          className={`relative z-10 -mt-2.5 font-display font-extrabold text-xs uppercase tracking-wide px-3.5 py-1 rounded-full border-[2.5px] border-[#0F172A] shadow-[0_3px_0_#0F172A] ${
            isLit
              ? 'bg-gradient-to-b from-[#FEF08A] to-[#F59E0B] text-[#0F172A]'
              : fillPct >= 2
                ? 'bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-white'
                : 'bg-[#334155] text-white/70'
          }`}
        >
          {nitroArmed ? 'NITRO ON!' : 'NITRO'}
        </span>

        <span className="relative z-10 mt-1 font-display font-extrabold text-[10px] tracking-wide uppercase px-2 py-0.5 rounded-md bg-[#0F172A]/90 border border-white/25 text-[#FDE68A] shadow-sm whitespace-nowrap">
          E · Espaço
        </span>
      </button>
    </div>
  );
}

/** Cute sleeping orange tabby cat resting on top of the Pause modal */
export function SleepingCatPauseTopper() {
  return (
    <svg
      width="170"
      height="74"
      viewBox="0 0 170 74"
      className="mx-auto -mb-5 relative z-20 pointer-events-none select-none drop-shadow-[0_4px_6px_rgba(0,0,0,0.4)]"
      aria-hidden="true"
    >
      {/* Tail curled gently right */}
      <path
        d="M126 60 Q158 62 152 46 Q146 38 134 45"
        fill="none"
        stroke="#0F172A"
        strokeWidth="12"
        strokeLinecap="round"
      />
      <path
        d="M126 60 Q158 62 152 46 Q146 38 134 45"
        fill="none"
        stroke="#F59E42"
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Curled body */}
      <ellipse cx="96" cy="52" rx="46" ry="20" fill="#F59E42" stroke="#0F172A" strokeWidth="3.2" />
      {/* Tabby back stripes */}
      <path d="M84 35 Q88 45 84 55" fill="none" stroke="#C25E14" strokeWidth="4" strokeLinecap="round" />
      <path d="M98 33 Q102 44 98 54" fill="none" stroke="#C25E14" strokeWidth="4" strokeLinecap="round" />
      <path d="M112 36 Q115 46 111 54" fill="none" stroke="#C25E14" strokeWidth="4" strokeLinecap="round" />
      {/* Ears */}
      <path d="M36 42 L34 18 L52 30 Z" fill="#F59E42" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
      <path d="M39 36 L38 24 L47 31 Z" fill="#FBC2B5" />
      <path d="M74 42 L76 18 L58 30 Z" fill="#F59E42" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
      <path d="M71 36 L72 24 L63 31 Z" fill="#FBC2B5" />
      {/* Head resting on paws */}
      <ellipse cx="55" cy="48" rx="23" ry="18" fill="#F59E42" stroke="#0F172A" strokeWidth="3.2" />
      {/* Forehead stripes */}
      <g stroke="#C25E14" strokeWidth="2.4" strokeLinecap="round">
        <line x1="55" y1="32" x2="55" y2="39" />
        <line x1="48" y1="33" x2="50" y2="39" />
        <line x1="62" y1="33" x2="60" y2="39" />
      </g>
      {/* Peaceful closed eyes */}
      <path d="M42 47 Q47 51 51 47" fill="none" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M59 47 Q64 51 68 47" fill="none" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
      {/* Nose & smile */}
      <path d="M53 52 L57 52 L55 55 Z" fill="#F472B6" />
      <path d="M51 56 Q55 59 59 56" fill="none" stroke="#0F172A" strokeWidth="1.8" strokeLinecap="round" />
      {/* Tucked front paws */}
      <ellipse cx="42" cy="64" rx="10" ry="6" fill="#FFF3DC" stroke="#0F172A" strokeWidth="2.6" />
      <ellipse cx="68" cy="64" rx="10" ry="6" fill="#FFF3DC" stroke="#0F172A" strokeWidth="2.6" />
    </svg>
  );
}

/** Chunky comic Pause button flanked by cute paw prints */
export function PawMenuButton({
  variant,
  onClick,
  children,
}: {
  variant: 'primary' | 'secondary' | 'neutral';
  onClick: () => void;
  children: ReactNode;
}) {
  const styles =
    variant === 'primary'
      ? 'bg-gradient-to-b from-[#FDBA74] via-[#F97316] to-[#EA580C] text-[#0F172A] hover:brightness-105'
      : variant === 'secondary'
        ? 'bg-gradient-to-b from-[#47607E] to-[#2B3E57] text-white hover:brightness-110'
        : 'bg-gradient-to-b from-[#546E7A] to-[#37474F] text-white hover:brightness-110';
  const pawFill = variant === 'primary' ? '#9A3412' : '#0F172A';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full relative flex items-center justify-center gap-2 font-display font-extrabold text-base py-3 px-10 rounded-full border-[3px] border-[#0F172A] shadow-[0_4px_0_#0F172A] active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] transition-all cursor-pointer ${styles}`}
    >
      <PawIcon className="w-5 h-5 absolute left-4 opacity-85" fill={pawFill} />
      <span className="flex items-center justify-center gap-2">{children}</span>
      <PawIcon className="w-5 h-5 absolute right-4 opacity-85" fill={pawFill} />
    </button>
  );
}

/** Quiet mute toggle icon helper */
export function MuteIcon({ muted, className = 'w-5 h-5' }: { muted: boolean; className?: string }) {
  return muted ? <VolumeX className={className} /> : <Volume2 className={className} />;
}

interface AlertTheme {
  accent: string;
  earInner: string;
  text: string;
  glow: string;
  badgeBg: string;
  badgeText: string;
}

const ALERT_THEMES: Record<AlertKind, AlertTheme> = {
  turbo: {
    accent: '#FACC15',
    earInner: '#FDE047',
    text: '#FEF08A',
    glow: '0 0 22px rgba(250, 204, 21, 0.55), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#FACC15',
    badgeText: '#0F172A',
  },
  perfect_start: {
    accent: '#FBBF24',
    earInner: '#FDE68A',
    text: '#FEF3C7',
    glow: '0 0 24px rgba(251, 191, 36, 0.62), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#FBBF24',
    badgeText: '#0F172A',
  },
  launch: {
    accent: '#FB923C',
    earInner: '#FDBA74',
    text: '#FFEDD5',
    glow: '0 0 26px rgba(249, 115, 22, 0.62), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#F97316',
    badgeText: '#FFFFFF',
  },
  drift_blue: {
    accent: '#38BDF8',
    earInner: '#7DD3FC',
    text: '#E0F2FE',
    glow: '0 0 22px rgba(56, 189, 248, 0.58), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#0EA5E9',
    badgeText: '#FFFFFF',
  },
  drift_orange: {
    accent: '#F97316',
    earInner: '#FDBA74',
    text: '#FFEDD5',
    glow: '0 0 24px rgba(249, 115, 22, 0.62), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#EA580C',
    badgeText: '#FFFFFF',
  },
  drift_purple: {
    accent: '#C084FC',
    earInner: '#E9D5FF',
    text: '#F3E8FF',
    glow: '0 0 28px rgba(192, 132, 252, 0.72), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#A855F7',
    badgeText: '#FFFFFF',
  },
  nitro: {
    accent: '#22D3EE',
    earInner: '#A5F3FC',
    text: '#CFFAFE',
    glow: '0 0 24px rgba(34, 211, 238, 0.6), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#06B6D4',
    badgeText: '#0F172A',
  },
  oil: {
    accent: '#F87171',
    earInner: '#FCA5A5',
    text: '#FEE2E2',
    glow: '0 0 22px rgba(239, 68, 68, 0.58), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#DC2626',
    badgeText: '#FFFFFF',
  },
  wrong_way: {
    accent: '#EF4444',
    earInner: '#FCA5A5',
    text: '#FEE2E2',
    glow: '0 0 26px rgba(239, 68, 68, 0.72), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#DC2626',
    badgeText: '#FFFFFF',
  },
  lap: {
    accent: '#34D399',
    earInner: '#6EE7B7',
    text: '#D1FAE5',
    glow: '0 0 22px rgba(52, 211, 153, 0.55), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#10B981',
    badgeText: '#0F172A',
  },
  final_lap: {
    accent: '#FBBF24',
    earInner: '#FDE047',
    text: '#FEF08A',
    glow: '0 0 28px rgba(250, 204, 21, 0.72), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#F59E0B',
    badgeText: '#0F172A',
  },
  respawn: {
    accent: '#7DD3FC',
    earInner: '#BAE6FD',
    text: '#E0F2FE',
    glow: '0 0 18px rgba(125, 211, 252, 0.45), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#0284C7',
    badgeText: '#FFFFFF',
  },
  yarn: {
    accent: '#FB7185',
    earInner: '#FDA4AF',
    text: '#FFE4E6',
    glow: '0 0 24px rgba(244, 63, 94, 0.65), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#E11D48',
    badgeText: '#FFFFFF',
  },
  air_trick: {
    accent: '#FACC15',
    earInner: '#FEF08A',
    text: '#FEF9C3',
    glow: '0 0 28px rgba(250, 204, 21, 0.78), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#F59E0B',
    badgeText: '#0F172A',
  },
  slipstream: {
    accent: '#38BDF8',
    earInner: '#BAE6FD',
    text: '#E0F2FE',
    glow: '0 0 26px rgba(56, 189, 248, 0.75), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#0284C7',
    badgeText: '#FFFFFF',
  },
  item_hit: {
    accent: '#FB7185',
    earInner: '#FECDD3',
    text: '#FFF1F2',
    glow: '0 0 24px rgba(244, 63, 94, 0.72), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#E11D48',
    badgeText: '#FFFFFF',
  },
  shield_block: {
    accent: '#10B981',
    earInner: '#6EE7B7',
    text: '#D1FAE5',
    glow: '0 0 26px rgba(16, 185, 129, 0.72), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#059669',
    badgeText: '#FFFFFF',
  },
  milk_slip: {
    accent: '#7DD3FC',
    earInner: '#E0F2FE',
    text: '#F0F9FF',
    glow: '0 0 22px rgba(125, 211, 252, 0.65), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#0EA5E9',
    badgeText: '#0F172A',
  },
  turbo_fish: {
    accent: '#F59E0B',
    earInner: '#FDE68A',
    text: '#FEF3C7',
    glow: '0 0 28px rgba(245, 158, 11, 0.78), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#D97706',
    badgeText: '#FFFFFF',
  },
  rocket_stall: {
    accent: '#F87171',
    earInner: '#FCA5A5',
    text: '#FEE2E2',
    glow: '0 0 24px rgba(239, 68, 68, 0.65), 0 6px 0 rgba(10, 14, 24, 0.85)',
    badgeBg: '#DC2626',
    badgeText: '#FFFFFF',
  },
};

function renderAlertIcon(kind: AlertKind, color: string) {
  const props = { className: 'w-5 h-5 shrink-0', style: { color } };
  switch (kind) {
    case 'oil':
    case 'wrong_way':
    case 'milk_slip':
    case 'rocket_stall':
      return <AlertTriangle {...props} />;
    case 'yarn':
    case 'item_hit':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill={color} stroke="#0F172A" strokeWidth="2" />
          <path d="M5.5 9.5 Q12 6 18.5 11" fill="none" stroke="#881337" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M4.5 14 Q12 17.5 19.5 12.5" fill="none" stroke="#881337" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M10.5 3.5 Q14.5 12 9.5 20.5" fill="none" stroke="#FFE4E6" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'shield_block':
      return <Shield {...props} />;
    case 'slipstream':
      return <Wind {...props} />;
    case 'lap':
    case 'final_lap':
      return <Flag {...props} />;
    case 'launch':
    case 'drift_orange':
    case 'drift_purple':
    case 'turbo_fish':
      return <Flame {...props} />;
    case 'perfect_start':
    case 'air_trick':
      return <Sparkles {...props} />;
    case 'respawn':
      return <RotateCcw {...props} />;
    default:
      return <Zap {...props} />;
  }
}

/** Top-center cat-ear dopamine alert plaque matching the dark-navy Meow Kart HUD */
export function AlertCatBanner({
  alert,
  wrongWay,
}: {
  alert: AlertEvent | null;
  wrongWay: boolean;
}) {
  if (!wrongWay && !alert) return null;

  const activeKind: AlertKind = wrongWay ? 'wrong_way' : alert!.kind;
  const activeText = wrongWay ? 'SENTIDO CONTRÁRIO!' : alert!.text;
  const activeCombo = wrongWay ? 0 : alert!.combo;
  const animKey = wrongWay ? 'wrong-way' : `alert-${alert!.id}`;
  const theme = ALERT_THEMES[activeKind];

  return (
    <div
      key={animKey}
      className="alert-cat-pop relative pt-3.5 flex flex-col items-center select-none pointer-events-none"
    >
      {/* Cute cat ears rising behind the top edge with event-matched inner glow */}
      <svg
        width="160"
        height="26"
        viewBox="0 0 160 26"
        className="absolute top-0 left-1/2 -translate-x-1/2 pointer-events-none z-0"
        aria-hidden="true"
      >
        <path
          d="M20 25 L29 2 L53 18 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M27 21 L32 9 L45 18 Z" fill={theme.earInner} opacity="0.92" />
        <path
          d="M140 25 L131 2 L107 18 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M133 21 L128 9 L115 18 Z" fill={theme.earInner} opacity="0.92" />
      </svg>

      {/* Main themed plaque */}
      <div
        className="relative z-10 flex items-center gap-2.5 bg-gradient-to-b from-[#25354A] to-[#172230] border-[3px] border-[#0F172A] rounded-2xl px-4 sm:px-5 py-1.5 sm:py-2 whitespace-nowrap"
        style={{ boxShadow: theme.glow }}
      >
        <span
          className="absolute inset-x-3 top-0 h-[3px] rounded-full opacity-95"
          style={{ backgroundColor: theme.accent }}
          aria-hidden="true"
        />

        {renderAlertIcon(activeKind, theme.accent)}

        <span
          className="font-display font-extrabold text-base sm:text-xl tracking-wide uppercase leading-none drop-shadow-[0_2px_0_#0F172A]"
          style={{ color: theme.text }}
        >
          {activeText}
        </span>

        {activeCombo >= 2 && (
          <span
            className="font-display font-black text-xs sm:text-sm px-2 py-0.5 rounded-lg border-2 border-[#0F172A] tabular-nums leading-none shadow-sm"
            style={{ backgroundColor: theme.badgeBg, color: theme.badgeText }}
          >
            x{activeCombo}
          </span>
        )}
      </div>
    </div>
  );
}

const SPEED_LINE_ANGLES = Array.from({ length: 28 }, (_, i) => i * (360 / 28) + ((i * 17) % 9) - 4);

/** Zero-re-render radial edge speed-lines overlay driven directly at 60 FPS by boostIntensity */
export function SpeedLinesOverlay({
  subscribeBoost,
}: {
  subscribeBoost: (cb: (intensity: number) => void) => () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<SVGSVGElement | null>(null);
  const lastPhaseRef = useRef(0);

  useEffect(() => {
    return subscribeBoost((rawIntensity) => {
      const clamped = Math.max(0, Math.min(1, rawIntensity));
      const root = rootRef.current;
      if (!root) return;
      if (clamped < 0.03) {
        root.style.opacity = '0';
        return;
      }
      // Subtle rapid pulse along outer edges only (center stays crystal clear around the kart)
      const t = performance.now() * 0.018;
      const pulse = 0.88 + Math.sin(t) * 0.12;
      root.style.opacity = (clamped * 0.72 * pulse).toFixed(3);
      if (ringRef.current && Math.abs(t - lastPhaseRef.current) > 0.35) {
        lastPhaseRef.current = t;
        const rot = (Math.sin(t * 0.7) * 2.2).toFixed(2);
        const scale = (1.03 - clamped * 0.05).toFixed(3);
        ringRef.current.style.transform = `scale(${scale}) rotate(${rot}deg)`;
      }
    });
  }, [subscribeBoost]);

  return (
    <div
      ref={rootRef}
      style={{ opacity: 0, transition: 'opacity 90ms linear' }}
      className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
      aria-hidden="true"
    >
      <svg
        ref={ringRef}
        viewBox="-50 -50 100 100"
        preserveAspectRatio="none"
        className="w-full h-full will-change-transform"
      >
        {SPEED_LINE_ANGLES.map((deg, idx) => {
          const rad = (deg * Math.PI) / 180;
          const isMajor = idx % 3 === 0;
          const innerR = isMajor ? 33 : 39;
          const outerR = 72;
          const x1 = Math.cos(rad) * innerR;
          const y1 = Math.sin(rad) * innerR;
          const x2 = Math.cos(rad) * outerR;
          const y2 = Math.sin(rad) * outerR;
          const color = idx % 4 === 0 ? '#FDE047' : idx % 2 === 0 ? '#E0F2FE' : '#FFFFFF';
          return (
            <line
              key={idx}
              x1={x1.toFixed(2)}
              y1={y1.toFixed(2)}
              x2={x2.toFixed(2)}
              y2={y2.toFixed(2)}
              stroke={color}
              strokeWidth={isMajor ? 0.55 : 0.3}
              strokeLinecap="round"
              opacity={isMajor ? 0.78 : 0.52}
            />
          );
        })}
      </svg>
    </div>
  );
}

const WATER_DROPLETS: ReadonlyArray<{
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  drip: number;
  alpha: number;
}> = [
  // Left outer margin
  { x: 5.5, y: 16, rx: 1.9, ry: 3.4, rot: -10, drip: 1.2, alpha: 0.78 },
  { x: 11.5, y: 27, rx: 1.1, ry: 1.8, rot: -6, drip: 0.9, alpha: 0.65 },
  { x: 4.0, y: 44, rx: 2.3, ry: 4.1, rot: -4, drip: 1.35, alpha: 0.82 },
  { x: 13.0, y: 54, rx: 1.3, ry: 2.1, rot: 7, drip: 0.85, alpha: 0.62 },
  { x: 6.8, y: 72, rx: 2.0, ry: 3.6, rot: -8, drip: 1.15, alpha: 0.76 },
  { x: 16.5, y: 83, rx: 1.2, ry: 2.0, rot: 5, drip: 0.75, alpha: 0.6 },
  // Top outer corners
  { x: 20.5, y: 9.5, rx: 1.5, ry: 2.6, rot: -14, drip: 1.0, alpha: 0.68 },
  { x: 78.5, y: 10.5, rx: 1.6, ry: 2.8, rot: 12, drip: 1.05, alpha: 0.7 },
  // Right outer margin
  { x: 93.5, y: 18, rx: 2.1, ry: 3.7, rot: 9, drip: 1.25, alpha: 0.8 },
  { x: 87.5, y: 31, rx: 1.2, ry: 2.0, rot: 6, drip: 0.85, alpha: 0.64 },
  { x: 95.5, y: 48, rx: 2.4, ry: 4.2, rot: 5, drip: 1.4, alpha: 0.84 },
  { x: 86.0, y: 61, rx: 1.3, ry: 2.2, rot: -7, drip: 0.9, alpha: 0.64 },
  { x: 92.5, y: 76, rx: 1.9, ry: 3.5, rot: 8, drip: 1.2, alpha: 0.78 },
  { x: 83.5, y: 86, rx: 1.1, ry: 1.9, rot: -5, drip: 0.8, alpha: 0.6 },
  // Small splash mist specks near edges
  { x: 9.5, y: 36, rx: 0.7, ry: 1.0, rot: 0, drip: 0.6, alpha: 0.55 },
  { x: 90.0, y: 40, rx: 0.75, ry: 1.1, rot: 0, drip: 0.65, alpha: 0.58 },
];

/** Zero-re-render peripheral water-droplet splash overlay when splashing through water hazards */
export function WaterSplashOverlay({
  subscribeWaterSplash,
}: {
  subscribeWaterSplash: (cb: (intensity: number) => void) => () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    return subscribeWaterSplash((rawIntensity) => {
      const clamped = Math.max(0, Math.min(1, rawIntensity));
      const root = rootRef.current;
      if (!root) return;
      if (clamped < 0.025) {
        root.style.opacity = '0';
        return;
      }
      root.style.opacity = Math.min(0.92, clamped * 0.96).toFixed(3);
      if (svgRef.current) {
        // Droplets slowly slide downward as the splash dries off the camera lens
        const dripY = ((1 - clamped) * 26).toFixed(1);
        const popScale = (1 + Math.max(0, clamped - 0.72) * 0.14).toFixed(3);
        svgRef.current.style.transform = `translate3d(0, ${dripY}px, 0) scale(${popScale})`;
      }
    });
  }, [subscribeWaterSplash]);

  return (
    <div
      ref={rootRef}
      style={{ opacity: 0, transition: 'opacity 70ms linear' }}
      className="pointer-events-none absolute inset-0 z-[6] overflow-hidden"
      aria-hidden="true"
    >
      {/* Subtle cool cyan edge vignette without touching the central kart sightline */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 66% at 50% 50%, rgba(56,189,248,0) 56%, rgba(56,189,248,0.16) 86%, rgba(14,165,233,0.28) 100%)',
        }}
      />
      <svg
        ref={svgRef}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full will-change-transform"
      >
        <defs>
          <radialGradient id="meowWaterDropGrad" cx="35%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="42%" stopColor="#BAE6FD" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#0284C7" stopOpacity="0.34" />
          </radialGradient>
        </defs>
        {WATER_DROPLETS.map((d, idx) => (
          <g
            key={idx}
            transform={`translate(${d.x} ${d.y}) rotate(${d.rot})`}
            opacity={d.alpha}
          >
            {/* Outer water refraction rim + droplet body */}
            <ellipse
              cx="0"
              cy="0"
              rx={d.rx}
              ry={d.ry}
              fill="url(#meowWaterDropGrad)"
              stroke="#E0F2FE"
              strokeWidth="0.24"
              strokeOpacity="0.72"
            />
            {/* Crisp specular highlight glint */}
            <ellipse
              cx={(-d.rx * 0.3).toFixed(2)}
              cy={(-d.ry * 0.34).toFixed(2)}
              rx={(d.rx * 0.32).toFixed(2)}
              ry={(d.ry * 0.28).toFixed(2)}
              fill="#FFFFFF"
              fillOpacity="0.88"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Top-left themed Meow Kart title plaque with sculpted cat ears & mini golden crown */
export function SelectTitleCatPlaque() {
  return (
    <div className="relative pt-4 select-none">
      {/* Sculpted cat ears + tiny crown perched behind the title card */}
      <svg
        viewBox="0 0 236 30"
        className="absolute top-0 left-2 w-[calc(100%-1rem)] max-w-[236px] pointer-events-none z-0"
        aria-hidden="true"
      >
        {/* Left cat ear */}
        <path
          d="M12 28 L22 3 L48 22 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M20 24 L25 11 L40 22 Z" fill="#F9A8B8" opacity="0.9" />
        {/* Center tiny golden crown */}
        <path
          d="M101 26 L98 11 L110 18 L118 6 L126 18 L138 11 L135 26 Z"
          fill="#FACC15"
          stroke="#0F172A"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <circle cx="118" cy="18" r="2.2" fill="#EF4444" />
        {/* Right cat ear */}
        <path
          d="M224 28 L214 3 L188 22 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M216 24 L211 11 L196 22 Z" fill="#F9A8B8" opacity="0.9" />
      </svg>

      <div className="relative z-10 bg-gradient-to-b from-[#25354A] to-[#172230] border-[3px] border-[#0F172A] rounded-2xl px-3.5 py-2 sm:px-4 sm:py-2.5 md:px-5 md:py-3 shadow-[0_6px_0_rgba(10,14,24,0.82)]">
        <span
          className="absolute inset-x-4 top-0 h-[3px] rounded-full bg-[#FACC15]"
          aria-hidden="true"
        />
        <div className="flex items-center gap-1.5 sm:gap-2">
          <PawIcon className="w-4 h-4 sm:w-5 sm:h-5 text-[#FACC15] shrink-0 drop-shadow-[0_2px_0_#0F172A]" />
          <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight text-white leading-none whitespace-nowrap drop-shadow-[0_2px_0_#0F172A]">
            Meow Kart
          </h1>
        </div>
        <p className="max-sm:hidden text-xs font-semibold text-[#CBD5E1] mt-1">
          3 voltas · Drift, Nitro, PS/Xbox e Online
        </p>
      </div>
    </div>
  );
}

/** Bottom themed Pilot Selection Dock with sculpted cat ears, cartoon border & solid comic shadow */
export function SelectCatDock({
  accentColor,
  children,
}: {
  accentColor: string;
  children: ReactNode;
}) {
  return (
    <div className="pointer-events-auto relative mx-auto w-full max-w-[804px] pt-5 select-none">
      {/* Flanking sculpted cat ears rising above the dock corners */}
      <svg
        width="100%"
        height="34"
        viewBox="0 0 776 34"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 pointer-events-none z-0"
        aria-hidden="true"
      >
        {/* Left cat ear */}
        <path
          d="M28 34 L46 4 L88 26 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <path d="M40 28 L50 12 L75 26 Z" fill="#F9A8B8" opacity="0.9" />
        {/* Right cat ear */}
        <path
          d="M748 34 L730 4 L688 26 Z"
          fill="#25354A"
          stroke="#0F172A"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <path d="M736 28 L726 12 L701 26 Z" fill="#F9A8B8" opacity="0.9" />
      </svg>

      {/* Main cartoon dark-navy dock matching LiveStandingsTower & Pause Modal (zero backdrop-blur!) */}
      <div className="relative z-10 bg-gradient-to-b from-[#25354A] via-[#1C293B] to-[#141E2C] border-[3px] border-[#0F172A] rounded-[24px] p-3.5 md:p-4 shadow-[0_8px_0_rgba(10,14,24,0.88)]">
        {/* Pilot-colored top trim bar */}
        <span
          className="absolute inset-x-10 top-0 h-[3.5px] rounded-full transition-colors duration-200"
          style={{ backgroundColor: accentColor }}
          aria-hidden="true"
        />
        {children}
      </div>
    </div>
  );
}

/** Stylized cartoon stat bar with thick #0F172A outline, glossy highlight & tick segments */
export function CartoonStatBar({
  label,
  displayValue,
  pct,
  color,
}: {
  label: string;
  displayValue: string | number;
  pct: number;
  color: string;
}) {
  const clamped = Math.max(8, Math.min(100, pct));
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between text-[11px] font-display font-bold mb-1">
        <span className="text-[#CBD5E1] truncate uppercase tracking-wide">{label}</span>
        <span className="tabular-nums font-extrabold text-white shrink-0 ml-1 drop-shadow-[0_1px_0_#0F172A]">
          {displayValue}
        </span>
      </div>
      <div className="relative h-3 rounded-full bg-[#0D1522] border-2 border-[#0F172A] overflow-hidden shadow-inner">
        <div
          className="h-full rounded-full transition-all duration-200 relative"
          style={{ width: `${clamped}%`, backgroundColor: color }}
        >
          {/* Cartoon top gloss highlight */}
          <span className="absolute inset-x-1 top-0.5 h-[3px] rounded-full bg-white/45" aria-hidden="true" />
        </div>
        {/* Crisp subtle comic segment dividers */}
        <span className="absolute inset-y-0 left-1/4 w-[1.5px] bg-[#0F172A]/45 pointer-events-none" />
        <span className="absolute inset-y-0 left-2/4 w-[1.5px] bg-[#0F172A]/45 pointer-events-none" />
        <span className="absolute inset-y-0 left-3/4 w-[1.5px] bg-[#0F172A]/45 pointer-events-none" />
      </div>
    </div>
  );
}

/** Primary Cartoon Paw-Print Start Button matching the Meow Kart racing HUD */
export function PawStartRaceButton({
  label,
  disabled = false,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`relative group flex sm:flex-col items-center justify-center gap-2 sm:gap-1 font-display font-extrabold px-6 py-3 sm:py-2.5 sm:min-w-[162px] rounded-2xl border-[3px] border-[#0F172A] transition-all whitespace-nowrap shrink-0 ${
        disabled
          ? 'bg-[#334155] text-white/55 shadow-[0_4px_0_#0F172A] cursor-not-allowed'
          : 'bg-gradient-to-b from-[#FDE047] via-[#F59E0B] to-[#EA580C] text-[#0F172A] shadow-[0_5px_0_#0F172A] hover:brightness-105 active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] cursor-pointer'
      }`}
    >
      {/* Top cartoon gloss shine */}
      {!disabled && (
        <span
          className="pointer-events-none absolute inset-x-3 top-1 h-1.5 rounded-full bg-white/45"
          aria-hidden="true"
        />
      )}
      {/* Sculpted Cat Paw Crest */}
      <svg
        viewBox="0 0 44 40"
        className={`w-8 h-7 sm:w-9 sm:h-8 shrink-0 transition-transform ${
          disabled ? 'opacity-50' : 'group-hover:scale-110'
        }`}
        aria-hidden="true"
      >
        {/* Outer dark ink paw silhouette + warm inner pads */}
        <circle cx="9.5" cy="14" r="5.2" fill={disabled ? '#64748B' : '#FFF7ED'} stroke="#0F172A" strokeWidth="2.6" />
        <circle cx="17.8" cy="8.2" r="5.3" fill={disabled ? '#64748B' : '#FFF7ED'} stroke="#0F172A" strokeWidth="2.6" />
        <circle cx="26.8" cy="8.2" r="5.3" fill={disabled ? '#64748B' : '#FFF7ED'} stroke="#0F172A" strokeWidth="2.6" />
        <circle cx="34.8" cy="14.2" r="5.0" fill={disabled ? '#64748B' : '#FFF7ED'} stroke="#0F172A" strokeWidth="2.6" />
        <path
          d="M11 26 C11 18.2, 33 18.2, 33 26 C33 34.2, 26.8 36, 22 33.8 C17.2 36, 11 34.2, 11 26 Z"
          fill={disabled ? '#64748B' : '#FFF7ED'}
          stroke="#0F172A"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <ellipse cx="22" cy="26.5" rx="5.5" ry="4" fill={disabled ? '#475569' : '#FB7185'} />
      </svg>
      <span className="text-lg sm:text-xl leading-none tracking-tight">{label}</span>
    </button>
  );
}

/** Dedicated prominent Touch Pause / ESC button for mobile, tablet & desktop */
export function TouchPauseButton({
  onClick,
  ariaLabel = 'Pausar corrida (Esc)',
}: {
  onClick: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title="Pausa (Esc)"
      className="relative group min-w-[52px] min-h-[52px] px-2.5 flex flex-col items-center justify-center rounded-2xl bg-gradient-to-b from-[#5B6E87] to-[#334155] border-[3px] border-[#0F172A] shadow-[0_4px_0_#0F172A] text-white cursor-pointer select-none touch-none transition-transform active:translate-y-0.5 active:shadow-[0_2px_0_#0F172A] hover:brightness-105"
    >
      {/* Cute tiny cat ears */}
      <svg
        width="44"
        height="14"
        viewBox="0 0 44 14"
        className="absolute -top-2.5 left-1/2 -translate-x-1/2 pointer-events-none"
        aria-hidden="true"
      >
        <path d="M4 13 L8 2 L16 11 Z" fill="#5B6E87" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M40 13 L36 2 L28 11 Z" fill="#5B6E87" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M7.5 11 L9.2 5.6 L13.5 10.5 Z" fill="#F9A8B8" />
        <path d="M36.5 11 L34.8 5.6 L30.5 10.5 Z" fill="#F9A8B8" />
      </svg>
      <Pause className="w-4 h-4 fill-current shrink-0" />
      <span className="font-display font-extrabold text-[10px] leading-none tracking-wider mt-0.5 text-[#FDE68A]">
        ESC
      </span>
    </button>
  );
}

/** Compact live speed readout centered cleanly when virtual controls are active */
export function CompactTouchSpeedBadge({
  speedKmh,
  surface,
  desert,
  driftTier,
  nitroActive,
  nitroArmed,
  subscribeSpeed,
}: {
  speedKmh: number;
  surface: SurfaceType;
  desert: boolean;
  driftTier: 0 | 1 | 2 | 3;
  nitroActive: boolean;
  nitroArmed: boolean;
  subscribeSpeed?: (cb: (speed: number, isLit: boolean, boostIntensity?: number) => void) => () => void;
}) {
  const numRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!subscribeSpeed) return;
    return subscribeSpeed((liveSpeed, liveLit) => {
      if (numRef.current) {
        numRef.current.textContent = String(Math.round(Math.max(0, liveSpeed)));
        numRef.current.style.color = liveLit ? '#FACC15' : '#FFFFFF';
      }
    });
  }, [subscribeSpeed]);

  const driftPill =
    driftTier === 3
      ? { label: 'Drift Roxo', text: 'text-[#E9D5FF]' }
      : driftTier === 2
        ? { label: 'Drift Laranja', text: 'text-[#FDBA74]' }
        : driftTier === 1
          ? { label: 'Drift Azul', text: 'text-[#7DD3FC]' }
          : null;
  const surfPill = driftPill ?? (desert ? DESERT_SURFACE_LABELS : SURFACE_LABELS)[surface] ?? { label: 'Asfalto', text: 'text-[#CBD5E1]' };
  const isLit = nitroActive || nitroArmed;

  return (
    <div className="flex flex-col items-center select-none pointer-events-none">
      <div className="flex items-baseline gap-1 px-3 py-0.5 rounded-full bg-[#0F172A]/76 border border-white/25 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
        <span
          ref={numRef}
          className="font-display font-extrabold text-lg sm:text-xl leading-none tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
          style={{ color: isLit ? '#FACC15' : '#FFFFFF' }}
        >
          {Math.round(Math.max(0, speedKmh))}
        </span>
        <span className="text-[10px] font-bold text-white/75">km/h</span>
      </div>
      <span className={`text-[10px] font-display font-bold mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] ${surfPill.text}`}>
        {surfPill.label}
      </span>
    </div>
  );
}

function triggerTouchHaptic(durationMs = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore unsupported or blocked haptics
  }
}

/** Lightweight, non-blocking portrait orientation hint for phones */
export function PortraitRotateHint({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="pointer-events-auto inline-flex items-center gap-2 bg-[#141D2D]/94 border-2 border-[#0F172A] rounded-full pl-3 pr-2 py-1.5 shadow-[0_4px_0_rgba(10,14,24,0.75)] text-white max-w-[92vw]"
    >
      <Smartphone className="w-4 h-4 text-[#FACC15] rotate-90 shrink-0" />
      <span className="font-display font-bold text-[11px] leading-tight text-white/95">
        Dica: vire na horizontal para visão mais ampla
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dispensar aviso de orientação"
        className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5 text-white/85" />
      </button>
    </div>
  );
}

/** Optional mobile fullscreen toggle button matching RoundCatButton */
export function FullscreenCatButton({
  isFullscreen,
  onClick,
}: {
  isFullscreen: boolean;
  onClick: () => void;
}) {
  return (
    <RoundCatButton
      onClick={onClick}
      ariaLabel={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
      title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
    >
      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </RoundCatButton>
  );
}

/** Multi-touch virtual controller: Zero-re-render Analog Joystick (left) + Responsive Pedals (right) */
export function VirtualTouchControls({
  nitro,
  nitroActive,
  nitroArmed,
  onSteerChange,
  onControlChange,
  compact = false,
}: {
  nitro: number;
  nitroActive: boolean;
  nitroArmed: boolean;
  onSteerChange: (value: number) => void;
  onControlChange: (control: keyof KartInput, active: boolean) => void;
  compact?: boolean;
}) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const leftChevronRef = useRef<SVGSVGElement | null>(null);
  const rightChevronRef = useRef<SVGSVGElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const joyGeomRef = useRef<{ cx: number; cy: number; maxR: number }>({ cx: 0, cy: 0, maxR: 44 });
  const lastSteerSentRef = useRef<number>(0);
  const [joyActive, setJoyActive] = useState(false);

  const [pressed, setPressed] = useState<{
    accelerate: boolean;
    brake: boolean;
    drift: boolean;
    nitro: boolean;
  }>({ accelerate: false, brake: false, drift: false, nitro: false });
  const btnPointersRef = useRef<Record<'accelerate' | 'brake' | 'drift' | 'nitro', number | null>>({
    accelerate: null,
    brake: null,
    drift: null,
    nitro: null,
  });

  // Safety cleanup when unmounted (e.g. pause / finish / toggle off)
  useEffect(() => {
    return () => {
      onSteerChange(0);
      onControlChange('accelerate', false);
      onControlChange('brake', false);
      onControlChange('drift', false);
      onControlChange('nitro', false);
    };
  }, [onSteerChange, onControlChange]);

  const DEADZONE = 0.06;

  const applyKnobVisual = (dx: number, dy: number, steerNorm: number, immediate: boolean) => {
    const knob = knobRef.current;
    if (knob) {
      knob.style.transition = immediate ? 'none' : 'transform 130ms cubic-bezier(0.16, 1, 0.3, 1)';
      knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
    if (leftChevronRef.current) {
      leftChevronRef.current.style.color = steerNorm > 0.16 ? '#FACC15' : 'rgba(255,255,255,0.45)';
    }
    if (rightChevronRef.current) {
      rightChevronRef.current.style.color = steerNorm < -0.16 ? '#FACC15' : 'rgba(255,255,255,0.45)';
    }
  };

  const emitSteer = (nextVal: number) => {
    if (Math.abs(nextVal - lastSteerSentRef.current) < 0.004 && nextVal !== 0) return;
    lastSteerSentRef.current = nextVal;
    onSteerChange(nextVal);
  };

  const updateJoystickFromCoords = (clientX: number, clientY: number) => {
    const { cx, cy, maxR } = joyGeomRef.current;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0.001) {
      const scale = maxR / dist;
      dx *= scale;
      dy *= scale;
    }

    // Engine convention: left = +1, right = -1
    const rawX = -dx / maxR;
    applyKnobVisual(dx, dy, rawX, true);

    const absX = Math.abs(rawX);
    if (absX <= DEADZONE) {
      emitSteer(0);
    } else {
      const u = Math.min(1, (absX - DEADZONE) / (1 - DEADZONE));
      // Smooth progressive curve: steady micro-corrections on straights + snappy full-lock turns
      const curved = Math.sign(rawX) * (0.34 * u + 0.66 * u * u);
      emitSteer(Math.max(-1, Math.min(1, curved)));
    }
  };

  const handleJoyDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    joyGeomRef.current = {
      cx: rect.left + rect.width * 0.5,
      cy: rect.top + rect.height * 0.5,
      maxR: Math.max(34, rect.width * 0.34),
    };
    joyPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on browsers with synthetic pointers
    }
    setJoyActive(true);
    triggerTouchHaptic(8);
    updateJoystickFromCoords(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateJoystickFromCoords(e.clientX, e.clientY);
  };

  const releaseJoystick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    joyPointerIdRef.current = null;
    setJoyActive(false);
    applyKnobVisual(0, 0, 0, false);
    emitSteer(0);
  };

  const releasePedal = (key: 'accelerate' | 'brake' | 'drift' | 'nitro', pointerId: number) => {
    if (btnPointersRef.current[key] !== pointerId) return;
    btnPointersRef.current[key] = null;
    setPressed((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
    onControlChange(key, false);
  };

  const bindPedal = (key: 'accelerate' | 'brake' | 'drift' | 'nitro') => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (btnPointersRef.current[key] !== null) return;
      e.preventDefault();
      e.stopPropagation();
      btnPointersRef.current[key] = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
      setPressed((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      triggerTouchHaptic(key === 'nitro' || key === 'drift' ? 14 : 9);
      onControlChange(key, true);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => releasePedal(key, e.pointerId),
    onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => releasePedal(key, e.pointerId),
    onLostPointerCapture: (e: ReactPointerEvent<HTMLButtonElement>) => releasePedal(key, e.pointerId),
  });

  const fillPct = Math.max(0, Math.min(100, nitro));
  const ringCircumference = 2 * Math.PI * 26;
  const ringOffset = ringCircumference * (1 - fillPct / 100);
  const nitroReady = fillPct > 2;
  const nitroLit = nitroActive || nitroArmed || pressed.nitro;

  const joySizeClass = compact
    ? 'w-[122px] h-[122px]'
    : 'w-[136px] h-[136px] sm:w-[152px] sm:h-[152px] md:w-[162px] md:h-[162px]';
  const knobSizeClass = compact
    ? 'w-[52px] h-[52px]'
    : 'w-[58px] h-[58px] sm:w-[66px] sm:h-[66px] md:w-[70px] md:h-[70px]';
  const secBtnSizeClass = compact
    ? 'w-[60px] h-[60px] text-[10px]'
    : 'w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] md:w-[82px] md:h-[82px] text-[11px]';
  const accelBtnSizeClass = compact
    ? 'w-[76px] h-[76px] text-[11px]'
    : 'w-[84px] h-[84px] sm:w-[94px] sm:h-[94px] md:w-[100px] md:h-[100px] text-xs';

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-none flex items-end justify-between w-full gap-2 sm:gap-3 select-none"
    >
      {/* LEFT: Translucent Glass-Halo Analog Joystick (generous thumb zone, lets the 3D road shine through!) */}
      <div
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={releaseJoystick}
        onPointerCancel={releaseJoystick}
        onLostPointerCapture={releaseJoystick}
        role="application"
        aria-label="Joystick analógico de direção"
        className="pointer-events-auto p-2 -m-2 touch-none select-none shrink-0"
      >
        <div
          ref={baseRef}
          className={`relative ${joySizeClass} rounded-full bg-[#0F172A]/48 border-2 border-white/35 shadow-[0_4px_18px_rgba(0,0,0,0.3),inset_0_0_24px_rgba(255,255,255,0.08)] flex items-center justify-center touch-none select-none`}
        >
          {/* Subtle inner guide ring */}
          <div
            className="absolute inset-4 rounded-full border border-dashed border-white/25 pointer-events-none"
            aria-hidden="true"
          />
          <ChevronLeft
            ref={leftChevronRef}
            className="absolute left-2.5 w-5 h-5 pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
            style={{ color: 'rgba(255,255,255,0.55)' }}
          />
          <ChevronRight
            ref={rightChevronRef}
            className="absolute right-2.5 w-5 h-5 pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
            style={{ color: 'rgba(255,255,255,0.55)' }}
          />

          {/* Movable analog thumbstick knob (updated directly via ref for 0 React re-renders) */}
          <div
            ref={knobRef}
            className={`${knobSizeClass} rounded-full border-2 flex items-center justify-center pointer-events-none will-change-transform ${
              joyActive
                ? 'bg-[#FACC15]/88 border-[#FEF08A] text-[#0F172A] shadow-[0_0_20px_rgba(250,204,21,0.75)]'
                : 'bg-[#1E293B]/68 border-white/60 text-white shadow-[0_4px_12px_rgba(0,0,0,0.35)]'
            }`}
            style={{ transform: 'translate3d(0px, 0px, 0)' }}
          >
            <PawIcon
              className={compact ? 'w-6 h-6 opacity-95' : 'w-7 h-7 opacity-95'}
              fill={joyActive ? '#0F172A' : '#FFFFFF'}
            />
          </div>
        </div>
      </div>

      {/* RIGHT: Big, Easy-to-Tap Translucent Glass-Halo Action Pedals (Drift, Nitro, Brake/Reverse, Accelerate) */}
      <div className={`pointer-events-auto flex flex-col items-end ${compact ? 'gap-2' : 'gap-2.5 md:gap-3'} shrink-0 select-none touch-none`}>
        {/* Upper row: Drift + Nitro */}
        <div className={`flex items-center ${compact ? 'gap-2' : 'gap-2.5 md:gap-3'}`}>
          <button
            type="button"
            {...bindPedal('drift')}
            aria-label="Drift"
            className={`${secBtnSizeClass} rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 font-display font-extrabold uppercase tracking-tight touch-none select-none cursor-pointer transition-transform duration-75 ${
              pressed.drift
                ? 'bg-[#38BDF8]/90 border-white text-[#0F172A] scale-95 shadow-[0_0_20px_rgba(56,189,248,0.85)]'
                : 'bg-[#0284C7]/68 border-[#7DD3FC]/85 text-white shadow-[0_4px_14px_rgba(0,0,0,0.32)]'
            }`}
          >
            <Sparkles className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]`} />
            <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">Drift</span>
          </button>

          <button
            type="button"
            {...bindPedal('nitro')}
            aria-label="Nitro"
            className={`relative ${secBtnSizeClass} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 font-display font-extrabold uppercase tracking-tight touch-none select-none cursor-pointer transition-transform duration-75 ${
              !nitroReady
                ? 'bg-[#0F172A]/68 border-white/30 text-white/60 shadow-[0_3px_12px_rgba(0,0,0,0.3)]'
                : nitroLit
                  ? 'bg-[#F97316]/92 border-[#FEF08A] text-[#0F172A] scale-95 shadow-[0_0_26px_rgba(250,204,21,0.95)]'
                  : 'bg-[#E11D48]/74 border-[#FDA4AF]/90 text-white shadow-[0_4px_18px_rgba(244,63,94,0.55)]'
            }`}
          >
            {/* Live circular Nitro charge gauge */}
            <svg
              viewBox="0 0 60 60"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              aria-hidden="true"
            >
              <circle cx="30" cy="30" r="25.5" fill="none" stroke="rgba(15,23,42,0.42)" strokeWidth="5" />
              <circle
                cx="30"
                cy="30"
                r="25.5"
                fill="none"
                stroke={nitroLit ? '#FFFFFF' : '#FDE047'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <Flame className={`relative z-10 fill-current ${compact ? 'w-5 h-5' : 'w-6 h-6'} drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]`} />
            <span className="relative z-10 leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {nitroLit ? 'ON' : `${fillPct}%`}
            </span>
          </button>
        </div>

        {/* Lower row: Brake / Reverse + Primary Accelerate */}
        <div className={`flex items-end ${compact ? 'gap-2' : 'gap-2.5 md:gap-3'}`}>
          <button
            type="button"
            {...bindPedal('brake')}
            aria-label="Ré e Freio"
            className={`${secBtnSizeClass} rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 font-display font-extrabold uppercase tracking-tight touch-none select-none cursor-pointer transition-transform duration-75 ${
              pressed.brake
                ? 'bg-[#F87171]/90 border-white text-[#0F172A] scale-95 shadow-[0_0_18px_rgba(248,113,113,0.8)]'
                : 'bg-[#DC2626]/66 border-[#FCA5A5]/80 text-white shadow-[0_4px_14px_rgba(0,0,0,0.32)]'
            }`}
          >
            <span className={`${compact ? 'text-sm' : 'text-base'} leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]`}>▼</span>
            <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">Ré</span>
          </button>

          <button
            type="button"
            {...bindPedal('accelerate')}
            aria-label="Acelerar"
            className={`${accelBtnSizeClass} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 sm:gap-1 font-display font-extrabold uppercase tracking-tight touch-none select-none cursor-pointer transition-transform duration-75 ${
              pressed.accelerate
                ? 'bg-[#FACC15]/94 border-white text-[#0F172A] scale-95 shadow-[0_0_24px_rgba(250,204,21,0.9)]'
                : 'bg-[#EA580C]/72 border-[#FDE047]/90 text-white shadow-[0_4px_18px_rgba(0,0,0,0.36)]'
            }`}
          >
            <Zap className={`${compact ? 'w-6 h-6' : 'w-7 h-7'} fill-current drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]`} />
            <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">Acelerar</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const WEATHER_META: Record<WeatherKind, { label: string; bg: string; text: string; icon: 'sun' | 'moon' | 'rain' | 'snow' }> = {
  day: { label: 'Dia', bg: 'from-[#38BDF8] to-[#0284C7]', text: 'text-[#FEF08A]', icon: 'sun' },
  night: { label: 'Noite', bg: 'from-[#1E293B] to-[#0F172A]', text: 'text-[#C7D2FE]', icon: 'moon' },
  rain: { label: 'Chuva', bg: 'from-[#475569] to-[#334155]', text: 'text-[#7DD3FC]', icon: 'rain' },
  snow: { label: 'Neve', bg: 'from-[#64748B] to-[#475569]', text: 'text-[#F8FAFC]', icon: 'snow' },
};

/** Compact cartoon race weather indicator badge */
export function WeatherBadge({ weather }: { weather: WeatherKind }) {
  const meta = WEATHER_META[weather] ?? WEATHER_META.day;
  const Icon =
    meta.icon === 'moon' ? Moon : meta.icon === 'rain' ? CloudRain : meta.icon === 'snow' ? Snowflake : Sun;
  return (
    <div
      className={`inline-flex items-center gap-1.5 bg-gradient-to-b ${meta.bg} border-2 border-[#0F172A] rounded-full px-3 py-1 shadow-[0_3px_0_rgba(15,23,42,0.75)] select-none`}
      title={`Clima: ${meta.label}`}
    >
      <Icon className={`w-3.5 h-3.5 ${meta.text} shrink-0`} />
      <span className="font-display font-extrabold text-[11px] uppercase tracking-wide text-white leading-none">
        {meta.label}
      </span>
    </div>
  );
}

/** High-impact animated 3 → 2 → 1 → GO! countdown overlay with traffic light bar, impact ring & Rocket Start gauge */
export function CountdownGoOverlay({
  label,
  rocketGauge = 0,
  rocketSweetSpot = false,
}: {
  label: string;
  rocketGauge?: number;
  rocketSweetSpot?: boolean;
}) {
  if (!label) return null;
  const isGo = label === 'GO!';
  const clampedGauge = Math.max(0, Math.min(1, rocketGauge));
  const isOverrev = clampedGauge > 0.89;

  const palette = isGo
    ? {
        fill: 'linear-gradient(180deg, #FEF08A 0%, #4ADE80 48%, #10B981 100%)',
        stroke: '#064E3B',
        ring: '#4ADE80',
        glow: '0 10px 0 #0F172A, 0 0 42px rgba(74,222,128,0.88)',
        lights: 3,
      }
    : label === '1'
      ? {
          fill: 'linear-gradient(180deg, #FEF9C3 0%, #FACC15 55%, #EA580C 100%)',
          stroke: '#78350F',
          ring: '#FACC15',
          glow: '0 10px 0 #0F172A, 0 0 36px rgba(250,204,21,0.82)',
          lights: 3,
        }
      : label === '2'
        ? {
            fill: 'linear-gradient(180deg, #FFEDD5 0%, #FB923C 55%, #EA580C 100%)',
            stroke: '#7C2D12',
            ring: '#FB923C',
            glow: '0 10px 0 #0F172A, 0 0 32px rgba(251,146,60,0.78)',
            lights: 2,
          }
        : {
            fill: 'linear-gradient(180deg, #FFE4E6 0%, #F87171 50%, #DC2626 100%)',
            stroke: '#7F1D1D',
            ring: '#EF4444',
            glow: '0 10px 0 #0F172A, 0 0 32px rgba(239,68,68,0.78)',
            lights: 1,
          };

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center select-none overflow-hidden">
      <div key={label} className="relative flex flex-col items-center justify-center">
        {/* Expanding radial impact ring */}
        <span
          className="countdown-ring-expand absolute w-48 h-48 sm:w-64 sm:h-64 rounded-full border-[8px] pointer-events-none"
          style={{ borderColor: palette.ring }}
          aria-hidden="true"
        />

        {/* Cartoon race start light bar (● ● ●) */}
        <div
          className={`flex items-center gap-3 px-4 py-2 rounded-full bg-[#0F172A]/92 border-[3px] border-[#0F172A] shadow-[0_5px_0_rgba(0,0,0,0.65)] mb-3 transition-opacity ${
            isGo ? 'opacity-95' : 'opacity-100'
          }`}
        >
          {[0, 1, 2].map((idx) => {
            const lit = idx < palette.lights;
            const dotColor = isGo
              ? '#4ADE80'
              : idx === 0
                ? '#EF4444'
                : idx === 1
                  ? '#F97316'
                  : '#FACC15';
            return (
              <span
                key={idx}
                className="w-5 h-5 sm:w-6 sm:h-6 rounded-full border-2 border-[#0F172A]"
                style={{
                  backgroundColor: lit ? dotColor : '#1E293B',
                  boxShadow: lit ? `0 0 14px ${dotColor}` : 'inset 0 2px 4px rgba(0,0,0,0.7)',
                }}
              />
            );
          })}
        </div>

        {/* Main slam number / GO! burst badge */}
        <div
          className={`relative px-8 py-2 sm:px-12 sm:py-3 rounded-[28px] border-[5px] border-[#0F172A] bg-[#0F172A]/82 ${
            isGo ? 'countdown-go-burst' : 'countdown-slam'
          }`}
          style={{ boxShadow: palette.glow }}
        >
          <span
            className={`block font-display font-black leading-none tracking-tight tabular-nums ${
              isGo ? 'text-[92px] sm:text-[138px] md:text-[156px]' : 'text-[104px] sm:text-[148px] md:text-[168px]'
            }`}
            style={{
              backgroundImage: palette.fill,
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              filter: `drop-shadow(0 6px 0 ${palette.stroke})`,
            }}
          >
            {label}
          </span>
        </div>
      </div>

      {/* Mario Kart 8 Rocket Start Timing Gauge below the countdown badge */}
      {!isGo && (
        <div className="mt-4 w-[240px] sm:w-[290px] bg-[#131D2B]/94 border-[3px] border-[#0F172A] rounded-2xl px-3.5 py-2.5 shadow-[0_6px_0_rgba(10,14,24,0.88)]">
          <div className="flex items-center justify-between text-[11px] font-display font-extrabold uppercase tracking-wide mb-1.5">
            <span className={rocketSweetSpot ? 'text-[#FDE047]' : isOverrev ? 'text-[#F87171]' : 'text-[#94A3B8]'}>
              {rocketSweetSpot
                ? 'ZONA TURBO PERFEITA!'
                : isOverrev
                  ? 'CUIDADO: MOTOR QUENTE!'
                  : 'LARGADA TURBO'}
            </span>
            <span className="text-white/70 normal-case font-semibold">Segure Acelerar no 2!</span>
          </div>

          <div className="relative h-3.5 w-full rounded-full bg-[#0B1220] border-2 border-[#0F172A] overflow-hidden">
            {/* Highlighted Golden Sweet Spot Band (52% - 88%) */}
            <div
              className="absolute inset-y-0 bg-[#FACC15]/28 border-x-2 border-[#FACC15]"
              style={{ left: '52%', width: '36%' }}
            />
            {/* Red Overrev Danger Band (>88%) */}
            <div
              className="absolute inset-y-0 right-0 bg-[#EF4444]/30"
              style={{ width: '12%' }}
            />
            {/* Active RPM Fill */}
            <div
              className="h-full transition-[width] duration-75 ease-out rounded-full"
              style={{
                width: `${Math.round(clampedGauge * 100)}%`,
                background: isOverrev
                  ? 'linear-gradient(90deg, #F97316, #EF4444)'
                  : rocketSweetSpot
                    ? 'linear-gradient(90deg, #FACC15, #4ADE80)'
                    : 'linear-gradient(90deg, #38BDF8, #0EA5E9)',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function renderCatItemSvg(kind: Exclude<CatItemKind, 'none'>) {
  switch (kind) {
    case 'yarn_homing':
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full" aria-hidden="true">
          <circle cx="18" cy="18" r="13" fill="#FB7185" stroke="#0F172A" strokeWidth="2.6" />
          <path d="M8 13 Q18 8 28 15" fill="none" stroke="#881337" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M7 21 Q18 27 29 19" fill="none" stroke="#881337" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M15 6 Q22 18 13 30" fill="none" stroke="#FFE4E6" strokeWidth="2" strokeLinecap="round" />
          <path d="M27 26 Q32 29 33 23" fill="none" stroke="#FB7185" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );
    case 'catnip_shield':
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full" aria-hidden="true">
          <path
            d="M18 4 L30 9 V18 C30 25.2 24.7 30.2 18 32.5 C11.3 30.2 6 25.2 6 18 V9 Z"
            fill="#10B981"
            stroke="#0F172A"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path
            d="M18 9 C13 13 12 19 18 25 C24 19 23 13 18 9 Z"
            fill="#D1FAE5"
            stroke="#064E3B"
            strokeWidth="1.8"
          />
          <line x1="18" y1="11" x2="18" y2="24" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'turbo_fish':
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full" aria-hidden="true">
          <path
            d="M5 18 C9 10 19 9 26 15 L32 10 L30 18 L32 26 L26 21 C19 27 9 26 5 18 Z"
            fill="#F59E0B"
            stroke="#0F172A"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path d="M10 15 Q16 13 21 16" fill="none" stroke="#FEF3C7" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="11.5" cy="17" r="2.1" fill="#0F172A" />
          <circle cx="11" cy="16.4" r="0.7" fill="#FFFFFF" />
        </svg>
      );
    case 'milk_spill':
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full" aria-hidden="true">
          <path
            d="M18 5 C18 5 29 16.5 29 23 C29 28.5 24.1 32 18 32 C11.9 32 7 28.5 7 23 C7 16.5 18 5 18 5 Z"
            fill="#F8FAFC"
            stroke="#0F172A"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path d="M13 23.5 C13 26.2 15.2 28 18 28" fill="none" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="22" cy="19" r="2" fill="#BAE6FD" />
        </svg>
      );
  }
}

/** Slot de item grande com orelhas de gato: vazio, sorteando ou pronto para usar */
export function CatItemHudSlot({
  heldItem,
  rouletteItem,
  rouletteActive,
  shieldActive,
  shieldRemaining,
  onUseItem,
  touch,
  compact = false,
}: {
  heldItem: CatItemKind;
  rouletteItem: CatItemKind;
  rouletteActive: boolean;
  shieldActive: boolean;
  shieldRemaining: number;
  onUseItem: () => void;
  touch: boolean;
  compact?: boolean;
}) {
  const displayItem: CatItemKind = rouletteActive ? rouletteItem : heldItem;
  const hasItem = !rouletteActive && heldItem !== 'none';
  const meta = displayItem !== 'none' ? CAT_ITEM_META[displayItem] : null;
  const frameColor = hasItem ? '#FACC15' : rouletteActive ? '#A5B4FC' : '#526277';
  const statusLabel = rouletteActive ? 'Sorteando' : meta ? meta.name : 'Sem item';

  return (
    <div
      className={`pointer-events-auto relative flex flex-col items-center select-none ${
        compact ? 'w-[76px]' : 'w-[88px] sm:w-[108px]'
      }`}
    >
      {/* key: a entrada animada toca só na troca de estado, nunca em laço */}
      <button
        key={rouletteActive ? 'roulette' : heldItem}
        type="button"
        onClick={onUseItem}
        disabled={!hasItem && !rouletteActive}
        aria-label={hasItem && meta ? `Usar item: ${meta.name}` : rouletteActive ? 'Sorteando item' : 'Sem item'}
        title={hasItem && meta ? `${meta.name}: ${meta.shortDesc} (tecla F)` : undefined}
        className={`relative w-full ${compact ? 'pt-2.5' : 'pt-3.5'} ${
          hasItem ? 'item-ready-pop cursor-pointer' : 'cursor-default'
        }`}
      >
        <svg viewBox="0 0 108 34" className="absolute top-0 inset-x-0 w-full" aria-hidden="true">
          <path d="M8 34 L14 2 L44 20 Z" fill={frameColor} stroke="#0F172A" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M100 34 L94 2 L64 20 Z" fill={frameColor} stroke="#0F172A" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M16 24 L19 10 L34 19 Z" fill="#F9A8B8" />
          <path d="M92 24 L89 10 L74 19 Z" fill="#F9A8B8" />
        </svg>

        {/* Contorno marinho + moldura colorida + miolo na cor do item */}
        <span
          className="relative block aspect-square rounded-[22px] border-[3px] border-[#0F172A] p-[5px] shadow-[0_5px_0_#0F172A]"
          style={{ backgroundColor: frameColor }}
        >
          <span
            className={`flex w-full h-full items-center justify-center rounded-[13px] border-2 border-[#0F172A] ${
              compact ? 'p-1' : 'p-1.5'
            }`}
            style={{ backgroundColor: hasItem && meta ? meta.accent : rouletteActive ? '#312E81' : '#1B283A' }}
          >
            {displayItem !== 'none' ? (
              renderCatItemSvg(displayItem)
            ) : (
              <PawIcon className="w-3/5 h-3/5 opacity-40" fill="#CBD5E1" />
            )}
          </span>
        </span>

        {hasItem && (
          <span className="absolute -right-1.5 -bottom-1.5 min-w-7 h-7 px-1.5 flex items-center justify-center rounded-lg border-[2.5px] border-[#0F172A] bg-white font-display font-black text-sm leading-none text-[#0F172A]">
            {touch ? <PawIcon className="w-4 h-4" fill="#0F172A" /> : 'F'}
          </span>
        )}
      </button>

      {/* Sempre presente, para a coluna não pular quando o item chega */}
      <span
        className={`mt-2.5 px-2 py-1 rounded-full border-2 border-[#0F172A] font-display font-extrabold text-[11px] leading-none whitespace-nowrap ${
          hasItem ? 'bg-[#FACC15] text-[#0F172A]' : 'bg-[#131D2B] text-[#E2E8F0]'
        }`}
      >
        {statusLabel}
      </span>

      {/* Tempo restante do Escudo Catnip */}
      {shieldActive && (
        <div className="absolute top-full mt-1 flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#064E3B] border-2 border-[#0F172A]">
          <Shield className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
          <div className="w-12 h-2 rounded-full bg-[#022C22] overflow-hidden border border-[#0F172A]">
            <div
              className="h-full w-full origin-left bg-[#34D399]"
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, shieldRemaining))})` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** Compact edge-anchored Adrenaline indicator for Slipstream drafting & 360° Air Tricks */
export function AdrenalineMicroHud({
  slipstreamCharge,
  airTrickAvailable,
  onAirTrick,
}: {
  slipstreamCharge: number;
  airTrickAvailable: boolean;
  onAirTrick: () => void;
}) {
  const showSlipstream = slipstreamCharge > 0.08;
  if (!showSlipstream && !airTrickAvailable) return null;

  return (
    <div className="pointer-events-none flex flex-col items-center gap-1.5 select-none">
      {airTrickAvailable && (
        <button
          type="button"
          onClick={onAirTrick}
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-[#0F172A] text-[#0F172A] font-display font-black text-xs sm:text-sm uppercase tracking-wide shadow-[0_4px_0_#0F172A,0_0_20px_rgba(250,204,21,0.7)] active:translate-y-0.5 cursor-pointer"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>MANOBRA 360°!</span>
          <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-[#0F172A]/15 text-[10px]">SHIFT / ESPAÇO</span>
        </button>
      )}

      {showSlipstream && (
        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[#0E1624]/92 border-2 border-[#0F172A] shadow-[0_3px_0_#0F172A]">
          <Wind className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
          <span className="font-display font-extrabold text-[10px] uppercase tracking-wider text-[#BAE6FD]">
            VÁCUO
          </span>
          <div className="w-20 sm:w-24 h-2 rounded-full bg-[#082F49] border border-[#0F172A] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${Math.round(Math.min(1, slipstreamCharge) * 100)}%`,
                background: 'linear-gradient(90deg, #38BDF8, #A5F3FC)',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** 1–3 Golden Stars Rating Badge for the Post-Race Victory Ribbon */
export function VictoryStarsBadge({ stars }: { stars: 1 | 2 | 3 }) {
  return (
    <div
      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#0E1624] border-2 border-[#0F172A]"
      aria-label={`Avaliação da corrida: ${stars} de 3 estrelas`}
    >
      {[1, 2, 3].map((idx) => {
        const earned = idx <= stars;
        return (
          <Star
            key={idx}
            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
              earned ? 'text-[#FACC15] fill-[#FACC15]' : 'text-[#334155] fill-[#1E293B]'
            }`}
          />
        );
      })}
    </div>
  );
}

const MEDAL_TONE_STYLES: Record<RaceMedal['tone'], string> = {
  gold: 'bg-[#422006]/95 border-[#FACC15] text-[#FEF08A]',
  cyan: 'bg-[#082F49]/95 border-[#38BDF8] text-[#E0F2FE]',
  emerald: 'bg-[#022C22]/95 border-[#34D399] text-[#D1FAE5]',
  rose: 'bg-[#4C0519]/95 border-[#FB7185] text-[#FFE4E6]',
};

/** Compact Lap Splits + Race Medals row inside the Victory Bottom Strip */
export function VictorySummaryStrip({
  summary,
  compact = false,
}: {
  summary: RaceSummary;
  compact?: boolean;
}) {
  if (!summary || (summary.lapSplits.length === 0 && summary.medals.length === 0)) return null;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 border-b border-white/10 ${
        compact ? 'mb-1.5 pb-1.5' : 'mb-2 pb-2'
      }`}
    >
      {/* Lap Splits (V1 / V2 / V3) */}
      {summary.lapSplits.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-display font-extrabold text-[10px] uppercase tracking-wider text-[#94A3B8]">
            Parciais
          </span>
          {summary.lapSplits.map((sec, idx) => {
            const isBest = idx === summary.bestLapIndex;
            return (
              <div
                key={idx}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-mono font-bold tabular-nums ${
                  isBest
                    ? 'bg-[#422006] border-[#FACC15] text-[#FEF08A]'
                    : 'bg-[#0E1624] border-white/10 text-[#CBD5E1]'
                }`}
              >
                <span className="font-display text-[10px] opacity-80">V{idx + 1}</span>
                <span>{formatTimeShort(sec)}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Contextual Race Medals (up to 4) */}
      {summary.medals.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {summary.medals.map((medal) => (
            <div
              key={medal.id}
              title={medal.subtitle}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] sm:text-[11px] font-display font-extrabold leading-tight ${MEDAL_TONE_STYLES[medal.tone]}`}
            >
              <Award className="w-3 h-3 shrink-0" />
              <span>{medal.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

