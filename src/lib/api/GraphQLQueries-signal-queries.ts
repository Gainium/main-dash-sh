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
  SignalLogFilter,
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
  }
  profit {
    total
    totalUsd
  }
  dealsInBot {
    active
    all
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

/**
 * "Reviewing signals" container fields (spec 347). Kept separate so a backend
 * without them still serves the base selection (`useGraphQL` fallback).
 */
const signalReviewSelection = `
  lastSignal {
    at
    outcome
    reason
    symbol
  }
  unreadProblems
  legProblem {
    side
    status
    reason
    at
  }`;

export const signalBotFullSelection = `${signalBotSelection}
${signalReviewSelection}`;

const signalLogEntryBaseSelection = `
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

const signalLogEntrySelection = `${signalLogEntryBaseSelection}
  rawPayload
  signalAt
  lagMs
  dealIds
  test`;

export type SignalBotLogInput = {
  botId: string;
  page?: number;
  pageSize?: number;
} & SignalLogFilter;

export const signalQueries = {
  /** Whether the current user may use Signal Bots (cloud beta role). */
  signalBotsAccess: () => ({
    query: `query signalBotsAccess { signalBotsAccess }`,
    variables: {},
  }),

  signalBotList: (
    input: { all?: boolean; status?: string[] } = {},
    withReview = true
  ) => ({
    query: `query signalBotList($input: getDcaBotListInput) {
      signalBotList(input: $input) {
        status
        reason
        total
        data {${withReview ? signalBotFullSelection : signalBotSelection}}
      }
    }`,
    variables: { input },
  }),

  getSignalBot: (input: { id: string }, withReview = true) => ({
    query: `query getSignalBot($input: getBotInput!) {
      getSignalBot(input: $input) {
        status
        reason
        data {${withReview ? signalBotFullSelection : signalBotSelection}}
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

  /**
   * `withReview: false` is the pre-"Reviewing signals" shape: no filters and
   * none of the new entry fields.
   */
  signalBotLog: (input: SignalBotLogInput, withReview = true) => {
    const { outcome, symbol, problemsOnly, ...base } = input;
    const variables = withReview
      ? {
          input: {
            ...base,
            ...(outcome?.length ? { outcome } : {}),
            ...(symbol ? { symbol } : {}),
            ...(problemsOnly ? { problemsOnly: true } : {}),
          },
        }
      : { input: base };
    return {
      query: `query signalBotLog($input: signalBotLogInput!) {
      signalBotLog(input: $input) {
        status
        reason
        data {
          total
          result {${withReview ? signalLogEntrySelection : signalLogEntryBaseSelection}}
        }
      }
    }`,
      variables,
    };
  },

  /** Resets the bot's `unreadProblems` (the user opened the signal log). */
  markSignalLogSeen: (input: { botId: string }) => ({
    query: `mutation markSignalLogSeen($input: markSignalLogSeenInput!) {
      markSignalLogSeen(input: $input) {
        status
        reason
      }
    }`,
    variables: { input },
  }),
};

export default signalQueries;
