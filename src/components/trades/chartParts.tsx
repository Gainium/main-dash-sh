/* eslint-disable spacing/no-hardcoded-font-size */
import type React from 'react';

import { FoldVertical, Minus, Plus, UnfoldVertical } from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * Native SVG label for a Recharts `ReferenceLine`: a coloured price pill drawn
 * in the Y-axis column (far left), on top of the grey tick labels and aligned to
 * the line's height, plus a "% to reach" tag at the right end of the line. Drawn
 * in the SVG so it tracks the line exactly; `viewBox` is the line's plot-area
 * rect (x = plot left, width = plot width, y = the line).
 */
export const ReferenceLineLabel = (props: {
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
  priceText?: string;
  pctText?: string | null;
  /** What the line is (TP, SL, DCA…), drawn at its start. */
  name?: string;
  color?: string;
}) => {
  const { viewBox, priceText = '', pctText, name, color = '#888' } = props;
  const lineX = viewBox?.x ?? 0;
  const y = viewBox?.y ?? 0;
  const width = viewBox?.width ?? 0;
  const pillH = 15;
  const padX = 4;
  const pillW = Math.max(priceText.length * 6.2 + padX * 2, 22);
  // Butt the pill's RIGHT edge against the line's start (plot-area left), so the
  // line appears to emanate from the pill (Cornix-style) — no gap between them.
  // It overlaps the grey tick column at this height; the opaque fill covers it.
  const pillX = Math.max(1, lineX - pillW);
  return (
    <g>
      <rect
        x={pillX}
        y={y - pillH / 2}
        rx={3}
        ry={3}
        width={pillW}
        height={pillH}
        fill={color}
      />
      <text
        x={pillX + padX}
        y={y}
        dominantBaseline="central"
        fontSize={10.5}
        fontWeight={600}
        fill="#ffffff"
      >
        {priceText}
      </text>
      {name ? (
        <text
          x={lineX + 4}
          y={y - 7}
          dominantBaseline="central"
          fontSize={9.5}
          fontWeight={700}
          letterSpacing={0.3}
          fill={color}
          // A card-coloured outline keeps the name readable over candles.
          stroke="var(--color-card)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {name}
        </text>
      ) : null}
      {pctText ? (
        <text
          x={lineX + width - 4}
          y={y - 7}
          textAnchor="end"
          dominantBaseline="central"
          fontSize={10.5}
          fontWeight={700}
          fill={color}
        >
          {pctText}
        </text>
      ) : null}
    </g>
  );
};

/**
 * The card chart's zoom / range control: shown on card hover like the ⋮ menu
 * (it sits over the newest prices), always on touch, and while zoomed so the
 * current window stays readable.
 */
export function ChartControls({
  zoom,
  setZoom,
  zoomLevels,
  windowLabel,
  canCut,
  fullRange,
  setFullRange,
}: {
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  zoomLevels: number;
  windowLabel: string;
  canCut: boolean;
  fullRange: boolean;
  setFullRange: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    <div
      // Shown on card hover like the ⋮ menu (it sits over
      // the newest prices); always on touch, and while
      // zoomed so the current window stays readable.
      className={cn(
        'absolute top-0 right-0 z-10 flex items-center rounded-md border border-border bg-background/80 backdrop-blur-sm text-muted-foreground transition-opacity focus-within:opacity-100',
        zoom === 0 &&
          !fullRange &&
          'sm:opacity-0 sm:group-hover/card:opacity-100 sm:group-focus-within/card:opacity-100'
      )}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {canCut && (
        <button
          type="button"
          aria-label={
            fullRange ? 'Cut empty price range' : 'Show full price range'
          }
          title={fullRange ? 'Cut empty price range' : 'Show full price range'}
          onClick={() => setFullRange((f) => !f)}
          className={cn(
            'h-4 w-4 flex items-center justify-center hover:text-foreground',
            zoomLevels > 1 && 'border-r border-border'
          )}
        >
          {fullRange ? (
            <FoldVertical className="h-3 w-3" />
          ) : (
            <UnfoldVertical className="h-3 w-3" />
          )}
        </button>
      )}
      {zoomLevels > 1 && (
        <>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom === 0}
            onClick={() => setZoom((z) => Math.max(0, z - 1))}
            className="h-4 w-4 flex items-center justify-center hover:text-foreground disabled:opacity-30 disabled:cursor-default"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="px-0.5 text-[9px] leading-none tabular-nums min-w-[20px] text-center">
            {windowLabel}
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= zoomLevels - 1}
            onClick={() => setZoom((z) => Math.min(zoomLevels - 1, z + 1))}
            className="h-4 w-4 flex items-center justify-center hover:text-foreground disabled:opacity-30 disabled:cursor-default"
          >
            <Plus className="h-3 w-3" />
          </button>
        </>
      )}
    </div>
  );
}
