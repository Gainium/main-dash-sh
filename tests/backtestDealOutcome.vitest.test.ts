/**
 * Runner note: Vitest. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/backtestDealOutcome.vitest.test.ts`.
 *
 * Spec 194: a backtest deal's win / loss label uses the engine's own rule,
 * `profit.total > 0`, so the deal list, its Wins / Losses tabs and the CSV
 * "Outcome" column count the same wins as the result summary. Breakeven
 * (P&L 0) is a loss.
 */
import { describe, expect, it } from 'vitest';

import { buildBacktestViewModel } from '@/components/widgets/bots/backtest/redesign/viewModel';
import {
  DEFAULT_DEAL_SORT,
  EMPTY_DEAL_FILTERS,
  dealsToCsv,
  visibleDealIndices,
} from '@/components/widgets/bots/backtest/redesign/dealListControls';
import type { DCABacktestingResult, DCABotSettings } from '@/types';

const deal = (
  id: number,
  status: 'open' | 'closed',
  total: number,
  perc: number,
  totalUsd: number,
) => ({
  id: String(id),
  number: id,
  status,
  symbol: { pair: 'XRP-USD', baseAsset: { name: 'XRP' }, quoteAsset: { name: 'USD' } },
  startPrice: 0.8066,
  avgPrice: 0.8066,
  closePrice: status === 'closed' ? 0.8072 : undefined,
  openTime: 0,
  closedTime: status === 'closed' ? 3600e3 : undefined,
  profit: { total, totalUsd, perc },
  unrealized:
    status === 'open' ? { total: 1, totalUsd: 1, perc: 0.1 } : undefined,
});

// Rounded fields as the engine stores them: `perc` / `total` rounded up,
// `totalUsd` to the cent.
const deals = [
  deal(1, 'closed', 0, 0, 0), // breakeven after fees — engine: loss
  deal(2, 'closed', -0.0001, 0, 0), // tiny loss rounded up to 0% — loss
  deal(3, 'closed', 10.9, 1.5, 10.9), // win
  deal(4, 'closed', -32.27, -2.58, -32.27), // loss
  deal(5, 'open', 0, 0, 0), // open stays open
];

const result = {
  deals,
  financial: {},
  numerical: { all: 5, profit: 1, loss: 3, open: 1, closed: 4 },
  ratios: {},
  duration: {},
} as unknown as DCABacktestingResult;

const settings = {
  pair: ['XRP-USD'],
  strategy: 'LONG',
} as unknown as DCABotSettings;

describe('backtest deal outcome (spec 194)', () => {
  const vm = buildBacktestViewModel(result, settings);

  it('§1 breakeven and rounded-to-zero deals are losses, as in the engine', () => {
    expect(vm.dealList.map((d) => d.out)).toEqual([
      'loss',
      'loss',
      'win',
      'loss',
      'open',
    ]);
  });

  it('§1 the Wins / Losses tabs count what the summary counts', () => {
    const tab = (o: 'win' | 'loss') =>
      visibleDealIndices(vm.dealList, o, EMPTY_DEAL_FILTERS, DEFAULT_DEAL_SORT)
        .length;
    expect(tab('win')).toBe(vm.wins);
    expect(tab('loss')).toBe(vm.losses);
  });

  it('§1 the CSV Outcome column has no rule of its own', () => {
    const rows = dealsToCsv(vm.dealList).trim().split('\n').slice(1);
    const outcomes = rows.map((r) => r.split(',')[3]?.replace(/"/g, ''));
    expect(outcomes).toEqual(['loss', 'loss', 'win', 'loss', 'open']);
  });

  it('§3 P&L figures are unchanged', () => {
    expect(vm.dealList.map((d) => d.pnlPerc)).toEqual([0, 0, 1.5, -2.58, 0.1]);
  });
});
