import React from 'react';
import {
  ChartBackdrop,
  DESTRUCTIVE,
  FillDot,
  OrderLevel,
  PRIMARY,
  PriceLine,
  SUCCESS,
  type AnimCycle,
  type Props,
} from './shared';

/* DCA — 3 standing orders + AVG line + TP line all visible from start.
   Price descends, PAUSES 0.5s at each fill so AVG & TP step down and a
   green dot pops (each bigger than the last). Recovery hits TP → red dot + $.

   Cycle (10s, fractions of cycle):
     0.00       : initial state (TP red top, AVG at entry, 3 standing DCA orders, entry dot)
     0.05–0.18  : price descends from entry to DCA 1
     0.18–0.23  : PAUSE — DCA 1 fills: line off, green dot pops (r5), AVG↓, TP↓
     0.23–0.33  : price descends to DCA 2
     0.33–0.38  : PAUSE — DCA 2 fills, dot (r7), AVG↓, TP↓
     0.38–0.48  : price descends to DCA 3
     0.48–0.53  : PAUSE — DCA 3 fills, dot (r9), AVG↓, TP↓
     0.53–0.60  : price dips to bottom
     0.60–0.70  : price recovers up to (now lowered) TP
     0.70–0.75  : PAUSE — TP hits: line off, red dot + $ flash
     0.75–0.93  : hold settled state
     0.93–1.00  : fade out, reset                                              */

const DCA_CYCLE = '10s';
const DCA_FADE_OUT = 0.93;
const DCA_RESET = 0.96;
const DCA_ANIM: AnimCycle = {
  cycle: DCA_CYCLE,
  fadeOut: DCA_FADE_OUT,
  reset: DCA_RESET,
};

// Entry sits right of the level tags so the first fill never hides a label.
const ENTRY_X = 46;
const ENTRY_Y = 35;
const TP_X = 310;

const DCA_X = [78, 132, 184] as const;
const DCA_Y = [70, 100, 135] as const;
// Fill markers grow with each DCA order (bigger order, bigger dot).
const DCA_SIZE = [0.8, 1, 1.2] as const;
const DCA_T = [0.18, 0.33, 0.48] as const;

const TP_Y_STEPS = [20, 38, 56, 74] as const;
const AVG_Y_STEPS = [ENTRY_Y, 52, 70, 88] as const;
const STEP_KEYTIMES = `0; ${DCA_T[0]}; ${DCA_T[1]}; ${DCA_T[2]}; 0.96`;

const TP_FILL_T = 0.7;

const consumeAt = (hideT: number) => ({
  values: '1; 0; 1',
  keyTimes: `0; ${hideT}; ${DCA_RESET}`,
  discrete: true,
});

/** Discrete vertical steps for a level that follows the average down. */
const stepShift = (steps: readonly number[]) => ({
  values: [...steps, steps[0]].map((y) => `0 ${y - steps[0]}`).join('; '),
  keyTimes: STEP_KEYTIMES,
});

export const DcaBotAnim: React.FC<Props> = ({
  className,
  title = 'DCA bot',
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

    {/* TP — steps down with each DCA fill, disappears when hit */}
    <OrderLevel
      y={TP_Y_STEPS[0]}
      color={DESTRUCTIVE}
      label="TP"
      cycle={DCA_CYCLE}
      emphasis
      shift={stepShift(TP_Y_STEPS)}
      opacity={consumeAt(TP_FILL_T)}
    />

    {/* AVG — steps down with each fill, persists past TP */}
    <OrderLevel
      y={AVG_Y_STEPS[0]}
      color={PRIMARY}
      label="AVG"
      cycle={DCA_CYCLE}
      shift={stepShift(AVG_Y_STEPS)}
    />

    {/* 3 standing DCA orders — disappear when filled */}
    {DCA_Y.map((y, i) => (
      <OrderLevel
        key={`order-${i}`}
        y={y}
        color={SUCCESS}
        label={`DCA ${i + 1}`}
        cycle={DCA_CYCLE}
        opacity={consumeAt(DCA_T[i])}
      />
    ))}

    {/* Price line: descends from entry, PAUSES at each fill, dips, recovers to TP.
        Offsets measured via path.getPointAtLength so price stops AT each level. */}
    <PriceLine
      d={`M ${ENTRY_X} ${ENTRY_Y}
          Q 62 50 ${DCA_X[0]} ${DCA_Y[0]}
          Q ${(DCA_X[0] + DCA_X[1]) / 2} 88 ${DCA_X[1]} ${DCA_Y[1]}
          Q ${(DCA_X[1] + DCA_X[2]) / 2} 122 ${DCA_X[2]} ${DCA_Y[2]}
          Q 200 148 215 152
          Q 260 130 ${TP_X} ${TP_Y_STEPS[3]}`}
      len={331}
      offsets="331; 331; 284; 284; 222; 222; 159; 159; 124; 0; 0; 0; 0"
      keyTimes="0; 0.05; 0.18; 0.23; 0.33; 0.38; 0.48; 0.53; 0.60; 0.70; 0.75; 0.93; 1"
      cycle={DCA_CYCLE}
      opacity={{
        values: '0; 1; 1; 0; 0',
        keyTimes: `0; 0.02; ${DCA_FADE_OUT}; ${DCA_RESET}; 1`,
      }}
    />

    {/* Entry fill — the base order, filled at the start */}
    <FillDot
      x={ENTRY_X}
      y={ENTRY_Y}
      color={SUCCESS}
      t={0.01}
      size={0.7}
      anim={DCA_ANIM}
    />

    {/* Green fill dots — pop at each DCA fill, each bigger than the last */}
    {DCA_Y.map((y, i) => (
      <FillDot
        key={`fill-${i}`}
        x={DCA_X[i]}
        y={y}
        color={SUCCESS}
        t={DCA_T[i]}
        size={DCA_SIZE[i]}
        anim={DCA_ANIM}
      />
    ))}

    {/* TP fill + $ — pops when price reaches the (lowered) TP */}
    <FillDot
      x={TP_X - 4}
      y={TP_Y_STEPS[3]}
      color={DESTRUCTIVE}
      t={TP_FILL_T}
      showDollar
      size={1.15}
      anim={DCA_ANIM}
    />
  </svg>
);
