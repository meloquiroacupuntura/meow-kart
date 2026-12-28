import { memo, useMemo } from 'react';
import type { MinimapBlip, MinimapMeta } from '../game/types';

interface MinimapProps {
  path: Array<{ x: number; y: number }>;
  meta?: MinimapMeta;
  blips: MinimapBlip[];
}

function buildPolyline(points: Array<{ x: number; y: number }>, pad: number, inner: number, closed: boolean): string {
  if (points.length === 0) return '';
  const body = points
    .map((pt, idx) => {
      const px = pad + pt.x * inner;
      const py = pad + pt.y * inner;
      return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
  return closed ? body + ' Z' : body;
}

export const Minimap = memo(function Minimap({ path, meta, blips }: MinimapProps) {
  const size = 188;
  const pad = 16;
  const inner = size - pad * 2;

  const trackD = useMemo(() => buildPolyline(path, pad, inner, true), [path, pad, inner]);
  const riverD = useMemo(
    () => (meta?.riverPath ? buildPolyline(meta.riverPath, pad, inner, false) : ''),
    [meta?.riverPath, pad, inner]
  );

  if (path.length === 0) return null;

  return (
    <div className="relative pt-3.5 select-none">
      {/* Cat ears framing top of minimap */}
      <svg
        width="178"
        height="26"
        viewBox="0 0 178 26"
        className="absolute top-0 left-1/2 -translate-x-1/2 pointer-events-none z-0"
        aria-hidden="true"
      >
        <path d="M16 24 L24 2 L50 16 Z" fill="#526277" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M24 20 L29 8 L43 16 Z" fill="#CBD5E1" opacity="0.48" />
        <path d="M162 24 L154 2 L128 16 Z" fill="#526277" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M154 20 L149 8 L135 16 Z" fill="#CBD5E1" opacity="0.48" />
      </svg>

      <div className="relative z-10 bg-[#475569] border-[3px] border-[#0F172A] rounded-[22px] p-1.5 shadow-[0_6px_0_rgba(15,23,42,0.65)]">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label="Minimapa da pista">
          <defs>
            <clipPath id="meow-minimap-clip">
              <rect x={2} y={2} width={size - 4} height={size - 4} rx={14} />
            </clipPath>
          </defs>

          <g clipPath="url(#meow-minimap-clip)">
            {/* Subtle slate-navy radar background */}
            <rect x={0} y={0} width={size} height={size} fill="rgba(22, 34, 48, 0.94)" />

            {/* Winding blue river */}
            {riverD && (
              <path
                d={riverD}
                fill="none"
                stroke="rgba(56, 189, 248, 0.55)"
                strokeWidth={11}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Spiral tower accent halo */}
            {meta && (
              <circle
                cx={pad + meta.spiralPoint.x * inner}
                cy={pad + meta.spiralPoint.y * inner}
                r={15}
                fill="rgba(245, 158, 11, 0.16)"
                stroke="rgba(251, 191, 36, 0.65)"
                strokeWidth={1.5}
                strokeDasharray="3 2"
              />
            )}

            {/* Outer track kerb border */}
            <path
              d={trackD}
              fill="none"
              stroke="rgba(248, 250, 252, 0.34)"
              strokeWidth={12}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Track asphalt surface */}
            <path
              d={trackD}
              fill="none"
              stroke="#1E293B"
              strokeWidth={8.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Center racing line */}
            <path
              d={trackD}
              fill="none"
              stroke="rgba(254, 249, 195, 0.72)"
              strokeWidth={1.6}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray="4 4"
            />

            {/* Start / Finish checkered marker */}
            {meta && (
              <g transform={`translate(${pad + meta.startPoint.x * inner}, ${pad + meta.startPoint.y * inner})`}>
                <rect x={-3} y={-7} width={6} height={14} rx={1} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.2} />
                <rect x={-2.5} y={-6.5} width={2.5} height={3.5} fill="#0F172A" />
                <rect x={0} y={-3} width={2.5} height={3.5} fill="#0F172A" />
                <rect x={-2.5} y={0.5} width={2.5} height={3.5} fill="#0F172A" />
                <rect x={0} y={4} width={2.5} height={3} fill="#0F172A" />
              </g>
            )}

            {/* Rival karts */}
            {blips
              .filter((b) => !b.isPlayer)
              .map((b) => (
                <circle
                  key={b.id}
                  cx={pad + b.x * inner}
                  cy={pad + b.y * inner}
                  r={4.5}
                  fill={b.color}
                  stroke="#0F172A"
                  strokeWidth={1.6}
                />
              ))}

            {/* Player directional arrow marker (rotates with real heading!) */}
            {blips
              .filter((b) => b.isPlayer)
              .map((b) => {
                const cx = pad + b.x * inner;
                const cy = pad + b.y * inner;
                // World +Z points downward (+Y) in minimap coords; heading=0 => +Z => 180deg down
                const deg = b.heading !== undefined ? ((Math.PI - b.heading) * 180) / Math.PI : 0;
                return (
                  <g key={b.id} transform={`translate(${cx}, ${cy}) rotate(${deg.toFixed(1)})`}>
                    <polygon
                      points="0,-9 6.5,5.5 0,2.5 -6.5,5.5"
                      fill="#FACC15"
                      stroke="#0F172A"
                      strokeWidth={1.7}
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}
          </g>
        </svg>
      </div>
    </div>
  );
});
