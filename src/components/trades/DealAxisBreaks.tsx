import { usePlotArea, useYAxisDomain } from 'recharts';

import type { AxisBreak } from '@/utils/trades/axisBreak';

const ZIGZAG_STEP = 5;
const ZIGZAG_AMPLITUDE = 1.2;

/** A zigzag edge from `x0` to `x1` around `y`. */
function zigzag(x0: number, x1: number, y: number, reverse = false): string {
  const pts: string[] = [];
  let up = true;
  for (let x = x0; x <= x1 + 0.01; x += ZIGZAG_STEP / 2) {
    pts.push(
      `${Math.min(x, x1).toFixed(1)} ${(y + (up ? -1 : 1) * ZIGZAG_AMPLITUDE).toFixed(1)}`
    );
    up = !up;
  }
  if (reverse) pts.reverse();
  return pts.join('L');
}

/**
 * The cut price ranges of the card chart, drawn like the Telegram deal chart's:
 * a band in the card colour with zigzag edges across the plot. Clicking one
 * shows the chart at full range.
 */
export function DealAxisBreaks({
  gaps,
  onExpand,
}: {
  /** Cuts in plotted values (see `brokenScale`). */
  gaps: readonly AxisBreak[];
  onExpand: () => void;
}) {
  const plot = usePlotArea();
  const yDomain = useYAxisDomain();
  if (!plot || !yDomain || !gaps.length) return null;
  const [y0, y1] = yDomain.map(Number);
  if (!(y1 > y0)) return null;
  const py = (v: number) =>
    plot.y + plot.height - ((v - y0) / (y1 - y0)) * plot.height;
  const x0 = plot.x;
  const x1 = plot.x + plot.width;
  return (
    <g>
      {gaps.map((g) => {
        const top = py(g.end);
        const bottom = py(g.start);
        const band = `M${zigzag(x0, x1, top)}L${zigzag(x0, x1, bottom, true)}Z`;
        return (
          <g
            key={g.start}
            role="button"
            aria-label="Show full price range"
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onExpand();
            }}
          >
            {/* Wider invisible target: the band itself is a few px tall. */}
            <rect
              x={x0}
              y={top - 5}
              width={x1 - x0}
              height={bottom - top + 10}
              fill="transparent"
            />
            <path d={band} fill="var(--color-card)" />
            <path
              d={`M${zigzag(x0, x1, top)}`}
              fill="none"
              stroke="var(--color-muted-foreground)"
              strokeOpacity={0.45}
              strokeWidth={0.75}
            />
            <path
              d={`M${zigzag(x0, x1, bottom)}`}
              fill="none"
              stroke="var(--color-muted-foreground)"
              strokeOpacity={0.45}
              strokeWidth={0.75}
            />
          </g>
        );
      })}
    </g>
  );
}
