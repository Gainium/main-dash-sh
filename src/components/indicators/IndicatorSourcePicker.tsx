import { ArrowRightLeft } from 'lucide-react';
/**
 * Data source of an indicator condition (spec 419): a quiet "Bot pair" with a
 * small "change" link, or a tinted pair chip once the condition reads another
 * pair or exchange. "change" opens a popover: Bot pair | Other pair, the
 * exchange (any real exchange, no connection needed) and the pair.
 */
import React, { useMemo, useState } from 'react';
import { CoinFilter } from '@/components/widgets/shared/CoinSelect';
import PairWithExchange from '@/components/widgets/shared/PairWithExchange';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip } from '@/components/ui/tooltip';
import { useTradingPairsFromContext } from '@/contexts/ExchangeDataContext';
import { buildExchangePairItems } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import { cn } from '@/lib/utils';
import type { ExchangeEnum, ExchangeInUser } from '@/types';
import type { IndicatorConfig } from '@/types/indicators/indicators';
import { exchangeDisplayName, removePaperPrefix } from '@/utils/exchangeUtils';
import type { TradingPair } from '@/hooks/useTradingPairs';
import type { IndicatorSourceEditor } from '@/hooks/bots/useIndicatorSource';

const SAME = '__same__';

/**
 * The key a real exchange's pairs are listed under: in paper mode the list
 * is keyed by the paper venue (`paperBinanceUsdm`), while a source is
 * always stored as the real exchange.
 */
const pairsKeyFor = (
  pairsByExchange: Record<string, TradingPair[]> | null | undefined,
  exchange: ExchangeEnum
): string | undefined =>
  Object.keys(pairsByExchange ?? {}).find(
    (key) =>
      removePaperPrefix(key as ExchangeEnum).toLowerCase() ===
      exchange.toLowerCase()
  );

const exchangeLabel = exchangeDisplayName;

/** The pair picker of one exchange, in native symbols. */
const SourcePairField: React.FC<{
  exchange: ExchangeEnum;
  symbol: string | undefined;
  onPick: (symbol: string) => void;
}> = ({ exchange, symbol, onPick }) => {
  const { pairsByExchange } = useTradingPairsFromContext();
  const { items, metadata } = useMemo(() => {
    const key = pairsKeyFor(pairsByExchange, exchange) ?? exchange;
    return buildExchangePairItems(pairsByExchange, {
      provider: key,
    } as ExchangeInUser);
  }, [pairsByExchange, exchange]);
  const { toSelection, toNative } = useMemo(() => {
    const sel: Record<string, string> = {};
    const nat: Record<string, string> = {};
    Object.entries(metadata.bySelectionSymbol).forEach(([selection, pair]) => {
      sel[pair.pair] = selection;
      nat[selection] = pair.pair;
    });
    return { toSelection: sel, toNative: nat };
  }, [metadata]);
  const pick = (selection: string) => onPick(toNative[selection] ?? selection);
  return (
    <CoinFilter
      mode="pairs"
      pairItems={items}
      selectedCoins={symbol ? [toSelection[symbol] ?? symbol] : []}
      onCoinToggle={pick}
      onRemoveCoin={() => undefined}
      onReplaceCoin={(_previous, next) => pick(next)}
      shouldShowAddButton={!symbol}
      showAllOption={false}
      modalZIndex={10030}
    />
  );
};

export const IndicatorSourcePicker: React.FC<{
  indicator: IndicatorConfig;
  editor: IndicatorSourceEditor;
}> = ({ indicator, editor }) => {
  const { pairsByExchange } = useTradingPairsFromContext();
  const { botExchange } = editor;
  const sourced = !!indicator.sourceSymbol;
  const sourceExchange = indicator.sourceExchange ?? botExchange;

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'bot' | 'other'>(sourced ? 'other' : 'bot');
  const [draftExchange, setDraftExchange] = useState<ExchangeEnum | undefined>(
    indicator.sourceExchange
  );
  const pickedExchange = draftExchange ?? botExchange;
  const draftSymbol =
    (draftExchange ?? undefined) === (indicator.sourceExchange ?? undefined)
      ? indicator.sourceSymbol
      : undefined;

  const exchanges = useMemo(
    () =>
      [
        ...new Set(
          Object.keys(pairsByExchange ?? {}).map((key) =>
            removePaperPrefix(key as ExchangeEnum)
          )
        ),
      ]
        .filter((e) => e !== botExchange)
        .sort((a, b) => exchangeLabel(a).localeCompare(exchangeLabel(b))),
    [pairsByExchange, botExchange]
  );

  const chipPair = useMemo(() => {
    if (!sourced || !sourceExchange) return null;
    const key = pairsKeyFor(pairsByExchange, sourceExchange);
    return (
      (key ? pairsByExchange?.[key] : undefined)?.find(
        (p) => p.pair === indicator.sourceSymbol
      ) ?? null
    );
  }, [pairsByExchange, sourced, sourceExchange, indicator.sourceSymbol]);

  const otherExchange =
    sourced && indicator.sourceExchange && indicator.sourceExchange !== botExchange
      ? indicator.sourceExchange
      : undefined;

  const onOpenChange = (next: boolean) => {
    if (next) {
      setMode(sourced ? 'other' : 'bot');
      setDraftExchange(indicator.sourceExchange);
    }
    setOpen(next);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <div className="flex shrink-0 items-center gap-xs text-xs font-normal">
        {sourced ? (
          <span
            data-indicator-source={indicator.sourceSymbol}
            className="flex min-w-0 items-center"
          >
            {chipPair && sourceExchange ? (
              <PairWithExchange
                baseAsset={chipPair.baseAsset.name}
                quoteAsset={chipPair.quoteAsset.name}
                exchange={sourceExchange}
                showExchange={!!otherExchange}
              />
            ) : (
              <span className="truncate font-mono font-medium">
                {indicator.sourceSymbol}
              </span>
            )}
          </span>
        ) : (
          <Tooltip tooltip="This condition reads the pair the bot trades.">
            <span className="text-muted-foreground">Bot pair</span>
          </Tooltip>
        )}
        <PopoverTrigger asChild>
          <button
            type="button"
            className="text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Change the data source of this condition"
          >
            <ArrowRightLeft className="h-4 w-4" />
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="w-80 space-y-sm"
        onInteractOutside={(event) => {
          // The pair picker opens its own dialog; picking there must not
          // close this popover.
          const target = event.target as HTMLElement | null;
          if (target?.closest('[role="dialog"]')) event.preventDefault();
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
          {(['bot', 'other'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              className={cn(
                'rounded-md px-2 py-1',
                mode === m
                  ? 'bg-card font-medium shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={() => {
                setMode(m);
                if (m === 'bot') {
                  editor.set(indicator, null);
                  setOpen(false);
                }
              }}
            >
              {m === 'bot' ? 'Bot pair' : 'Other pair'}
            </button>
          ))}
        </div>
        {mode === 'other' ? (
          <>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">Exchange</div>
              <Select
                value={draftExchange ?? SAME}
                onValueChange={(value) =>
                  setDraftExchange(
                    value === SAME ? undefined : (value as ExchangeEnum)
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[10030]">
                  <SelectItem value={SAME}>
                    {botExchange
                      ? `Same as bot (${exchangeLabel(botExchange)})`
                      : 'Same as bot'}
                  </SelectItem>
                  {exchanges.map((e) => (
                    <SelectItem key={e} value={e}>
                      {exchangeLabel(e)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {pickedExchange ? (
              <div className="space-y-1">
                <div className="text-xs text-muted-foreground">Pair</div>
                <SourcePairField
                  key={pickedExchange}
                  exchange={pickedExchange}
                  symbol={draftSymbol}
                  onPick={(symbol) => {
                    editor.set(indicator, {
                      sourceSymbol: symbol,
                      sourceExchange: draftExchange,
                    });
                    setOpen(false);
                  }}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
};
