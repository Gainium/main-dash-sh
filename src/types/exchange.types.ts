export type ExchangeInUser = {
  provider: ExchangeEnum;
  name: string;
  key: string;
  secret: string;
  uuid: string;
  passphrase?: string;
  status?: boolean;
  balance?: number;
  hedge?: boolean;
  linkedTo?: string;
  lastUpdated?: number;
  keysType?: CoinbaseKeysType;
  okxSource?: OKXSource;
  bybitHost?: string;
  affiliate?: boolean;
  waitingForConfirmation?: boolean;
  zeroFee?: boolean;
  subaccount?: boolean;
  /**
   * True while this connection is still on an API key the operator has asked
   * the user to replace. Server-computed; false unless the backend flagged it.
   */
  rotationRequired?: boolean;
  /** Hyperliquid only: the API (agent) wallet and its expiry. Cloud only. */
  hlAgent?: HyperliquidAgentInfo | null;
  /**
   * Agent-wallet venues other than Hyperliquid (Aster): the API (agent)
   * wallet and its expiry, same shape as `hlAgent`. Cloud only.
   */
  agent?: HyperliquidAgentInfo | null;
  /**
   * Builder-fee venues only: whether the wallet still approves the builder
   * fee this connection's orders carry. Fees in the venue's unit (Hyperliquid:
   * tenths of a basis point, 70 = 0.07%). Cloud only.
   */
  builderFee?: BuilderFeeInfo | null;
};

export type BuilderFeeInfo = {
  approved?: number | null;
  required?: number | null;
  /** `low`: the venue refuses this connection's orders until re-approved. */
  state?: "ok" | "low" | "unknown" | null;
  checkedAt?: number | null;
  lowSince?: number | null;
};

export type HyperliquidAgentInfo = {
  address?: string | null;
  /**
   * Hash of the account that approves this connection's API wallets: the
   * wallet itself, or its master when it is a sub-account. Connections that
   * share it share one Gainium API wallet. See `hlWalletHash`.
   */
  ownerHash?: string | null;
  /**
   * `gone`: Hyperliquid confirms the API wallet no longer acts for this
   * account. `missing`: not listed, not confirmed either way.
   */
  state?:
    "active" | "expired" | "missing" | "gone" | "master" | "unknown" | null;
  /** ms epoch; null when the agent has no expiry or is not listed. */
  expiresAt?: number | null;
  checkedAt?: number | null;
};

export enum OKXSource {
  my = "my",
  app = "app",
  com = "com",
}

export enum CoinbaseKeysType {
  legacy = "legacy",
  cloud = "cloud",
}
export type ExchangesTotal = {
  uuid: string;
  totalUsd: number;
};
export enum ExchangeEnum {
  binance = "binance",
  kucoin = "kucoin",
  ftx = "ftx",
  bybit = "bybit",
  binanceUS = "binanceUS",
  ftxUS = "ftxUS",
  paperBinance = "paperBinance",
  paperKucoin = "paperKucoin",
  paperFtx = "paperFtx",
  paperBybit = "paperBybit",
  binanceCoinm = "binanceCoinm",
  binanceUsdm = "binanceUsdm",
  paperBinanceCoinm = "paperBinanceCoinm",
  paperBinanceUsdm = "paperBinanceUsdm",
  binanceAll = "binanceAll",
  binanceSpot = "binanceSpot",
  paperBinanceAll = "paperBinanceAll",
  paperBinanceSpot = "paperBinanceSpot",
  bybitCoinm = "bybitInverse",
  bybitUsdm = "bybitLinear",
  paperBybitCoinm = "paperBybitInverse",
  paperBybitUsdm = "paperBybitLinear",
  bybitAll = "bybitAll",
  bybitSpot = "bybitSpot",
  paperBybitAll = "paperBybitAll",
  paperBybitSpot = "paperBybitSpot",
  okx = "okx",
  okxLinear = "okxLinear",
  okxInverse = "okxInverse",
  paperOkx = "paperOkx",
  paperOkxLinear = "paperOkxLinear",
  paperOkxInverse = "paperOkxInverse",
  okxAll = "okxAll",
  okxSpot = "okxSpot",
  paperOkxAll = "paperOkxAll",
  paperOkxSpot = "paperOkxSpot",
  coinbase = "coinbase",
  paperCoinbase = "paperCoinbase",
  kucoinInverse = "kucoinInverse",
  kucoinLinear = "kucoinLinear",
  paperKucoinInverse = "paperKucoinInverse",
  paperKucoinLinear = "paperKucoinLinear",
  kucoinAll = "kucoinAll",
  kucoinSpot = "kucoinSpot",
  paperKucoinAll = "paperKucoinAll",
  paperKucoinSpot = "paperKucoinSpot",
  bitget = "bitget",
  paperBitget = "paperBitget",
  bitgetUsdm = "bitgetUsdm",
  bitgetCoinm = "bitgetCoinm",
  paperBitgetUsdm = "paperBitgetUsdm",
  paperBitgetCoinm = "paperBitgetCoinm",
  bitgetAll = "bitgetAll",
  bitgetSpot = "bitgetSpot",
  paperBitgetAll = "paperBitgetAll",
  paperBitgetSpot = "paperBitgetSpot",
  mexc = "mexc",
  paperMexc = "paperMexc",
  hyperliquid = "hyperliquid",
  hyperliquidLinear = "hyperliquidLinear",
  paperHyperliquid = "paperHyperliquid",
  paperHyperliquidLinear = "paperHyperliquidLinear",
  hyperliquidAll = "hyperliquidAll",
  paperHyperliquidAll = "paperHyperliquidAll",
  // Kraken — mirrors the legacy dashboard's variant set. `kraken` is the
  // legacy "umbrella" id retained for backward compat; `krakenAll` is the
  // spot+futures selection; `krakenSpot` and `krakenUsdm` pin a single
  // market type. Coinm futures are intentionally omitted (legacy keeps
  // them commented out).
  kraken = "kraken",
  krakenAll = "krakenAll",
  krakenSpot = "krakenSpot",
  krakenUsdm = "krakenUsdm",
  paperKraken = "paperKraken",
  paperKrakenAll = "paperKrakenAll",
  paperKrakenSpot = "paperKrakenSpot",
  paperKrakenUsdm = "paperKrakenUsdm",
  // ManualBacktesting exchange for trading simulator
  ManualBacktesting = "manualbacktesting",
  krakenCoinm = "krakenCoinm",
  paperKrakenCoinm = "paperKrakenCoinm",
  // Aster: spot (`aster`), USDⓈ-M perpetuals (`asterUsdm`) and the
  // dashboard-only combined pick (`asterAll`), as Hyperliquid's trio.
  aster = "aster",
  asterUsdm = "asterUsdm",
  asterAll = "asterAll",
  paperAster = "paperAster",
  paperAsterUsdm = "paperAsterUsdm",
  paperAsterAll = "paperAsterAll",
}

export enum TradeTypeEnum {
  all = "all",
  margin = "margin",
  spot = "spot",
  futures = "futures",
}
