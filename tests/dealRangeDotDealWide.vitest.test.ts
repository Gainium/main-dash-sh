/**
 * Runner note: Vitest, run from the parent:
 * `npx vitest run core/tests/dealRangeDotDealWide.vitest.test.ts`
 *
 * Spec: `specs/184.deal-card-range-dot-deal-wide.md`.
 *
 * The deal card's P/L range bar draws its Worst / Best ends on the whole
 * deal's P/L (banked + open). Its dot must be on the same measure, while the
 * headline Unrealized stays open-position only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  calculateDealNetPnl,
  calculateDealOpenPnl,
} from '@/lib/utils/tradingMetrics';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), 'core/src', path), 'utf8');

describe('deal card range dot is deal-wide (spec 184)', () => {
  // §2 — open combo deal with profit banked by grid sells.
  const deal = {
    active: true,
    unrealizedProfit: -27.1005,
    realizedProfit: 124.702,
  };
  const invested = 1366.83;
  const worst = -7.8046;
  const best = 12.8214;

  it('§2 the open-position ROI falls outside the deal-wide range', () => {
    const openRoi = (Number(calculateDealOpenPnl(deal)) / invested) * 100;
    expect(openRoi).toBeCloseTo(-11.11, 2);
    expect(openRoi).toBeLessThan(worst);
  });

  it('§1.1 the deal-wide ROI sits inside the range', () => {
    const rangeRoi = (Number(calculateDealNetPnl(deal)) / invested) * 100;
    expect(rangeRoi).toBeCloseTo(-1.98, 2);
    expect(rangeRoi).toBeGreaterThanOrEqual(worst);
    expect(rangeRoi).toBeLessThanOrEqual(best);
  });

  const src = read('components/trades/TradeCard.tsx');
  const track = src.slice(src.indexOf('<PnlRangeTrack'));
  const trackProps = track.slice(0, track.indexOf('/>'));

  it('§1.1 the card feeds the dot a deal-wide value, not the headline ROI', () => {
    expect(trackProps).toMatch(/current=\{rangeRoi\}/);
    expect(trackProps).not.toMatch(/current=\{pnlBoxRoi\}/);
    const rangeBlock = src.slice(
      src.indexOf('const rangeRoi'),
      src.indexOf('const hasBankedProfit')
    );
    expect(rangeBlock).toMatch(/calculateDealNetPnl\(/);
    expect(rangeBlock).toMatch(/realizedRoi/);
  });

  it('§1.3 the headline Unrealized stays open-position only', () => {
    expect(src).toMatch(/calculateDealOpenPnl\(/);
  });

  it('§1.4 no avg-price label on the 0 tick while profit is banked', () => {
    expect(trackProps).toMatch(
      /avgPriceDisplay=\{\s*hasBankedProfit \? undefined : avgPriceDisplay\s*\}/
    );
  });
});
