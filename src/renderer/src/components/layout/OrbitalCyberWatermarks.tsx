import { memo } from 'react';

// Pixel-art hacker skull & crossbones inspired by the retro CRT Receiver panel
export const PIXEL_SKULL_ROWS = [
  '.....#########.....',
  '....###########....',
  '...#############...',
  '..###..#####..###..',
  '..###..#####..###..',
  '..#####.###.#####..',
  '....####...####....',
  '.##..###.#.###..##.',
  '...#############...',
  '.##..##..#..##..##.',
  '..#.............#..',
];

// Classic hacker padlock pixel grid
export const PIXEL_LOCK_ROWS = [
  '..#####..',
  '.#.....#.',
  '.#.....#.',
  '#########',
  '#########',
  '###.#.###',
  '####.####',
  '###...###',
  '#########',
];

// Classic CRT terminal prompt (>_) pixel grid
export const PIXEL_TERMINAL_ROWS = [
  '##..........',
  '.##.........',
  '..##........',
  '...##.......',
  '..##........',
  '.##.........',
  '##...######.',
];

// Mini pixel cyber mask / skull head inspired by the retro Upload panel
export const PIXEL_MASK_ROWS = [
  '.#######.',
  '#########',
  '##.###.##',
  '#########',
  '.##.#.##.',
  '.#.#.#.#.',
  '..#####..',
];

function PixelGrid({
  rows,
  x,
  y,
  cell,
  gap,
  fill,
  opacity,
}: {
  rows: string[];
  x: number;
  y: number;
  cell: number;
  gap: number;
  fill: string;
  opacity: number;
}) {
  const size = Math.max(1, cell - gap);
  const rx = Math.max(0.8, size * 0.16);
  return (
    <g transform={`translate(${x}, ${y})`} opacity={opacity}>
      {rows.map((row, r) =>
        row.split('').map((ch, c) =>
          ch === '#' ? (
            <rect
              key={`${r}_${c}`}
              x={c * cell}
              y={r * cell}
              width={size}
              height={size}
              rx={rx}
              fill={fill}
            />
          ) : null
        )
      )}
    </g>
  );
}

export interface OrbitalCyberWatermarksProps {
  width: number;
  height: number;
  cx: number;
  cy: number;
  waveLevels: number[];
  isWorking: boolean;
  hasSecurityAlert: boolean;
  activityHeat: number;
}

/**
 * Quiet, theme-reactive retro CRT pixel-art & wireframe hacker watermarks distributed
 * in the background corners and gaps around the center Orbital Core:
 *   - Center: Pixel Skull & Crossbones (Receiver)
 *   - Top-Left: Pixel Padlock
 *   - Top-Right: Live Stepped Signal Waveform (Transfer — pulses calmly with real agent activity)
 *   - Mid-Left: Terminal Prompt (>_)
 *   - Mid-Right: Matrix Status Bars (Scripts)
 *   - Bottom-Left: Wireframe Open Folder + Progress Bar (Download)
 *   - Bottom-Right: Mini Pixel Cyber Mask (Upload)
 */
export const OrbitalCyberWatermarks = memo(function OrbitalCyberWatermarks({
  width,
  height,
  cx,
  cy,
  waveLevels,
  isWorking,
  hasSecurityAlert,
  activityHeat,
}: OrbitalCyberWatermarksProps) {
  const accentFill = hasSecurityAlert ? 'var(--edit-remove)' : 'var(--accent)';
  const safeLevels =
    waveLevels.length >= 12
      ? waveLevels.slice(0, 12)
      : [2, 3, 5, 4, 3, 6, 5, 3, 2, 4, 3, 2].map((base, i) =>
          waveLevels[i] !== undefined ? waveLevels[i]! : base
        );

  // Subtle responsive corner/flank anchors
  const leftX = Math.max(22, Math.round(width * 0.05));
  const rightWaveX = Math.max(leftX + 120, width - 168);
  const topY = Math.max(24, Math.round(height * 0.06));
  const bottomY = Math.max(topY + 120, height - 96);
  const midY = Math.round(cy - 32);

  // Progress width for Download wireframe bar & Scripts matrix rows reflects real activityHeat
  const downloadFillCols = Math.max(3, Math.min(10, Math.round(3 + activityHeat * 7)));
  const scriptBars = [
    Math.max(2, Math.min(8, Math.round(2 + (safeLevels[0] ?? 2)))),
    Math.max(3, Math.min(8, Math.round(2 + (safeLevels[3] ?? 3)))),
    Math.max(2, Math.min(8, Math.round(1 + (safeLevels[6] ?? 2)))),
    Math.max(4, Math.min(8, Math.round(3 + activityHeat * 5))),
  ];

  return (
    <g aria-hidden="true">
      {/* 1) Center Pixel-Art Hacker Skull & Crossbones (Receiver) */}
      <PixelGrid
        rows={PIXEL_SKULL_ROWS}
        x={cx - Math.round((PIXEL_SKULL_ROWS[0]!.length * 14) / 2)}
        y={cy - Math.round((PIXEL_SKULL_ROWS.length * 14) / 2) - 8}
        cell={14}
        gap={2.5}
        fill={accentFill}
        opacity={0.22}
      />

      {/* 2) Top-Left: Retro Pixel Padlock */}
      <PixelGrid
        rows={PIXEL_LOCK_ROWS}
        x={leftX}
        y={topY}
        cell={8}
        gap={1.5}
        fill={accentFill}
        opacity={0.28}
      />

      {/* 3) Top-Right: Live Stepped Pixel Signal Waveform (Transfer — pulses calmly when agent works) */}
      <g transform={`translate(${rightWaveX}, ${topY})`} opacity={0.28}>
        {/* Fine faint CRT grid behind the waveform */}
        <rect
          x={-4}
          y={-4}
          width={132}
          height={68}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity={0.35}
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {safeLevels.map((lvl, idx) => {
          const blocks = Math.max(1, Math.min(6, Math.round(lvl)));
          const barX = idx * 10 + 2;
          return (
            <g
              key={`wv_${idx}`}
              className={isWorking ? 'orbital-wave-bar' : undefined}
              style={
                isWorking
                  ? { animationDelay: `${(idx % 6) * 140}ms`, transformOrigin: `${barX + 4}px 58px` }
                  : undefined
              }
            >
              {Array.from({ length: blocks }).map((_, b) => (
                <rect
                  key={`b_${b}`}
                  x={barX}
                  y={52 - b * 9}
                  width={8}
                  height={7}
                  rx={1}
                  fill="var(--accent)"
                />
              ))}
            </g>
          );
        })}
      </g>

      {/* 4) Mid-Left: Retro Terminal Prompt (>_) */}
      <PixelGrid
        rows={PIXEL_TERMINAL_ROWS}
        x={Math.max(18, Math.round(width * 0.03))}
        y={midY}
        cell={7}
        gap={1.4}
        fill="var(--read-glow)"
        opacity={0.28}
      />

      {/* 5) Mid-Right: Matrix Status Bars (Scripts panel inspired) */}
      <g transform={`translate(${Math.max(leftX + 120, width - 108)}, ${midY})`} opacity={0.28}>
        <rect x={-4} y={-4} width={92} height={54} fill="none" stroke="var(--read-glow)" strokeWidth={1} strokeDasharray="3 3" />
        {scriptBars.map((count, row) =>
          Array.from({ length: 8 }).map((_, col) => (
            <rect
              key={`sc_${row}_${col}`}
              x={col * 10 + 2}
              y={row * 12 + 2}
              width={7.5}
              height={7.5}
              rx={1}
              fill={col < count ? 'var(--accent)' : 'var(--border)'}
              fillOpacity={col < count ? 1 : 0.45}
            />
          ))
        )}
      </g>

      {/* 6) Bottom-Left: Wireframe Open Folder + Pixel Progress Bar (Download panel inspired) */}
      <g transform={`translate(${leftX}, ${bottomY})`} opacity={0.28}>
        {/* Wireframe open folder silhouette */}
        <path
          d="M4 18V8H22L28 14H46V18M4 18H48L42 40H8L4 18Z"
          fill="none"
          stroke="var(--read-glow)"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        {/* Chunky pixel progress track underneath */}
        <rect x={2} y={48} width={104} height={11} rx={1.5} fill="none" stroke="var(--accent)" strokeWidth={1.2} />
        {Array.from({ length: downloadFillCols }).map((_, c) => (
          <rect key={`dl_${c}`} x={5 + c * 9.8} y={50.5} width={7.5} height={6} rx={1} fill="var(--accent)" />
        ))}
      </g>

      {/* 7) Bottom-Right: Mini Pixel Cyber Mask / Skull Head (Upload panel inspired) */}
      <PixelGrid
        rows={PIXEL_MASK_ROWS}
        x={Math.max(leftX + 120, width - 96)}
        y={bottomY + 4}
        cell={8}
        gap={1.5}
        fill="var(--accent)"
        opacity={0.28}
      />
    </g>
  );
});
