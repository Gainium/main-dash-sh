// Header controls of the deal details view: ‹ 3 / 14 › and the pair name as a
// list of the same deals. State lives in useDealNavigation.
import type React from 'react';
import { useMemo } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProfitValue } from '@/components/ui/ProfitValue';
import type { DealDetailTrade } from '@/components/trades/TradeDetailContent';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { isLongStrategy } from '@/lib/utils/tradingMetrics';
import { useLatestPrices } from '@/hooks/useLatestPrices';
import { useDealFees } from '@/hooks/useLiveDealPnl';
import { cn } from '@/lib/utils';
import { useDealStore } from '@/stores/live/dealStore';
import type { DCADeals } from '@/types';
import type { DrawerBot } from '@/types/bots/drawer';
import { transformDealToTrade } from '@/types/dcaDeal';
import { botTypeOfDealType } from './useDealDetailView';
import type { DealNavigation } from './useDealNavigation';

export type DealNavTrade = DealDetailTrade & { active?: boolean | undefined };

const BLOCKED_HINT = 'Finish or cancel the open form to switch deals';

const pairOf = (deal: DealNavTrade) =>
  typeof deal.symbol === 'string' ? deal.symbol : deal.symbol.symbol;

/** ‹ 3 / 14 › */
export function DealNavArrows({ nav }: { nav: DealNavigation<DealNavTrade> }) {
  const arrow = (
    label: string,
    hint: string,
    Icon: typeof ChevronLeft,
    onClick: () => void,
    available: boolean
  ) => (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
      aria-label={label}
      title={nav.blocked ? BLOCKED_HINT : hint}
      disabled={!available || nav.blocked || nav.loading}
      onClick={onClick}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
  return (
    <div
      className="flex shrink-0 items-center"
      title={nav.blocked ? BLOCKED_HINT : undefined}
    >
      {arrow('Previous deal', 'Previous deal (K)', ChevronLeft, nav.prev, nav.hasPrev)}
      <span
        className="min-w-12 text-center text-sm tabular-nums text-muted-foreground"
        aria-live="polite"
        data-testid="deal-nav-position"
      >
        {nav.loading ? (
          <Loader2 className="mx-auto h-4 w-4 animate-spin" />
        ) : (
          `${nav.position} / ${nav.total}`
        )}
      </span>
      {arrow('Next deal', 'Next deal (J)', ChevronRight, nav.next, nav.hasNext)}
    </div>
  );
}

/** Mounted only while the menu is open, so prices are read only then. */
function DealNavMenuItems({
  nav,
  privacyMode,
}: {
  nav: DealNavigation<DealNavTrade>;
  privacyMode: boolean;
}) {
  const rawDeals = useDealStore(
    useShallow((s) =>
      nav.deals.map((d) => (d.botId ? s.deals[d.botId]?.[d.id] : undefined))
    )
  );
  const held = useMemo(
    () => rawDeals.filter(Boolean) as unknown as DCADeals[],
    [rawDeals]
  );
  const prices = useLatestPrices();
  const fees = useDealFees(held);
  const rows = useMemo(
    () =>
      nav.deals.map((deal, i) => {
        const raw = rawDeals[i] as DCADeals | undefined;
        const gone = nav.isGone(deal);
        if (!deal.active) return { deal, gone, value: deal.profit?.totalUsd };
        const live =
          raw && prices.length > 0 && fees.length > 0
            ? transformDealToTrade(raw, fees, prices, {
                type: botTypeOfDealType(deal.type),
                name: deal.botName ?? '',
              } as unknown as DrawerBot).unrealizedProfit
            : undefined;
        return { deal, gone, value: live ?? deal.unrealizedProfit };
      }),
    [nav, rawDeals, prices, fees]
  );
  const timeZone = useAccountTimeZone();
  const openedAt = (created: unknown) => {
    const at = created ? new Date(created as number | string) : null;
    return at && Number.isFinite(at.getTime())
      ? at.toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone,
        })
      : '';
  };
  return (
    <>
      {rows.map(({ deal, gone, value }) => {
        const current = deal.id === nav.currentId;
        return (
          <DropdownMenuItem
            key={deal.id}
            disabled={gone}
            aria-current={current || undefined}
            className={cn(
              'flex items-center justify-between gap-lg',
              current && 'bg-primary/10 font-medium'
            )}
            ref={
              current
                ? (el: HTMLDivElement | null) =>
                    el?.scrollIntoView({ block: 'nearest' })
                : undefined
            }
            onSelect={() => nav.goTo(deal)}
          >
            <span className="flex flex-col">
              <span>{pairOf(deal)}</span>
              {/* Several deals can be on one pair. */}
              <span className="text-xs font-normal text-muted-foreground">
                {[
                  isLongStrategy(deal.strategy) ? 'Long' : 'Short',
                  openedAt(deal.created),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <span className="tabular-nums">
              {gone ? (
                'Closed'
              ) : privacyMode ? (
                '***'
              ) : value === undefined || !Number.isFinite(value) ? (
                '-'
              ) : (
                <ProfitValue value={value} size="sm" />
              )}
            </span>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

/** The deal's pair; opens the list of deals when there is one. */
export function DealNavTitle({
  nav,
  privacyMode,
  children,
}: {
  nav: DealNavigation<DealNavTrade> | null;
  privacyMode: boolean;
  children: React.ReactNode;
}) {
  if (!nav) return <>{children}</>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={nav.blocked}
        title={nav.blocked ? BLOCKED_HINT : 'Go to another deal'}
        className="-mx-2 min-w-0 gap-1 hover:bg-muted disabled:hover:bg-transparent"
      >
        {children}
        <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-80 min-w-60 overflow-y-auto"
        // Escape closes this menu, not the whole drawer (which listens on the
        // document).
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        <DealNavMenuItems nav={nav} privacyMode={privacyMode} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
