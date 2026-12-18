import React from 'react';
import {
  ChartBackdrop,
  DESTRUCTIVE,
  FillDot,
  PRIMARY,
  PriceLine,
  SUCCESS,
  Tag,
  type AnimCycle,
  type Props,
} from './shared';

/* SIGNAL — the bot follows one TradingView alert stream, long and short.
   Each alert (the broadcast glyph top-left pulses, a marker drops onto the
   chart) makes the bot act at the current price:
     alert 1 at the low  → open LONG  (green fill)
     alert 2 at the high → close the long with profit and open SHORT (red $)
     alert 3 at the low  → close the SHORT with profit (green $)
   The move each position captured is shaded once it is closed.

   Cycle (10s, fractions of cycle):
     0.00–0.05  : start, price head waits at the left
     0.05–0.18  : price dips to the first low  → ALERT 1, LONG
     0.23–0.43  : price rallies to the high    → ALERT 2, SHORT (long closed)
     0.48–0.66  : price drops to the next low  → ALERT 3, CLOSE (short closed)
     0.71–0.80  : price drifts on
     0.93–0.96  : fade out, reset                                              */

const SIGNAL_CYCLE = '10s';
const SIGNAL_FADE_OUT = 0.93;
const SIGNAL_RESET = 0.96;
const SIGNAL_ANIM: AnimCycle = {
  cycle: SIGNAL_CYCLE,
  fadeOut: SIGNAL_FADE_OUT,
  reset: SIGNAL_RESET,
};

const LONG = { x: 80, y: 130, t: 0.18 };
const SHORT = { x: 160, y: 40, t: 0.43 };
const CLOSE = { x: 240, y: 140, t: 0.66 };
const ALERTS = [LONG, SHORT, CLOSE];

const GLYPH = { x: 22, y: 26 };

/** Visible from `from` to the cycle's fade-out (instant on, smooth off). */
const showFrom = (from: number, until = SIGNAL_FADE_OUT) => ({
  values: '0; 0; 1; 1; 0; 0',
  keyTimes: `0; ${from}; ${from + 0.02}; ${until}; ${Math.min(until + 0.03, 1)}; 1`,
});

const Fade: React.FC<{
  from: number;
  until?: number;
  children: React.ReactNode;
}> = ({ from, until, children }) => {
  const op = showFrom(from, until);
  return (
    <g opacity="0">
      <animate
        attributeName="opacity"
        dur={SIGNAL_CYCLE}
        repeatCount="indefinite"
        values={op.values}
        keyTimes={op.keyTimes}
      />
      {children}
    </g>
  );
};

/** Alert pulse timeline: flashes to 1 at each alert, rests at `rest`. */
const pulse = (rest: number) => {
  const v: string[] = [`${rest}`];
  const k: string[] = ['0'];
  for (const a of ALERTS) {
    v.push(`${rest}`, '1', `${rest}`);
    k.push(`${a.t - 0.005}`, `${a.t}`, `${a.t + 0.08}`);
  }
  v.push(`${rest}`);
  k.push('1');
  return { values: v.join('; '), keyTimes: k.join('; ') };
};

export const SignalBotAnim: React.FC<Props> = ({
  className,
  title = 'Signal bot',
}) => (
  <svg
    viewBox="0 0 320 180"
    className={className}
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label={title}
  >
    <ChartBackdrop />

    {/* Captured moves — shaded once each position is closed */}
    <Fade from={SHORT.t}>
      <rect
        x={LONG.x}
        y={SHORT.y}
        width={SHORT.x - LONG.x}
        height={LONG.y - SHORT.y}
        fill={SUCCESS}
        fillOpacity="0.1"
      />
    </Fade>
    <Fade from={CLOSE.t}>
      <rect
        x={SHORT.x}
        y={SHORT.y}
        width={CLOSE.x - SHORT.x}
        height={CLOSE.y - SHORT.y}
        fill={DESTRUCTIVE}
        fillOpacity="0.1"
      />
    </Fade>

    {/* Open position entry levels — live only while the position is open */}
    <Fade from={LONG.t} until={SHORT.t}>
      <line
        x1={LONG.x}
        x2="316"
        y1={LONG.y}
        y2={LONG.y}
        stroke={SUCCESS}
        strokeDasharray="1.5 3"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </Fade>
    <Fade from={SHORT.t} until={CLOSE.t}>
      <line
        x1={SHORT.x}
        x2="316"
        y1={SHORT.y}
        y2={SHORT.y}
        stroke={DESTRUCTIVE}
        strokeDasharray="1.5 3"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </Fade>

    {/* Alert markers — a vertical tick drops where each alert lands */}
    {ALERTS.map((a, i) => (
      <line
        key={`mark-${i}`}
        x1={a.x}
        x2={a.x}
        y1="0"
        y2="180"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeDasharray="2 3"
        opacity="0"
      >
        <animate
          attributeName="opacity"
          dur={SIGNAL_CYCLE}
          repeatCount="indefinite"
          values="0; 0; 1; 0; 0"
          keyTimes={`0; ${a.t - 0.005}; ${a.t}; ${a.t + 0.12}; 1`}
        />
      </line>
    ))}

    {/* Price */}
    <PriceLine
      d={`M 44 95
          C 60 95, 62 128, ${LONG.x} ${LONG.y}
          C 104 133, 128 ${SHORT.y}, ${SHORT.x} ${SHORT.y}
          C 192 40, 212 ${CLOSE.y}, ${CLOSE.x} ${CLOSE.y}
          C 264 140, 284 112, 310 106`}
      len={389}
      offsets="389; 389; 337; 337; 212; 212; 79; 79; 0; 0"
      keyTimes="0; 0.05; 0.18; 0.23; 0.43; 0.48; 0.66; 0.71; 0.80; 1"
      cycle={SIGNAL_CYCLE}
      opacity={{
        values: '0; 1; 1; 0; 0',
        keyTimes: `0; 0.02; ${SIGNAL_FADE_OUT}; ${SIGNAL_RESET}; 1`,
      }}
    />

    {/* Fills: buy to open the long, sell (with profit) to flip short,
        buy (with profit) to close the short */}
    <FillDot x={LONG.x} y={LONG.y} color={SUCCESS} t={LONG.t} anim={SIGNAL_ANIM} />
    <FillDot
      x={SHORT.x}
      y={SHORT.y}
      color={DESTRUCTIVE}
      t={SHORT.t}
      showDollar
      anim={SIGNAL_ANIM}
    />
    <FillDot
      x={CLOSE.x}
      y={CLOSE.y}
      color={SUCCESS}
      t={CLOSE.t}
      showDollar
      anim={SIGNAL_ANIM}
    />

    {/* Action badges */}
    <Fade from={LONG.t}>
      <Tag x={LONG.x - 16} y={LONG.y + 17} label="LONG" color={SUCCESS} solid />
    </Fade>
    <Fade from={SHORT.t}>
      <Tag x={SHORT.x - 18} y={SHORT.y - 17} label="SHORT" color={DESTRUCTIVE} solid />
    </Fade>
    <Fade from={CLOSE.t}>
      <Tag x={CLOSE.x - 18} y={CLOSE.y + 18} label="CLOSE" color={SUCCESS} solid />
    </Fade>

    {/* Alert source — broadcast glyph, pulses on every alert */}
    <g strokeLinecap="round" stroke={PRIMARY} strokeWidth="1.75">
      <circle cx={GLYPH.x} cy={GLYPH.y} r="2.2" fill={PRIMARY} stroke="none" />
      <path
        d={`M ${GLYPH.x - 5} ${GLYPH.y - 5} A 7 7 0 0 1 ${GLYPH.x + 5} ${GLYPH.y - 5}`}
        opacity="0.35"
      >
        <animate
          attributeName="opacity"
          dur={SIGNAL_CYCLE}
          repeatCount="indefinite"
          {...pulse(0.35)}
        />
      </path>
      <path
        d={`M ${GLYPH.x - 9} ${GLYPH.y - 9} A 12.7 12.7 0 0 1 ${GLYPH.x + 9} ${GLYPH.y - 9}`}
        opacity="0.2"
      >
        <animate
          attributeName="opacity"
          dur={SIGNAL_CYCLE}
          repeatCount="indefinite"
          {...pulse(0.2)}
        />
      </path>
    </g>
  </svg>
);
