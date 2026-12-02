/**
 * Signal Bot GraphQL operations (main-app spec 347 §API contract).
 *
 * A Signal Bot is a hedge DCA container with `kind: 'signal'`, so the list and
 * get operations return the same `fullHedgeComboBot` shape as the hedge DCA
 * ones. Deals, orders, status and delete reuse the hedge DCA operations with
 * the container id; only list/get/create/change/log/access are new.
 *
 * The selections are deliberately lean (no stats/balances): the signal pages
 * only show settings, status, pairs and profit. create/change return the
 * saved container (`fullHedgeComboBot`); only its `_id` and `uuid` are read.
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

export const signalBotSelection = `
  _id
  uuid
  kind
  status
  statusReason
  created
  paperContext
  signalSettings {
    allowShort
    openOnReconcile
    reverseOnOpposite
    maxSignalAgeSec
    sizeFromSignal
  }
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

  signalBotList: (input: { all?: boolean; status?: string[] } = {}) => ({
    query: `query signalBotList($input: getDcaBotListInput) {
      signalBotList(input: $input) {
        status
        reason
        total
        data {${signalBotSelection}}
      }
    }`,
    variables: { input },
  }),

  getSignalBot: (input: { id: string }) => ({
    query: `query getSignalBot($input: getBotInput!) {
      getSignalBot(input: $input) {
        status
        reason
        data {${signalBotSelection}}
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
          _id
          uuid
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
          _id
          uuid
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
        data {
          total
          result {${signalLogEntrySelection}}
        }
      }
    }`,
    variables: { input },
  }),
};

export default signalQueries;
