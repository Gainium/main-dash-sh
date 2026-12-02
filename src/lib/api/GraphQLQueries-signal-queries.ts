/**
 * Signal Bot GraphQL operations (main-app spec 347 §API contract).
 *
 * A Signal Bot is a hedge DCA container with `kind: 'signal'`, so the list and
 * get operations return the same `fullHedgeComboBot` shape as the hedge DCA
 * ones. Deals, orders, status and delete reuse the hedge DCA operations with
 * the container id; only list/get/create/change/log/access are new.
 *
 * The list reads the full hedge container selection (the standard bot list
 * and drawer render it); `getSignalBot` stays lean (the edit form only reads
 * settings). create/change return the saved container (`fullHedgeComboBot`);
 * only its `_id` and `uuid` are read.
 */
import { hedgeComboBotFragment } from './GraphQLQueries-fragments';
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

/**
 * Pair filters (pairs come from the signals) and the webhook secret. Merged
 * into `signalSettings` by GraphQL field merging; kept apart from the base
 * selection so an older backend still serves the bot (fallback query).
 * `signalSecret` is filled by `getSignalBot` only, for the owner.
 */
const signalFilterSelection = `
  signalSettings {
    pairsFromSignal
    quoteFilter
    allowPairs
    blockPairs
  }`;

const executionFields = `{
    mode
    repriceSec
    maxChasePerc
    timeoutSec
    slices
    pace
    sliceIntervalSec
    sliceMode
    floorPerc
    onFloor
  }`;

/**
 * The execution blocks (spec 242) the form edits: the legs' entry / take
 * profit / stop loss, with the legacy fields an older bot is read from, and
 * the container's signal close. Kept apart like the filters (fallback query).
 */
const signalExecutionSelection = `
  bots {
    _id
    vars {
      list
      paths {
        path
        variable
      }
    }
    settings {
      entryExecution ${executionFields}
      tpExecution ${executionFields}
      slExecution ${executionFields}
      closeOrderType
      notUseLimitReposition
      useLimitTimeout
      limitTimeout
    }
  }
  signalSettings {
    closeExecution ${executionFields}
  }`;

export const signalBotFullSelection = `${signalBotSelection}
${signalReviewSelection}
${signalFilterSelection}
${signalExecutionSelection}
  signalSecret`;

const signalSettingsSelection = `
  uuid
  kind
  signalSettings {
    allowShort
    openOnReconcile
    reverseOnOpposite
    maxSignalAgeSec
    sizeFromSignal
  }`;

/**
 * The list row: the same container fields the hedge DCA list reads (so the
 * standard list, cards and drawer work unchanged) plus the Signal fields.
 */
export const signalBotListSelection = (withReview = true) =>
  `${hedgeComboBotFragment}
${signalSettingsSelection}
${withReview ? `${signalReviewSelection}
${signalFilterSelection}` : ''}`;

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
        data {${signalBotListSelection(withReview)}}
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
          signalSecret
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
    const { outcome, symbol, problemsOnly, from, to, search, ...base } = input;
    const variables = withReview
      ? {
          input: {
            ...base,
            ...(outcome?.length ? { outcome } : {}),
            ...(symbol ? { symbol } : {}),
            ...(problemsOnly ? { problemsOnly: true } : {}),
            ...(typeof from === 'number' ? { from } : {}),
            ...(typeof to === 'number' ? { to } : {}),
            ...(search ? { search } : {}),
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

  /**
   * A new webhook secret for the bot; the old one stops working at once.
   * `data` is the new secret.
   */
  regenerateSignalSecret: (input: { botId: string }) => ({
    query: `mutation regenerateSignalSecret($input: regenerateSignalSecretInput!) {
      regenerateSignalSecret(input: $input) {
        status
        reason
        data
      }
    }`,
    variables: { input },
  }),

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
