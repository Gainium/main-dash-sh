/* eslint-disable react-refresh/only-export-components */
import React from 'react';

/* Shared utilities and primitives for the bot wizard animations.
   Each bot animation (DCA / Grid / Combo / Signal) lives in its own file and
   pulls from here so they share one visual language: a faint chart grid,
   thin dotted order levels with a small tag on the left, a price line with a
   soft glow and a leading "head" dot, and small fill markers.

   All animations use the same 320×180 viewBox so they line up in the
   wizard. SMIL `<animate>` elements drive SVG attribute animation — they
   work natively on attributes like r/opacity/transform without the
   `transform-box: fill-box` quirks CSS transforms on SVG nodes have. */

export type Props = {
  className?: string;
  title?: string;
};

export const PRIMARY = 'var(--color-primary, oklch(0.705 0.187 47.6))';
export const SUCCESS = 'var(--color-success, oklch(0.627 0.17 149.21))';
export const DESTRUCTIVE = 'var(--color-destructive, oklch(0.577 0.215 27.3))';
export const FONT = 'ui-sans-serif, system-ui, sans-serif';

/** Animation cycle config used by the shared PendingLine / FillDot components. */
export type AnimCycle = { cycle: string; fadeOut: number; reset: number };

/** A SMIL timeline: `values` and `keyTimes` strings of equal length. */
export type Timeline = { values: string; keyTimes: string; discrete?: boolean };

/** Build a fill-dot radius timeline: stays 0, pops to peak at `t`,
    settles to `settled`, holds until fadeOut, shrinks to 0, stays. */
export const dotPopValues = (
  t: number,
  peak: number,
  settled: number,
  c: AnimCycle
) => ({
  values: `0; 0; ${peak}; ${settled}; ${settled}; 0; 0`,
  keyTimes: `0; ${t}; ${t + 0.025}; ${t + 0.05}; ${c.fadeOut}; ${c.reset}; 1`,
});

/** Build a single opacity timeline that handles show, hide, and reappear cases.
    Two separate <animate> elements on the same attribute don't both apply —
    SMIL only honors one, which would cause buy/sell lines to superimpose. */
export const lineOpacity = (
  showFrom: number | undefined,
  hideAt: number | undefined,
  reappearAt: number | undefined,
  c: AnimCycle
) => {
  if (showFrom !== undefined && hideAt !== undefined) {
    return { values: '0; 1; 0', keyTimes: `0; ${showFrom}; ${hideAt}` };
  }
  if (showFrom !== undefined) {
    return { values: '0; 1; 0', keyTimes: `0; ${showFrom}; ${c.fadeOut}` };
  }
  if (hideAt !== undefined && reappearAt !== undefined) {
    return { values: '1; 0; 1', keyTimes: `0; ${hideAt}; ${reappearAt}` };
  }
  if (hideAt !== undefined) {
    return { values: '1; 0; 1', keyTimes: `0; ${hideAt}; ${c.reset}` };
  }
  return { values: '1; 0; 1', keyTimes: `0; ${c.fadeOut}; ${c.reset}` };
};

/** Faint chart grid behind every animation. */
export const ChartBackdrop: React.FC = () => (
  <g stroke="currentColor" strokeOpacity="0.06" strokeWidth="1">
    {[30, 60, 90, 120, 150].map((y) => (
      <line key={`h${y}`} x1="0" x2="320" y1={y} y2={y} />
    ))}
    {[40, 80, 120, 160, 200, 240, 280].map((x) => (
      <line key={`v${x}`} x1={x} x2={x} y1="0" y2="180" />
    ))}
  </g>
);

const tagWidth = (label: string) => Math.round(label.length * 4.6 + 9);

/** A small rounded label tag, vertically centred on `y`, left edge at `x`. */
export const Tag: React.FC<{
  x: number;
  y: number;
  label: string;
  color: string;
  solid?: boolean;
}> = ({ x, y, label, color, solid }) => {
  const w = tagWidth(label);
  return (
    <g>
      <rect
        x={x}
        y={y - 5.5}
        width={w}
        height="11"
        rx="3"
        fill={color}
        fillOpacity={solid ? 1 : 0.16}
        stroke={color}
        strokeOpacity={solid ? 0 : 0.45}
        strokeWidth="0.75"
      />
      <text
        x={x + w / 2}
        y={y + 0.4}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="6.5"
        fontWeight="700"
        letterSpacing="0.4"
        fill={solid ? 'white' : color}
        fontFamily={FONT}
      >
        {label}
      </text>
    </g>
  );
};

/** One order level: dotted line across the chart with a tag on the left.
    `opacity` fades the whole level; `shift` moves it vertically (discrete
    translate steps, e.g. a TP that follows the average down). */
export const OrderLevel: React.FC<{
  y: number;
  color: string;
  label: string;
  cycle: string;
  opacity?: Timeline;
  initialOpacity?: number;
  shift?: Timeline;
  emphasis?: boolean;
}> = ({ y, color, label, cycle, opacity, initialOpacity = 1, shift, emphasis }) => {
  const w = tagWidth(label);
  return (
    <g opacity={initialOpacity}>
      {opacity && (
        <animate
          attributeName="opacity"
          dur={cycle}
          repeatCount="indefinite"
          calcMode={opacity.discrete ? 'discrete' : 'linear'}
          values={opacity.values}
          keyTimes={opacity.keyTimes}
        />
      )}
      {shift && (
        <animateTransform
          attributeName="transform"
          type="translate"
          dur={cycle}
          repeatCount="indefinite"
          calcMode={shift.discrete === false ? 'spline' : 'discrete'}
          values={shift.values}
          keyTimes={shift.keyTimes}
        />
      )}
      <line
        x1={8 + w + 4}
        x2="316"
        y1={y}
        y2={y}
        stroke={color}
        strokeWidth={emphasis ? 1.25 : 1}
        strokeDasharray={emphasis ? '4 3' : '1.5 3'}
        strokeLinecap="round"
        strokeOpacity={emphasis ? 0.8 : 0.7}
      />
      <Tag x={8} y={y} label={label} color={color} />
    </g>
  );
};

/** A standing limit-order line. Driven by the cycle config and optional
    show/hide/reappear timings (all switches are instant). */
export const PendingLine: React.FC<{
  y: number;
  color: string;
  label: string;
  showFrom?: number;
  hideAt?: number;
  reappearAt?: number;
  anim: AnimCycle;
}> = ({ y, color, label, showFrom, hideAt, reappearAt, anim }) => (
  <OrderLevel
    y={y}
    color={color}
    label={label}
    cycle={anim.cycle}
    initialOpacity={showFrom !== undefined ? 0 : 1}
    opacity={{
      ...lineOpacity(showFrom, hideAt, reappearAt, anim),
      discrete: true,
    }}
  />
);

/** Smooth-fade variant of PendingLine — used when an order needs to fade IN
    instantly but fade OUT gradually (e.g. Combo's minigrid lines that
    participate in the closing transition). */
export const SmoothPendingLine: React.FC<{
  y: number;
  color: string;
  label: string;
  showFrom: number;
  hideAt: number;
  hideEnd: number;
  cycle: string;
}> = ({ y, color, label, showFrom, hideAt, hideEnd, cycle }) => (
  <OrderLevel
    y={y}
    color={color}
    label={label}
    cycle={cycle}
    initialOpacity={0}
    opacity={{
      values: '0; 0; 1; 1; 0; 0',
      keyTimes: `0; ${Math.max(0, showFrom - 0.005)}; ${showFrom}; ${hideAt}; ${hideEnd}; 1`,
    }}
  />
);

/** The price line: drawn progressively via stroke-dashoffset, with a soft
    glow under it and a head dot that rides the tip of the stroke.
    `offsets` are stroke-dashoffset values (len → 0); the head's keyPoints are
    derived from them so the two never drift apart. */
export const PriceLine: React.FC<{
  d: string;
  len: number;
  offsets: string;
  keyTimes: string;
  cycle: string;
  opacity: Timeline;
  color?: string;
}> = ({ d, len, offsets, keyTimes, cycle, opacity, color = PRIMARY }) => {
  const keyPoints = offsets
    .split(';')
    .map((o) => Math.min(1, Math.max(0, 1 - Number(o) / len)).toFixed(4))
    .join('; ');
  const dash = (
    <animate
      attributeName="stroke-dashoffset"
      dur={cycle}
      repeatCount="indefinite"
      values={offsets}
      keyTimes={keyTimes}
    />
  );
  return (
    <g opacity="0">
      <animate
        attributeName="opacity"
        dur={cycle}
        repeatCount="indefinite"
        values={opacity.values}
        keyTimes={opacity.keyTimes}
      />
      <path
        d={d}
        stroke={color}
        strokeWidth="7"
        strokeOpacity="0.14"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={len}
        strokeDashoffset={len}
      >
        {dash}
      </path>
      <path
        d={d}
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={len}
        strokeDashoffset={len}
      >
        {dash}
      </path>
      <g>
        <animateMotion
          dur={cycle}
          repeatCount="indefinite"
          path={d}
          calcMode="linear"
          keyPoints={keyPoints}
          keyTimes={keyTimes}
        />
        <circle r="5.5" fill={color} fillOpacity="0.22" />
        <circle r="2.6" fill={color} />
      </g>
    </g>
  );
};

/** An order-fill marker: solid dot with a soft halo, optional $ glyph. */
export const FillDot: React.FC<{
  x: number;
  y: number;
  color: string;
  t: number;
  showDollar?: boolean;
  anim: AnimCycle;
  size?: number;
}> = ({ x, y, color, t, showDollar, anim, size = 1 }) => {
  const halo = dotPopValues(
    t,
    (showDollar ? 13 : 9) * size,
    (showDollar ? 10 : 7) * size,
    anim
  );
  const solid = dotPopValues(
    t,
    (showDollar ? 8 : 5) * size,
    (showDollar ? 6.5 : 4) * size,
    anim
  );
  return (
    <g>
      <circle cx={x} cy={y} r="0" fill={color} fillOpacity="0.22">
        <animate
          attributeName="r"
          dur={anim.cycle}
          repeatCount="indefinite"
          values={halo.values}
          keyTimes={halo.keyTimes}
        />
      </circle>
      <circle cx={x} cy={y} r="0" fill={color}>
        <animate
          attributeName="r"
          dur={anim.cycle}
          repeatCount="indefinite"
          values={solid.values}
          keyTimes={solid.keyTimes}
        />
      </circle>
      {showDollar && (
        <text
          x={x}
          y={y + 0.3}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="8"
          fontWeight="800"
          fill="white"
          fontFamily={FONT}
          opacity="0"
        >
          $
          <animate
            attributeName="opacity"
            dur={anim.cycle}
            repeatCount="indefinite"
            calcMode="discrete"
            values="0; 1; 0"
            keyTimes={`0; ${t + 0.03}; ${anim.fadeOut}`}
          />
        </text>
      )}
    </g>
  );
};
