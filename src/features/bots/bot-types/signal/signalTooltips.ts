/**
 * Every tooltip on the Signal Bot screens, in one place so the wording can be
 * reviewed against the backend rules (main-app spec 347) in one read.
 */
export const SIGNAL_TOOLTIPS = {
  // ── Form: Main ──────────────────────────────────────────────────────────
  sectionBasic: 'Basic bot configuration and exchange settings',
  sectionStrategy:
    'How big each deal is, the margin and leverage on futures, and how the entry order is placed.',
  sectionSignal:
    'How the bot reacts to signals, and how it closes a deal when a signal asks it to.',
  name: 'Shown in the bot list. Leave it empty to name the bot after its only allowed pair or quote currency.',
  exchange:
    'The exchange account the bot trades on. It cannot be changed after the bot is created.',
  pairs:
    'Pairs come from your alerts: the first signal for a new pair adds it to the bot. TradingView tickers such as BINANCE:BTCUSDT.P are matched to the exchange pair. Leave all three filters empty to trade any pair the exchange lists. A signal for a pair the filters leave out is refused and logged. One deal per pair at a time.',
  quoteFilter:
    'Only trade pairs quoted in these currencies, for example USDT. Leave empty to accept any. One bot trades in one quote currency: its order size is in that currency, so pick the one your order size is meant in.',
  allowPairs:
    'Only trade these pairs. Leave empty to trade any pair that passes the other filters.',
  blockPairs:
    'Never trade these pairs, even when an alert sends them.',
  currentPairs:
    'Pairs this bot has traded so far. Each was added by the first signal for it.',
  maxDeals:
    'How many deals the bot can hold at the same time, long and short together, across all pairs. A signal that would open a deal above the limit opens nothing (a reversal still closes the old deal). Each open deal allowed costs 10 credits.',

  // ── Form: Entry ─────────────────────────────────────────────────────────
  orderSize:
    "Size of each new deal, in the unit picked next to it. A strategy alert's position sizes are only used as ratios to add to or reduce an open deal; how big a new deal is always comes from here.",
  orderSizeType:
    'Unit of the order size: quote or base currency, USD, or a percent of your free or total balance.',
  marginLeverage:
    'Margin type and leverage set on the pair before a deal opens.',
  leverage: 'Leverage set on the pair before a deal opens.',
  marginType:
    'Cross or isolated margin, with the leverage you set next to it, applied to the pair before a deal opens. Default keeps the margin type and leverage already set on the exchange.',
  profitCurrency:
    'Choose quote currency if you expect the pair to move sideways or down and you want to make profit in quote currency. Choose the base currency if you expect the pair to move sideways or up and you want to make profit in base currency.',

  // ── Form: Exit ──────────────────────────────────────────────────────────
  takeProfit:
    "Optional. The bot closes the deal at this profit, even if the strategy is still in the position. Without it, deals close only on a signal. The strategy's next alert brings the bot back in line.",
  stopLoss:
    'Optional. The bot closes the deal at this loss (below the entry for a long, above it for a short), even if the strategy is still in the position.',

  // ── Form: Signal behaviour ──────────────────────────────────────────────
  allowShort:
    'Let signals open short deals. Off: the bot never opens a short deal. On by default for futures, off for spot.',
  reverseOnOpposite:
    'Manual actions: an enter for the other side closes the open deal, waits until it is closed, then opens the new side. Off: such a signal is refused. Strategy alerts always follow the strategy.',
  openOnReconcile:
    "Strategy alerts: when an alert shows the strategy already in a position the bot does not hold (for example after the bot's own take profit or stop loss), open a deal to catch up. Off: do nothing and wait for the strategy's next entry.",
  sizeFromSignal:
    'Manual actions: a new deal uses the "size" in the message, in the order size unit, instead of the order size above. Without this, "size" on an enter only sets how much to add to an open deal.',
  closeExecution:
    'How the bot closes a deal when a signal asks for it: the strategy goes flat, the close half of a reversal, or an exit action. Market fills immediately. Limit waits at the price when the signal arrived. Chasing limit follows the price until it fills. Split order closes a large position in several smaller orders. A reversal opens the new side only once this close has filled; if it has not filled within 60 seconds, the new side is not opened and the next signal brings the bot back in line.',
  maxSignalAge:
    "Signals whose timestamp is older than this are refused, so a delayed alert can't trade at an old price. 0 = no limit.",

  // ── Form: buttons ───────────────────────────────────────────────────────
  save: 'Save the settings. Open deals keep running.',
  create: 'Create the bot. Start it to begin acting on signals.',
  // ── Alert message panel ─────────────────────────────────────────────────
  secret:
    'Every message must carry this secret, or Gainium refuses it. It is already in the messages below. Keep it private: anyone with the uuid and the secret can send signals to this bot.',
  regenerateSecret:
    'Create a new secret. The old one stops working at once, so update the message in every TradingView alert of this bot.',
  noSecret:
    'The secret is shown to the bot owner only. Replace <secret> with it.',
  tradingMode:
    'Signals trade on the account this bot belongs to: paper (simulated) or live.',
  webhookUrl:
    "Paste into the alert's Webhook URL field (Notifications tab) in TradingView. The uuid in the message tells Gainium which bot the alert is for.",
  copyWebhookUrl: 'Copy the webhook URL.',
  copyMessage: 'Copy the message.',
  strategyMessage:
    'In TradingView, create ONE alert on the strategy with the condition "Order fills" only, paste this message and turn on the webhook URL. Do not pick "alert() function calls": TradingView then sends the script\'s own message instead of this one, and Gainium refuses it. The bot follows the strategy\'s position on every pair of the bot: it opens, adds, reduces, reverses and closes as the strategy does.',
  manualMessages:
    'For indicator alerts and scripts: one alert per action, with that action\'s message and the webhook URL. TradingView fills in "{{ticker}}"; from a script, send the pair instead.',
  testPair: 'The pair the test signals are sent for.',
  sendTest:
    'Sends this message with sample values and "test": true to the webhook URL. Gainium runs every check and plans what it would do with the bot\'s current deals, but trades nothing. The result shows here and in the Signals tab as Test.',

  // ── Signals tab ──────────────────────────────────────────────────────────
  problemsOnly: 'Show only refused, failed and partly executed signals.',
  lag: "Time from the signal's own timestamp to when Gainium received it. Highlighted when it is over the bot's max signal age.",
  copyPayload: 'Copy the message as Gainium received it.',
  plan: 'The steps Gainium planned for this signal, in order.',
  openDeal: 'Open this deal.',

  // ── List ───────────────────────────────────────────────────
  lastSignal:
    'The newest signal this bot received and what happened to it.',
  unreadProblems:
    "Refused, failed or partly executed signals since you last opened this bot's Signals tab.",
} as const;

/** Manual action tooltips (as built: spec 347 §Webhook). */
export const SIGNAL_ACTION_TOOLTIPS = {
  enterLong:
    'Opens a long deal on the pair. If a long is open, adds to it: by "size" (in the order size unit) or by one more order of the order size. If a short is open, closes it first and then opens the long (when reversing is on).',
  exitLong:
    'Closes the long deal. With "size", reduces it by that percent instead. Does nothing if no long is open.',
  enterShort:
    'Opens a short deal on the pair. If a short is open, adds to it: by "size" (in the order size unit) or by one more order of the order size. If a long is open, closes it first and then opens the short (when reversing is on).',
  exitShort:
    'Closes the short deal. With "size", reduces it by that percent instead. Does nothing if no short is open.',
} as const;
