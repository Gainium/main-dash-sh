import { OrderSizeTypeEnum } from '@/types';

/** A finite number above zero, else undefined. */
const positive = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

interface DealSizeInput {
  avgPrice?: number | null | undefined;
  currentBalances?: { base?: number } | null | undefined;
  initialBalances?: { base?: number } | null | undefined;
}

/** What an open deal still holds at its average price, in the quote asset. */
export const dealPositionCost = (
  deal: DealSizeInput | null | undefined
): number | undefined =>
  positive(
    Math.abs(
      Number(deal?.currentBalances?.base ?? 0) -
        Number(deal?.initialBalances?.base ?? 0)
    ) * Number(deal?.avgPrice ?? 0)
  );

interface BaseOrderUsdInput {
  baseOrderSize?: string | number | null | undefined;
  orderSizeType?: string | null | undefined;
  /** Price the order is expected to fill at, in quote. */
  price?: number | undefined;
  /** USD per unit of the quote asset. */
  usdRate?: number | undefined;
  coinm?: boolean | null | undefined;
  /** USD value of one COIN-M contract: its "quote" size counts contracts. */
  contractSize?: number | undefined;
  /** More than one pair: a size in coins is worth something else on each. */
  multiplePairs?: boolean | undefined;
}

/**
 * Base order size in USD, or undefined when the form alone cannot tell: a
 * percentage of the balance, or no price yet.
 */
export const baseOrderUsd = ({
  baseOrderSize,
  orderSizeType,
  price,
  usdRate,
  coinm,
  contractSize,
  multiplePairs,
}: BaseOrderUsdInput): number | undefined => {
  const size = Number(baseOrderSize);
  switch (orderSizeType) {
    case OrderSizeTypeEnum.usd:
      return positive(size);
    case OrderSizeTypeEnum.quote:
      return positive(
        size * Number(usdRate) * (coinm ? Number(contractSize) : 1)
      );
    case OrderSizeTypeEnum.base:
      return multiplePairs
        ? undefined
        : positive(size * Number(price) * Number(usdRate));
    default:
      return undefined;
  }
};
