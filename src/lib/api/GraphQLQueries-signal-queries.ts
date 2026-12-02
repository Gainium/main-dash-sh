/**
 * Signal Bot GraphQL operations (main-app spec 347 §API contract).
 *
 * A Signal Bot is a hedge DCA container with `kind: 'signal'`, so the list and
 * get operations return the same `fullHedgeComboBot` shape as the hedge DCA
 * ones. Deals, orders, status and delete reuse the hedge DCA operations with
 * the container id; only list/get/create/change/log/access are new.
 *
 * The selections are deliberately lean (no stats/balances): the signal pages
 * only show settings, status, pairs and profit.
 */
import type {
  ChangeSignalBotInput,
  SignalBotInput,
} from '../../types/signalBot';

const signalLegSelection = `
  _id
  uuid
  status
  exchange
  exchangeUUID
  settings {
    name
    pair
    strategy
    type
    baseOrderSize
    orderSizeType
    startOrderType
    leverage
    marginType
    useTp
    tpPerc
    useSl
    slPerc
    maxNumberOfOpenDeals
    futures
    coinm
    profitCurrency
  }`;

/** Container fields every backend that has the signal operations knows. */
const signalBotBaseSelection = `
  _id
  uuid
  status
  statusReason
  created
  paperContext
  symbol {
    key
    value {
      symbol
      baseAsset
      quoteAsset
    }
  }
  profit {
    total
    totalUsd
  }
  dealsInBot {
    active
    all
  }
  bots {${signalLegSelection}}`;

/** The signal-specific container fields (spec 347: `kind`, `signalSettings`). */
const signalSettingsSelection = `
  kind
  signalSettings {
    allowShort
    openOnReconcile
    reverseOnOpposite
    maxSignalAgeSec
    sizeFromSignal
  }`;

export const signalBotSelection = `${signalBotBaseSelection}
${signalSettingsSelection}`;

const signalLogEntrySelection = `
  _id
  symbol
  mode
  action
  signalId
  plan
  outcome
  reason
  receivedAt
  finishedAt`;

export const signalQueries = {
  /** Whether the current user may use Signal Bots (cloud beta role). */
  signalBotsAccess: () => ({
    query: `query signalBotsAccess { signalBotsAccess }`,
    variables: {},
  }),

  signalBotList: (
    input: { all?: boolean; status?: string[] } = {},
    withSignalFields = true
  ) => ({
    query: `query signalBotList($input: getDcaBotListInput) {
      signalBotList(input: $input) {
        status
        reason
        total
        data {${withSignalFields ? signalBotSelection : signalBotBaseSelection}}
      }
    }`,
    variables: { input },
  }),

  getSignalBot: (input: { id: string }, withSignalFields = true) => ({
    query: `query getSignalBot($input: getBotInput!) {
      getSignalBot(input: $input) {
        status
        reason
        data {${withSignalFields ? signalBotSelection : signalBotBaseSelection}}
      }
    }`,
    variables: { input },
  }),

  createSignalBot: (input: SignalBotInput) => ({
    query: `mutation createSignalBot($input: signalBotInput!) {
      createSignalBot(input: $input) {
        status
        reason
        data {
          botId
        }
      }
    }`,
    variables: { input },
  }),

  changeSignalBot: (input: ChangeSignalBotInput) => ({
    query: `mutation changeSignalBot($input: changeSignalBotInput!) {
      changeSignalBot(input: $input) {
        status
        reason
        data {
          botId
        }
      }
    }`,
    variables: { input },
  }),

  signalBotLog: (input: { botId: string; page?: number; pageSize?: number }) => ({
    query: `query signalBotLog($input: signalBotLogInput!) {
      signalBotLog(input: $input) {
        status
        reason
        total
        data {${signalLogEntrySelection}}
      }
    }`,
    variables: { input },
  }),
};

export default signalQueries;
