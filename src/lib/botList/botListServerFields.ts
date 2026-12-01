/**
 * Which bot-list columns the server can sort / filter, by column id.
 * Every other column is client-derived (live P&L, value, display composites
 * such as coin pair or exchange) and shows a greyed sort icon in server mode.
 *
 * Grid Net P&L and Unrealized P&L are the exception: main-app saves both per
 * bot about once a minute (`liveStats.valueChange`, and
 * `liveStats.unrealizedPnl` = Net P&L − realized profit, the same formula as
 * the row's cell; main-app-sh spec 327), so they sort on the server and are
 * `liveSort`: the page the server returns is ordered by the live value on
 * screen.
 *
 * DCA / Combo / Hedge Unrealized P&L has no stored per-bot value in the cloud,
 * so it sorts on `liveUnrealizedPnl`: a key main-app computes per request from
 * the bots' open deals at the latest price (main-app-sh spec 330). It is
 * `liveSort` too: the page is re-ordered by the value on screen.
 *
 * Fields are Mongo paths on the bot documents (`dcabots`, `combobots`,
 * `bots` for grid, `hedge*`).
 */
import type { ColumnServerFields } from '../../components/ui/data-table/serverSide';
import { formatCount } from '../largeAccount/largeAccount';

/** The computed live unrealized P&L sort key (main-app-sh spec 330). */
const LIVE_UNREALIZED_PNL: ColumnServerFields = {
  sort: 'liveUnrealizedPnl',
  liveSort: true,
};

export const DCA_BOT_SERVER_FIELDS: Record<string, ColumnServerFields> = {
  name: { sort: 'settings.name', filter: 'settings.name' },
  strategy: { sort: 'settings.strategy', filter: 'settings.strategy' },
  totalProfitUsd: { sort: 'profit.totalUsd' },
  created: { sort: 'created' },
  status: { sort: 'status', filter: 'status' },
  deals: { sort: 'deals.active' },
  unPnl: LIVE_UNREALIZED_PNL,
};

/** Combo bots share the DCA document shape. */
export const COMBO_BOT_SERVER_FIELDS = DCA_BOT_SERVER_FIELDS;

export const GRID_BOT_SERVER_FIELDS: Record<string, ColumnServerFields> = {
  name: { sort: 'settings.name', filter: 'settings.name' },
  budget: { sort: 'settings.budget' },
  totalProfit: { sort: 'profit.totalUsd' },
  valueChange: { sort: 'liveStats.valueChange', liveSort: true },
  unrealizedPnl: { sort: 'liveStats.unrealizedPnl', liveSort: true },
  created: { sort: 'created' },
  status: { sort: 'status', filter: 'status' },
};

export const HEDGE_BOT_SERVER_FIELDS: Record<string, ColumnServerFields> = {
  name: { sort: 'settings.name', filter: 'settings.name' },
  created: { sort: 'created' },
  status: { sort: 'status', filter: 'status' },
  unPnl: LIVE_UNREALIZED_PNL,
};

export function BOT_LIST_PARTIAL_TOOLTIP(shown: number, total: number): string {
  return `This account has ${formatCount(total)} bots; lists load ${formatCount(shown)} at a time. The table pages, sorts and searches on our servers so every bot is reachable. Totals above are based on the first ${formatCount(shown)}.`;
}
