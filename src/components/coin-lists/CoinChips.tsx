/** Spec 404 — a row of coin chips with a "+N" overflow tooltip. */
import { Tooltip } from '@/components/ui/tooltip';
import CoinIcon from '@/components/widgets/shared/CoinIcon';
import type { AssetClass } from '@/hooks/useTradingPairs';

const CHIP_LIMIT = 10;

export function CoinChips({
  coins,
  limit = CHIP_LIMIT,
  assetClass,
}: {
  coins: string[];
  limit?: number;
  /** Icon source for every chip (e.g. `stock` for the tokenized-stocks list). */
  assetClass?: AssetClass;
}) {
  const shown = coins.slice(0, limit);
  const rest = coins.length - shown.length;
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-1 py-1 whitespace-normal">
      {shown.map((c) => (
        <span
          key={c}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-xs font-medium"
        >
          <CoinIcon
            symbol={c}
            size="sm"
            {...(assetClass ? { assetClass } : {})}
          />
          {c}
        </span>
      ))}
      {rest > 0 && (
        <Tooltip tooltip={coins.slice(limit, limit + 60).join(', ')}>
          <span className="text-xs text-muted-foreground px-1">+{rest}</span>
        </Tooltip>
      )}
    </div>
  );
}

export default CoinChips;
