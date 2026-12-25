import type { OrderExecution } from '@/types/orderExecution';
import type {
  AddFundsTypeEnum,
  Bot,
  BotTypesEnum,
  CloseDCATypeEnum,
  DCADealStatusEnum,
  DCADealsSettings,
  DataGridFilterInput,
  OrderSizeTypeEnum,
} from '../../types';

import {
  botFragment,
  comboDealFragment,
  dcaBotSettingsFragment,
  dcaDealFragment,
  orderCosts,
  orders,
} from './GraphQLQueries-fragments';

/**
 * Keys that main-app declares as `Int` on `dcaDealSettingsInputSet` /
 * `comboDealSettingsInputSet` (main-app `core/src/graphql/schema.ts`).
 *
 * Everything else on those input sets is `String`/`Float`/`Boolean`/an enum,
 * so these two are the only members whose form-shaped string representation
 * is rejected on the wire.
 */
const INT_DEAL_SETTING_KEYS = ['ordersCount', 'activeOrdersCount'] as const;
const INT_DEAL_SETTING_KEY_SET: ReadonlySet<string> = new Set(
  INT_DEAL_SETTING_KEYS
);

/**
 * The settings object the deal-edit mutations actually put on the wire.
 *
 * Deliberately NOT `Partial<DCADealsSettings>`. That type is form-shaped — it
 * picks from `DCABotSettings`, which keeps numeric fields as `string` so they
 * can back a text input — while main-app declares `ordersCount` and
 * `activeOrdersCount` as `Int`. GraphQL does not coerce a string into an
 * `Int`, so a string fails variable validation with
 *   Variable "$input" got invalid value … Int cannot represent non-integer value: "5"
 * and the ENTIRE mutation is rejected with BAD_USER_INPUT before the resolver
 * runs — the deal is never touched and the user only sees a generic failure.
 * Typing these as `string` is what pushed callers into sending `` `${n}` ``.
 */
export type DealSettingsInput = Omit<
  Partial<DCADealsSettings>,
  (typeof INT_DEAL_SETTING_KEYS)[number]
> & {
  ordersCount?: number;
  activeOrdersCount?: number;
};

/**
 * Last line of defence at the choke point every deal-edit path funnels
 * through: coerce the `Int` members to a real number no matter which caller
 * built the object. `DealSettingsInput` makes the contract honest for new
 * callers, but the deal-edit diff assembles its result with `@ts-expect-error`
 * over a form-shaped accumulator, so the compiler alone cannot guarantee this.
 *
 * Mirrors legacy main-dash, which does the same `parseFloat` on these two keys
 * (plus `avgPrice`, already a `Float` and already numeric here) right before
 * calling the same mutations. A value that does not parse to a finite number
 * is dropped rather than sent as `NaN` → `null`, which would blank the
 * setting instead of leaving it alone.
 */
const toDealSettingsInput = (settings: DealSettingsInput): DealSettingsInput =>
  Object.fromEntries(
    Object.entries(settings).flatMap(([key, value]) => {
      if (
        !INT_DEAL_SETTING_KEY_SET.has(key) ||
        value === undefined ||
        value === null
      ) {
        return [[key, value]];
      }
      const parsed = parseFloat(`${value}`);
      // Returning no entry DROPS the key. Sending it unparsed is not an option:
      // `NaN` serialises to `null`, and these fields are nullable `Int`, so it
      // would blank the setting instead of leaving the deal's value alone.
      return Number.isFinite(parsed) ? [[key, parsed]] : [];
    })
  ) as DealSettingsInput;

// A deal's fees + slippage. Newer backends only (see `getDealCosts`). The
// deal's own profit comes along: the breakdown is scaled to USD by it, and the
// trade object a view holds does not always carry `profit.total` as is.
const dealCostsSelection = `
  _id
  lastPrice
  profit {
    total
    totalUsd
  }
  slippage {
    quote
    bps
    orders
    reconstructed
  }
  costBreakdown {
    grossQuote
    feesQuote
    feesEstimated
    slippageQuote
    netQuote
    unbookedFeesQuote
    unbookedFeesPartial
    unbookedFeeAssets
    unbookedFeesInUsdProfit
    unbookedFeesUsd
  }
`;

export const dealQueries = {
  /**
   * One deal's cost breakdown, by id. Kept out of the shared deal fragments on
   * purpose: a backend without these fields rejects the whole document, and
   * here that only hides the breakdown instead of every deal list.
   */
  getDealCosts: (
    kind: 'dca' | 'combo',
    input: { botId: string; dealId: string }
  ) => {
    const field =
      kind === 'combo' ? 'getComboBotDealsById' : 'getDCABotDealsById';
    const query = `query ${field}($input: getComboBotDealsByIdInput!) {
  ${field}(input: $input) {
  status
  reason
  data {
  deals {
  ${dealCostsSelection}
  }
  }
  }
  }`;
    const variables = { input: { botId: input.botId, id: [input.dealId] } };
    return { query, variables };
  },

  getDCADeals: (input?: { terminal?: boolean }) => {
    const query = `query getDCADeals($input: getDCADealsInput) {
        getDCADeals(input: $input) {
            status
            reason
            data {
                result {
                    _id
                    orderBlocked {
                        reason
                        subType
                        orderType
                        side
                        price
                        since
                        lastAttempt
                        attempts
                    }
                    botName
                    dcaBot{
                        exchange
                        settings {
                            name
                        }
                    }
                    levels{
                        complete
                        all
                    }
                    status
                    currentBalances {
                        base
                        quote
                    }
                    initialBalances {
                        base
                        quote
                    }
                    symbol {
                      symbol
                      baseAsset
                      quoteAsset
                    }
                    strategy
                    botId
                    settings {
                      futures
                      coinm
                      changed
                      changedKeys
                    }
                      usage {
                        current {
                          base
                          quote
                        }
                        currentUsd
                        max {
                          base
                          quote
                        }
                        maxUsd
                      }
                      avgPrice
                      profit {
                        total
                        totalUsd
                        pureBase
                        pureQuote
                      }
                      funding {
                        total
                        totalUsd
                        lastTime
                      }
                        exchangeUUID
                        initialPrice
                        createTime
                        stats {
                  drawdownPercent
                  runUpPercent
                  timeInProfit
                  timeInLoss
                  trackTime
                  timeCountStart
                  currentCount
                  unrealizedProfit
                }
                }
            }
        }
    }`;
    const variables = { input };
    return { query, variables };
  },

  getComboDeals: () => {
    const query = `query getComboDeals{
        getComboDeals {
            status
            reason
            data {
                result {
                    _id
                    orderBlocked {
                        reason
                        subType
                        orderType
                        side
                        price
                        since
                        lastAttempt
                        attempts
                    }
                    botId
                    botName
                    dcaBot{
                        exchange
                        settings {
                            name
                        }
                    }
                    levels{
                        complete
                        all
                    }
                    status
                    currentBalances {
                        base
                        quote
                    }
                    initialBalances {
                        base
                        quote
                    }
                    symbol {
                      symbol
                      baseAsset
                      quoteAsset
                    }
                    strategy
                    usage {
                      current {
                        base
                        quote
                      }
                      max {
                        base
                        quote
                      }
                    }
                    avgPrice
                    profit {
                      total
                      totalUsd
                      pureBase
                      pureQuote
                    }
                    funding {
                      total
                      totalUsd
                      lastTime
                    }
                    feePaid {
                      base
                      quote
                    }
                    settings {
                      leverage
                      marginType
                      futures
                      coinm
                      profitCurrency
                    }
                    exchangeUUID
                    initialPrice
                    createTime
                    stats {
                  drawdownPercent
                  runUpPercent
                  timeInProfit
                  timeInLoss
                  trackTime
                  timeCountStart
                  currentCount
                  unrealizedProfit
                }
                }
            }
        }
    }`;
    return { query };
  },

  getHedgeComboDeals: () => {
    const query = `query getHedgeComboDeals{
        getHedgeComboDeals {
            status
            reason
            data {
                result {
                    _id
                    botId
                    botName
                    dcaBot{
                        exchange
                        settings {
                            name
                        }
                    }
                    levels{
                        complete
                        all
                    }
                    status
                    currentBalances {
                        base
                        quote
                    }
                    initialBalances {
                        base
                        quote
                    }
                    symbol {
                      symbol
                      baseAsset
                      quoteAsset
                    }
                    strategy
                    usage {
                      current {
                        base
                        quote
                      }
                      max {
                        base
                        quote
                      }
                    }
                    avgPrice
                    profit {
                      total
                      totalUsd
                      pureBase
                      pureQuote
                    }
                    funding {
                      total
                      totalUsd
                      lastTime
                    }
                    feePaid {
                      base
                      quote
                    }
                    settings {
                      leverage
                      marginType
                      futures
                      coinm
                      profitCurrency
                    }
                    exchangeUUID
                    initialPrice
                    createTime
                }
            }
        }
    }`;
    return { query };
  },

  getHedgeDcaDeals: () => {
    const query = `query getHedgeDcaDeals{
        getHedgeDcaDeals {
            status
            reason
            data {
                result {
                    _id
                    botId
                    botName
                    dcaBot{
                        exchange
                        settings {
                            name
                        }
                    }
                    levels{
                        complete
                        all
                    }
                    status
                    currentBalances {
                        base
                        quote
                    }
                    initialBalances {
                        base
                        quote
                    }
                    symbol {
                      symbol
                      baseAsset
                      quoteAsset
                    }
                    strategy
                    usage {
                      current {
                        base
                        quote
                      }
                      max {
                        base
                        quote
                      }
                    }
                    avgPrice
                    profit {
                      total
                      totalUsd
                      pureBase
                      pureQuote
                    }
                    funding {
                      total
                      totalUsd
                      lastTime
                    }
                    feePaid {
                      base
                      quote
                    }
                    settings {
                      leverage
                      marginType
                      futures
                      coinm
                      profitCurrency
                    }
                    exchangeUUID
                    initialPrice
                    createTime
                }
            }
        }
    }`;
    return { query };
  },

  // ===== AUTO-ADDED MISSING FUNCTIONS =====
  // Added by API Enhancer - DO NOT EDIT MANUALLY

  dealDashboardStats: (input: { type: BotTypesEnum; terminal?: boolean }) => {
    const query = `query dealDashboardStats($input: dealDashboardStatsInput!) {
  dealDashboardStats(input: $input) {
  status
  reason
  data {
  result {
  normal
  inProfit
  eighty
  max
  unrealizedProfit
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  dcaDealList: (
    input?: {
      all?: boolean;
      status?: DCADealStatusEnum;
      dataGridInput?: DataGridFilterInput;
      botId?: string;
      exchange?: string;
      terminal?: boolean;
    },
    fields?: string
  ) => {
    const query = `query dcaDealList($input: getDcaDealListInput) {
  dcaDealList(input: $input) {
  status
  reason
  total
  data {
  page
  totalPages
  totalResults
  result {
  ${fields ?? dcaDealFragment}
  botName
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  /** Closed deals of every kind and stopped grid bots, one server page. */
  closedTradeList: (
    input: { dataGridInput: DataGridFilterInput },
    /** Signal Bot deals (spec 347); off for a backend without the field. */
    withSignal = true
  ) => {
    const query = `query closedTradeList($input: closedTradeListInput) {
  closedTradeList(input: $input) {
  status
  reason
  total
  data {
  order {
  kind
  id
  }
  dca {
  ${dcaDealFragment}
  botName
  }
  terminal {
  ${dcaDealFragment}
  botName
  }
  combo {
  ${comboDealFragment}
  botName
  }
  grid {
  ${botFragment}
  }${
    withSignal
      ? `
  signal {
  ${dcaDealFragment}
  botName
  }`
      : ''
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  comboDealList: (
    input?: {
      all?: boolean;
      status?: DCADealStatusEnum;
      dataGridInput?: DataGridFilterInput;
      botId?: string;
      exchange?: string;
    },
    fields?: string
  ) => {
    const query = `query comboDealList($input: getDcaDealListInput) {
  comboDealList(input: $input) {
  status
  reason
  total
  data {
  page
  totalPages
  totalResults
  result {
  ${fields ?? comboDealFragment}
  botName
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  hedgeComboDealList: (
    input?: {
      all?: boolean;
      status?: DCADealStatusEnum;
      dataGridInput?: DataGridFilterInput;
      botId?: string;
      exchange?: string;
    },
    fields?: string
  ) => {
    const query = `query hedgeComboDealList($input: getDcaDealListInput) {
  hedgeComboDealList(input: $input) {
  status
  reason
  total
  data {
  page
  totalPages
  totalResults
  result {
  ${
    fields ??
    ` _id
  botId
  userId
  status
  initialBalances{
  base
  quote
  }
  currentBalances{
  base
  quote
  }
  initialPrice
  lastPrice
  profit{
  totalUsd
  total
  }
  funding{
  totalUsd
  total
  lastTime
  }
  avgPrice
  commission
  createTime
  updateTime
  closeTime
  levels{
  all
  complete
  }
  usage{
  current{
  quote
  base
  }
  max {
  quote
  base
  }
  }
  settings{
  ordersCount
  tpPerc
  profitCurrency
  avgPrice
  baseOrderSize
  orderSize
  useTp
  useSl
  slPerc
  useDca
  changed
  changedKeys
  useSmartOrders
  activeOrdersCount
  orderSizePercQty
  }
  orders{
  _id
  clientOrderId
  cummulativeQuoteQty
  executedQty
  fills{
  tradeId
  price
  qty
  commission
  commissionAsset
  }
  icebergQty
  isIsolated
  isWorking
  orderId
  orderListId
  origQty
  price
  side
  status
  stopPrice
  symbol
  baseAsset
  quoteAsset
  time
  timeInForce
  transactTime
  type
  updateTime
  created
  updated
  exchange
  exchangeUUID
  botId
  userId
  typeOrder
  dealId
  }
  stats {
  drawdownPercent
  runUpPercent
  timeInProfit
  timeInLoss
  trackTime
  timeCountStart
  currentCount
  }
  assets{
  used{
  base
  quote
  }
  required{
  base
  quote
  }
  }
  dcaBot{
  settings{
  ${dcaBotSettingsFragment}
  }
  symbol{
  symbol
  baseAsset
  quoteAsset
  }
  _id
  status
  public
  }
  gridBreakpoints{
  price
  displacedPrice
  }`
  }
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  hedgeDcaDealList: (
    input?: {
      all?: boolean;
      status?: DCADealStatusEnum;
      dataGridInput?: DataGridFilterInput;
      botId?: string;
      exchange?: string;
      /** Signal Bot deals instead of hedge DCA deals (spec 347). */
      signal?: boolean;
    },
    fields?: string
  ) => {
    const query = `query hedgeDcaDealList($input: getDcaDealListInput) {
  hedgeDcaDealList(input: $input) {
  status
  reason
  total
  data {
  page
  totalPages
  totalResults
  result {
  ${
    fields ??
    ` _id
  botId
  userId
  status
  initialBalances{
  base
  quote
  }
  currentBalances{
  base
  quote
  }
  initialPrice
  lastPrice
  profit{
  totalUsd
  total
  }
  funding{
  totalUsd
  total
  lastTime
  }
  avgPrice
  commission
  createTime
  updateTime
  closeTime
  levels{
  all
  complete
  }
  usage{
  current{
  quote
  base
  }
  max {
  quote
  base
  }
  }
  settings{
  ordersCount
  tpPerc
  profitCurrency
  avgPrice
  baseOrderSize
  orderSize
  useTp
  useSl
  slPerc
  useDca
  changed
  changedKeys
  useSmartOrders
  activeOrdersCount
  orderSizePercQty
  }
  orders{
  _id
  clientOrderId
  cummulativeQuoteQty
  executedQty
  fills{
  tradeId
  price
  qty
  commission
  commissionAsset
  }
  icebergQty
  isIsolated
  isWorking
  orderId
  orderListId
  origQty
  price
  side
  status
  stopPrice
  symbol
  baseAsset
  quoteAsset
  time
  timeInForce
  transactTime
  type
  updateTime
  created
  updated
  exchange
  exchangeUUID
  botId
  userId
  typeOrder
  dealId
  }
  stats {
  drawdownPercent
  runUpPercent
  timeInProfit
  timeInLoss
  trackTime
  timeCountStart
  currentCount
  }
  assets{
  used{
  base
  quote
  }
  required{
  base
  quote
  }
  }
  dcaBot{
  settings{
  ${dcaBotSettingsFragment}
  }
  symbol{
  symbol
  baseAsset
  quoteAsset
  }
  _id
  status
  public
  }
  gridBreakpoints{
  price
  displacedPrice
  }`
  }
  }
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  getDealOrders: (
    input: {
      id: string;
      shareId?: string;
      dealId: string;
      all?: boolean;
    },
    /** Also select the per-order fee + slippage fields (newer backends only). */
    withCosts = false
  ) => {
    const query = `query getDealOrders($input: getDealOrdersInput!) {
  getDealOrders(input: $input) {
  status
  reason
  data {
  ${orders}
  ${withCosts ? orderCosts : ''}
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  getComboDealOrders: (
    input: {
      id: string;
      shareId?: string;
      dealId: string;
      all?: boolean;
    },
    /** Also select the per-order fee + slippage fields (newer backends only). */
    withCosts = false
  ) => {
    const query = `query getComboDealOrders($input: getDealOrdersInput!) {
  getComboDealOrders(input: $input) {
  status
  reason
  data {
  ${orders}
  ${withCosts ? orderCosts : ''}
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  getHedgeComboDealOrders: (input: {
    id: string;
    shareId?: string;
    dealId: string;
    all?: boolean;
  }) => {
    const query = `query getHedgeComboDealOrders($input: getDealOrdersInput!) {
  getHedgeComboDealOrders(input: $input) {
  status
  reason
  data {
  ${orders}
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  getHedgeDCADealOrders: (input: {
    id: string;
    shareId?: string;
    dealId: string;
    all?: boolean;
  }) => {
    const query = `query getHedgeDCADealOrders($input: getDealOrdersInput!) {
  getHedgeDCADealOrders(input: $input) {
  status
  reason
  data {
  ${orders}
  }
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  resetDealSettings: (input: { botId: string; dealId: string }) => {
    const query = `query resetDealSettings($input: resetDealSettingsInput!) {
  resetDealSettings(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  resetComboDealSettings: (input: { botId: string; dealId: string }) => {
    const query = `query resetComboDealSettings($input: resetDealSettingsInput!) {
  resetComboDealSettings(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  moveDealToTerminal: (input: {
    botId: string;
    dealId: string;
    combo: boolean;
  }) => {
    const query = `mutation moveDealToTerminal($input: moveDealToTerminalInput!) {
  moveDealToTerminal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  splitDCADeal: (input: {
    botId: string;
    dealId: string;
    pieces: { share: number; avgPrice: number }[];
    copyExits: boolean;
  }) => {
    const query = `mutation splitDCADeal($input: splitDCADealInput!) {
  splitDCADeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  restoreDeal: (input: { botId: string; dealId: string }) => {
    const query = `mutation restoreDeal($input: restoreDealInput!) {
  restoreDeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  addDealFunds: (
    input: {
      dealId: string;
      botId: string;
      qty: string;
      useLimitPrice: boolean;
      limitPrice?: string;
      asset: OrderSizeTypeEnum;
      type?: AddFundsTypeEnum;
      execution?: OrderExecution;
      triggerPrice?: string;
    } & Partial<Bot['settings']>
  ) => {
    const query = `mutation addDealFunds($input: addDealFundsInput!) {
  addDealFunds(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  reduceDealFunds: (
    input: {
      dealId: string;
      botId: string;
      qty: string;
      useLimitPrice: boolean;
      limitPrice?: string;
      asset: OrderSizeTypeEnum;
      type?: AddFundsTypeEnum;
      triggerPrice?: string;
    } & Partial<Bot['settings']>
  ) => {
    const query = `mutation reduceDealFunds($input: addDealFundsInput!) {
  reduceDealFunds(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  restartDeal: (input: { dealId: string; botId: string; combo?: boolean }) => {
    const query = `mutation restartDeal($input: restartDealInput!) {
  restartDeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  executeNextDca: (input: {
    dealId: string;
    botId: string;
    /**
     * The level the confirmation dialog quoted. The engine refuses if the deal
     * has since filled that level on its own, so a stale confirmation can never
     * execute a different level than the one the user saw priced.
     */
    expectedLevel?: number;
    /** Execute this skipped level instead of the next one. */
    missedLevel?: number;
  }) => {
    const query = `mutation executeNextDca($input: executeNextDcaInput!) {
  executeNextDca(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  cancelTerminalDealOrder: (input: {
    dealId: string;
    botId: string;
    orderId: string;
  }) => {
    const query = `mutation cancelTerminalDealOrder($input: cancelTerminalDealOrderInput!) {
  cancelTerminalDealOrder(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  cancelPendingAddFundsDealOrder: (input: {
    dealId: string;
    botId: string;
    orderId: string;
  }) => {
    const query = `mutation cancelPendingAddFundsDealOrder($input: cancelTerminalDealOrderInput!) {
  cancelPendingAddFundsDealOrder(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  openDCADeal: (input: { botId: string; symbol?: string }) => {
    const query = `mutation openDCADeal($input: openDCADeal!) {
  openDCADeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  openComboDeal: (input: { botId: string; symbol?: string }) => {
    const query = `mutation openComboDeal($input: openDCADeal!) {
  openComboDeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  openMultiPairDCADeal: (input: { botId: string; symbol: string }) => {
    const query = `mutation openMultiPairDCADeal($input: openMultiPairDCADeal!) {
  openMultiPairDCADeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  closeDCADeal: (input: {
    botId: string;
    dealId: string;
    type: CloseDCATypeEnum;
  }) => {
    const query = `mutation closeDCADeal($input: closeDCADeal!) {
  closeDCADeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  closeComboDeal: (input: {
    botId: string;
    dealId: string;
    type: CloseDCATypeEnum;
  }) => {
    const query = `mutation closeComboDeal($input: closeDCADeal!) {
  closeComboDeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  closeMultiPairDCADeal: (input: {
    botId: string;
    dealId: string;
    type: CloseDCATypeEnum;
  }) => {
    const query = `mutation closeMultiPairDCADeal($input: closeDCADeal!) {
  closeMultiPairDCADeal(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  changeDCADealSettings: (input: {
    botId: string;
    dealId: string;
    settings: DealSettingsInput;
  }) => {
    const query = `mutation changeDCADealSettings($input: dcaDealSettingsInput!) {
  changeDCADealSettings(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = {
      input: { ...input, settings: toDealSettingsInput(input.settings) },
    };
    return { query, variables };
  },

  changeComboDealSettings: (input: {
    botId: string;
    dealId: string;
    settings: DealSettingsInput;
  }) => {
    const query = `mutation changeComboDealSettings($input: comboDealSettingsInput!) {
  changeComboDealSettings(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = {
      input: { ...input, settings: toDealSettingsInput(input.settings) },
    };
    return { query, variables };
  },

  mergeDeals: (input: {
    botId: string;
    dealIds: string[];
    /** Merged deal takes the bot's TP / SL. Omitted: the engine's default. */
    useTp?: boolean | undefined;
    useSl?: boolean | undefined;
    /** Restart the bot's DCA ladder from the merged average. */
    useDca?: boolean | undefined;
    dcaOrders?: number | undefined;
  }) => {
    const query = `mutation mergeDeals($input: mergeDealsInput!) {
  mergeDeals(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  /**
   * Fold open deals into a single-position bot's open deal, which keeps its
   * id. Same answer shape as `mergeDeals`. The input is written inline from
   * scalar variables so the document does not depend on the input type name.
   */
  adoptDeals: (input: {
    botId: string;
    targetDealId: string;
    dealIds: string[];
  }) => {
    const query = `mutation adoptDeals($botId: String!, $targetDealId: String!, $dealIds: [String!]!) {
  adoptDeals(input: { botId: $botId, targetDealId: $targetDealId, dealIds: $dealIds }) {
  status
  reason
  data
  }
  }`;
    const variables = {
      botId: input.botId,
      targetDealId: input.targetDealId,
      dealIds: input.dealIds,
    };
    return { query, variables };
  },

  setDealNote: (input: { note?: string; type: BotTypesEnum; id: string }) => {
    const query = `mutation setDealNote($input: setDealNoteInput!) {
  setDealNote(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = {
      input,
    };
    return { query, variables };
  },

  setBacktestTextFields: (input: {
    name?: string;
    note?: string;
    type: BotTypesEnum;
    id: string;
  }) => {
    const query = `mutation setBacktestTextFields($input: setBacktestTextFieldsInput!) {
  setBacktestTextFields(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input };
    return { query, variables };
  },

  // Toggle whether a backtest is kept permanently (not auto-deleted). One
  // mutation per bot family — mirrors legacy main-dash/fetch/query.ts. The
  // `setBacktestPermanentStatusInput` shape (`{ id, savePermanent }`) is
  // shared across all of them.
  setBacktestPermanentStatus: (input: { id: string; savePermanent: boolean }) => {
    const query = `mutation setBacktestPermanentStatus($input: setBacktestPermanentStatusInput!) {
  setBacktestPermanentStatus(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input: { ...input, savePermanent: !!input.savePermanent } };
    return { query, variables };
  },
  setComboBacktestPermanentStatus: (input: {
    id: string;
    savePermanent: boolean;
  }) => {
    const query = `mutation setComboBacktestPermanentStatus($input: setBacktestPermanentStatusInput!) {
  setComboBacktestPermanentStatus(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input: { ...input, savePermanent: !!input.savePermanent } };
    return { query, variables };
  },
  setGridBacktestPermanentStatus: (input: {
    id: string;
    savePermanent: boolean;
  }) => {
    const query = `mutation setGridBacktestPermanentStatus($input: setBacktestPermanentStatusInput!) {
  setGridBacktestPermanentStatus(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input: { ...input, savePermanent: !!input.savePermanent } };
    return { query, variables };
  },
  setHedgeDCABacktestPermanentStatus: (input: {
    id: string;
    savePermanent: boolean;
  }) => {
    const query = `mutation setHedgeDCABacktestPermanentStatus($input: setBacktestPermanentStatusInput!) {
  setHedgeDCABacktestPermanentStatus(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input: { ...input, savePermanent: !!input.savePermanent } };
    return { query, variables };
  },
  setHedgeComboBacktestPermanentStatus: (input: {
    id: string;
    savePermanent: boolean;
  }) => {
    const query = `mutation setHedgeComboBacktestPermanentStatus($input: setBacktestPermanentStatusInput!) {
  setHedgeComboBacktestPermanentStatus(input: $input) {
  status
  reason
  data
  }
  }`;
    const variables = { input: { ...input, savePermanent: !!input.savePermanent } };
    return { query, variables };
  },
};
