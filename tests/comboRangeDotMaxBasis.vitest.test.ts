/**
 * Runner note: Vitest, run from the parent:
 * `npx vitest run core/tests/comboRangeDotMaxBasis.vitest.test.ts`
 *
 * Spec: `specs/185.combo-range-dot-max-usage-basis.md`.
 *
 * main-app builds a combo deal's Worst / Best (`stats.drawdownPercent` /
 * `runUpPercent`) on its max usage unless the TP basis is `filled`. The card's
 * dot must use that same denominator, or it lands outside its own bar.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  calculateComboRangeBasis,
  calculateDealCost,
  calculateDealNetPnl,
} from '@/lib/utils/tradingMetrics';
import { comboDealToOpenTrade } from '@/lib/utils/comboDealToOpenTrade';
import { ComboTpBase, StrategyEnum } from '@/types';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), 'core/src', path), 'utf8');

const longSpot = {
  strategy: StrategyEnum.long,
  avgPrice: 1,
  usage: { current: { base: 0, quote: 1982.9136 } },
};
const max = { base: 0, quote: 5946.5641 };
const unrealized = -1160.343;
const worst = -19.98;

describe('combo range dot uses the max-usage basis (spec 185)', () => {
  it('§2 on current cost the dot falls far below its own Worst', () => {
    const cur = calculateDealCost(longSpot);
    const roi =
      (calculateDealNetPnl({ active: true, unrealizedProfit: unrealized }) /
        cur) *
      100;
    expect(roi).toBeCloseTo(-58.52, 1);
    expect(roi).toBeLessThan(worst);
  });

  it('§1.1 full / unset basis divides by max usage, inside the bar', () => {
    for (const tp of [ComboTpBase.full, undefined]) {
      const basis = calculateComboRangeBasis(longSpot, max, tp);
      expect(basis).toBeCloseTo(5946.5641, 3);
      const roi = (unrealized / Number(basis)) * 100;
      expect(roi).toBeCloseTo(-19.51, 1);
      expect(roi).toBeGreaterThanOrEqual(worst);
    }
  });

  it('§1.2 filled basis keeps the current-cost denominator', () => {
    expect(
      calculateComboRangeBasis(longSpot, max, ComboTpBase.filled)
    ).toBeUndefined();
  });

  it('§1.3 short spot / COIN-M take max usage on the base side', () => {
    const shortSpot = {
      strategy: StrategyEnum.short,
      avgPrice: 2,
      usage: { current: { base: 10, quote: 0 } },
    };
    expect(
      calculateComboRangeBasis(shortSpot, { base: 30, quote: 0 }, undefined)
    ).toBeCloseTo(60, 6);
  });

  it('§1.1 the combo row transform carries the basis', () => {
    const deal = {
      _id: 'd1',
      botId: 'b1',
      strategy: StrategyEnum.long,
      status: 'open',
      avgPrice: 1,
      symbol: { symbol: 'XUSDT', baseAsset: 'X', quoteAsset: 'USDT' },
      usage: { current: longSpot.usage.current, max },
      settings: { comboTpBase: ComboTpBase.full },
      profit: { total: 0, totalUsd: 0 },
    } as unknown as Parameters<typeof comboDealToOpenTrade>[0];
    const row = comboDealToOpenTrade(deal);
    expect(row.rangeBasis).toBeCloseTo(5946.5641, 3);
  });

  it('§1.4 the card divides the dot by rangeBasis, the headline stays on cost', () => {
    const src = read('components/trades/TradeCard.tsx');
    const rangeBlock = src.slice(
      src.indexOf('const rangeRoi'),
      src.indexOf('const hasBankedProfit')
    );
    expect(rangeBlock).toMatch(/trade\.rangeBasis/);
    const unrealBlock = src.slice(
      src.indexOf('const unrealizedRoi'),
      src.indexOf('const positionEntries')
    );
    expect(unrealBlock).not.toMatch(/rangeBasis/);
  });
});
