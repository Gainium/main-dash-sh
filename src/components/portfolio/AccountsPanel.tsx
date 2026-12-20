import { isReadOnly } from "@/lib/demoMode";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronDown,
  Edit,
  MoreVertical,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import React from "react";
import { usePortfolioContext } from "../../hooks/usePortfolioContext";
import { useReportingCurrency } from "@/hooks/useReportingCurrency";
import { useUIStore } from "../../stores/uiStore";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip } from "../ui/tooltip";
import Widget from "../ui/widget";
import ExchangeIcon from "../widgets/shared/ExchangeIcon";
import { RotationChip } from "../ui/chip/RotationChip";
import { HyperliquidAgentChip } from "../ui/chip/HyperliquidAgentChip";
import {
  unifiedAccountName as groupName,
  unifiedLegName as legName,
} from "@/utils/exchangeUtils";
import { builderFeeLow } from "@/utils/hyperliquidBuilderFee";
import {
  agentInfoOf,
  agentRenewal,
  agentVenueOf,
} from "@/utils/hyperliquidRenewal";
import { useExchangesStore } from "@/stores/exchangesStore";

import { useTransformedExchangesFromContext } from "@/contexts/ExchangeDataContext";
import { useFuturesSummary } from "./futures/useFuturesSummary";
import type { ExchangeInUser } from "../../types/exchange.types";
import type { UIExchange } from "@/hooks/useTransformedExchanges";

/** Same conditions under which `HyperliquidAgentChip` shows a warning. */
const agentNeedsAttention = (exchange: ExchangeInUser | undefined): boolean =>
  !!exchange &&
  !!agentVenueOf(exchange.provider) &&
  (agentRenewal(agentInfoOf(exchange), Date.now()).status !== "ok" ||
    builderFeeLow(exchange));

/** Accounts shown before "Show more" where the panel stacks above the page. */
const STACKED_LIMIT = 5;

const toExchangeInUser = (exchange: UIExchange): ExchangeInUser => ({
  uuid: exchange.id,
  name: exchange.name,
  provider: exchange.provider as ExchangeInUser["provider"],
  key: exchange.key || "",
  secret: "",
  status: exchange.status,
  balance: exchange.balance,
});

interface AccountsPanelProps {
  settingsDialog: {
    isOpen: boolean;
    exchangeId: string | null;
  };
  setSettingsDialog: React.Dispatch<
    React.SetStateAction<{
      isOpen: boolean;
      exchangeId: string | null;
    }>
  >;
  addExchangeDialog: boolean;
  setAddExchangeDialog: React.Dispatch<React.SetStateAction<boolean>>;
  newExchange: {
    exchange: string;
    apiKey: string;
    apiSecret: string;
  };
  setNewExchange: React.Dispatch<
    React.SetStateAction<{
      exchange: string;
      apiKey: string;
      apiSecret: string;
    }>
  >;
  exchangeSettings: {
    [key: string]: {
      name: string;
      hedgeMode: boolean;
      ignoreFees: boolean;
    };
  };
  setExchangeSettings: React.Dispatch<
    React.SetStateAction<{
      [key: string]: {
        name: string;
        hedgeMode: boolean;
        ignoreFees: boolean;
      };
    }>
  >;
  onEditExchange?: (exchangeData: ExchangeInUser) => void;
  handleDeleteExchange: (exchange: ExchangeInUser) => void;
  updateExchangeBalance: (exchange: ExchangeInUser) => Promise<unknown>;
  isUpdatingBalance: boolean;
  updateAllBalances: () => Promise<unknown>;
}

export const AccountsPanel: React.FC<AccountsPanelProps> = ({
  //setSettingsDialog,
  setAddExchangeDialog,
  onEditExchange,
  handleDeleteExchange,
  updateExchangeBalance,
  updateAllBalances,
  isUpdatingBalance,
}) => {
  // Use shared exchange selection from Portfolio context (multi-select)
  const { selectedExchanges, setSelectedExchanges } = usePortfolioContext();

  // Get privacy mode state and check if in demo mode
  const privacyMode = useUIStore((s) => s.privacyMode);
  const { formatUsd } = useReportingCurrency();
  const readOnly = isReadOnly();

  // Use shared exchange data from context
  const { exchanges, isLoading } = useTransformedExchangesFromContext();
  const rawExchanges = useExchangesStore((s) => s.exchanges);

  // Equity for boxes with open futures positions: the shown balance plus the
  // unrealized PnL it leaves out, as on the Overview card.
  const { summary: futuresSummary } = useFuturesSummary({
    ignoreSelection: true,
  });
  const equityFor = (balance: number, ids: string[]): number | null => {
    const rows = ids.includes("ALL")
      ? futuresSummary.rows
      : futuresSummary.rows.filter((r) => ids.includes(r.id));
    if (!rows.some((r) => r.positions > 0)) return null;
    let missing = 0;
    for (const r of rows) {
      if (r.notInBalance === null) return null;
      missing += r.notInBalance;
    }
    return balance + missing;
  };

  // Track per-exchange loading state for refresh buttons
  const [loadingUuids, setLoadingUuids] = React.useState<string[]>([]);

  // Unified accounts are collapsed until opened.
  const [openGroups, setOpenGroups] = React.useState<string[]>([]);
  const toggleGroup = (id: string) =>
    setOpenGroups((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id],
    );
  const [showAllStacked, setShowAllStacked] = React.useState(false);

  const handleExchangeSelect = (exchangeIds: string[]) => {
    if (exchangeIds.includes("ALL")) {
      setSelectedExchanges(["ALL"]);
      return;
    }

    // Toggle selection — a unified account's legs toggle together
    if (exchangeIds.every((id) => selectedExchanges.includes(id))) {
      const next = selectedExchanges.filter((e) => !exchangeIds.includes(e));
      if (next.length === 0) {
        setSelectedExchanges(["ALL"]);
      } else {
        setSelectedExchanges(next);
      }
    } else {
      const next = selectedExchanges.filter(
        (e) => e !== "ALL" && !exchangeIds.includes(e),
      );
      setSelectedExchanges([...next, ...exchangeIds]);
    }
  };

  // Every Portfolio widget follows this selection, so say so while one is on.
  const isFiltering = selectedExchanges.some((id) => id !== "ALL");

  const handleRefreshBalance = async (exchange: UIExchange) => {
    // Show per-exchange spinner while the refresh is in progress
    setLoadingUuids((prev) => [...prev, exchange.id]);
    try {
      // Call update for that exchange (backend updates all balances but we only show per-exchange spinner)
      await updateExchangeBalance(toExchangeInUser(exchange));
    } finally {
      setLoadingUuids((prev) => prev.filter((u) => u !== exchange.id));
    }
  };

  const handleRefreshAll = async () => {
    // Show global loading state (mark all exchanges)
    setLoadingUuids((prev) => [...prev, "ALL"]);
    try {
      await updateAllBalances();
    } finally {
      setLoadingUuids((prev) => prev.filter((u) => u !== "ALL"));
    }
  };

  // A unified account's market legs (`linkedTo` their spot leg) are one
  // wallet: the backend reports that wallet as every leg's balance, so they
  // are shown as one box with the balance once, the legs listed inside.
  const groups = React.useMemo(() => {
    const ids = new Set(exchanges.map((e) => e.id));
    const legsOf = new Map<string, UIExchange[]>();
    for (const e of exchanges) {
      if (e.linkedTo && ids.has(e.linkedTo)) {
        legsOf.set(e.linkedTo, [...(legsOf.get(e.linkedTo) ?? []), e]);
      }
    }
    return exchanges
      .filter((e) => !(e.linkedTo && ids.has(e.linkedTo)))
      .map((head) => ({ head, legs: legsOf.get(head.id) ?? [] }));
  }, [exchanges]);

  const renderMenu = (exchange: UIExchange, refreshTarget: UIExchange) => {
    const refreshing =
      loadingUuids.includes("ALL") || loadingUuids.includes(refreshTarget.id);
    return (
      // The menu is a portal, but its clicks still bubble to the row in React.
      <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Actions for ${exchange.name}`}
            data-testid="account-menu"
            className="h-9 w-9 lg:h-7 lg:w-7 p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {refreshing ? (
              <RotateCcw className="w-4 h-4 animate-spin" />
            ) : (
              <MoreVertical className="w-4 h-4" />
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="gap-2"
              disabled={refreshing}
              onSelect={() => void handleRefreshBalance(refreshTarget)}
            >
              <RotateCcw className="w-4 h-4" />
              Refresh balance
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              disabled={readOnly}
              onSelect={() => onEditExchange?.(toExchangeInUser(exchange))}
            >
              <Edit className="w-4 h-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 text-loss focus:text-loss"
              disabled={readOnly}
              onSelect={() => handleDeleteExchange(toExchangeInUser(exchange))}
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };

  // Key / wallet warnings. A collapsed unified account stands for its legs, so
  // it shows the first warning any of them has.
  const renderWarnings = (members: UIExchange[]) => {
    const rotating = members.find((m) => m.rotationRequired);
    return (
      <>
        <RotationChip
          rotationRequired={!!rotating}
          provider={rotating?.provider}
          compact
          onClick={(e) => {
            e.stopPropagation();
            if (rotating) onEditExchange?.(toExchangeInUser(rotating));
          }}
        />
        <span className="contents [&>*:not(:first-child)]:hidden">
          {members.map((m) => (
            <HyperliquidAgentChip key={m.id} uuid={m.id} compact />
          ))}
        </span>
      </>
    );
  };

  const renderAccount = (head: UIExchange, legs: UIExchange[]) => {
    const members = [head, ...legs];
    const unified = legs.length > 0;
    const isOpen = unified && openGroups.includes(head.id);
    const selectIds = members.map((m) => m.id);
    const isSelected = selectIds.every((id) => selectedExchanges.includes(id));
    const isMuted = isFiltering && !isSelected;
    const isTotal = head.type === "aggregate";
    const equity =
      head.balance != null ? equityFor(head.balance, selectIds) : null;
    const legsId = `account-legs-${head.id}`;
    const unifiedLabel = (
      <Tooltip tooltip="One unified wallet behind these market connections. Its balance is counted once.">
        <span className="block text-xs font-medium text-primary">Unified</span>
      </Tooltip>
    );

    const row = (
      <div
        data-testid="account-row"
        data-muted={isMuted ? "true" : "false"}
        aria-pressed={isFiltering ? isSelected : undefined}
        className={cn(
          "flex items-center gap-xs rounded-lg py-1 pl-xs pr-1 min-h-11 lg:min-h-10 cursor-pointer transition-colors",
          isFiltering && isSelected ? "bg-primary/10" : "hover:bg-foreground/5",
          isMuted && "opacity-50 hover:opacity-100",
        )}
        onClick={() => handleExchangeSelect(selectIds)}
      >
        <span className="shrink-0">
          {isFiltering && isSelected ? (
            <span className="flex h-6 w-6 items-center justify-center">
              <Check
                data-selected-check
                aria-label="Selected"
                className="w-4 h-4 text-primary"
              />
            </span>
          ) : (
            <ExchangeIcon icon={head.icon} size="w-6 h-6" />
          )}
        </span>

        {/* In a narrow panel the balance goes under the name, not beside it. */}
        <div className="flex min-w-0 flex-1 items-center gap-xs @max-[18rem]:flex-col @max-[18rem]:items-stretch @max-[18rem]:gap-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "truncate text-sm",
                  isTotal ? "font-semibold" : "font-medium",
                )}
                title={unified ? groupName(head.name) : head.name}
              >
                {unified ? groupName(head.name) : head.name}
              </span>
              {!isOpen && renderWarnings(members)}
            </div>
            {unified && (
              <div className="@max-[18rem]:hidden">{unifiedLabel}</div>
            )}
          </div>

          {head.balance != null && (
            <div className="shrink-0 text-right tabular-nums @max-[18rem]:text-left">
              <div
                className={cn(
                  "flex items-center justify-end gap-1.5 text-sm @max-[18rem]:justify-start",
                  isTotal ? "font-semibold" : "font-medium",
                  head.balance === 0 && !privacyMode && "text-muted-foreground",
                )}
              >
                {privacyMode ? "***" : formatUsd(head.balance)}
                {unified && (
                  <span className="hidden @max-[18rem]:block">
                    {unifiedLabel}
                  </span>
                )}
              </div>
              {equity !== null && (
                <div
                  data-testid="account-equity"
                  className="text-xs text-muted-foreground"
                >
                  Equity {privacyMode ? "***" : formatUsd(equity)}
                </div>
              )}
            </div>
          )}
        </div>

        {unified ? (
          <button
            type="button"
            data-testid="account-group-toggle"
            aria-expanded={isOpen}
            aria-controls={legsId}
            aria-label={`${isOpen ? "Hide" : "Show"} markets of ${groupName(head.name)}`}
            className="flex h-9 w-9 lg:h-7 lg:w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              toggleGroup(head.id);
            }}
          >
            <ChevronDown
              className={cn(
                "w-4 h-4 transition-transform",
                isOpen && "rotate-180",
              )}
            />
          </button>
        ) : isTotal ? (
          // Keeps the total in line with the balances below it.
          <span className="w-9 lg:w-7 shrink-0" />
        ) : (
          renderMenu(head, head)
        )}
      </div>
    );

    if (!unified) return row;

    return (
      <div
        data-testid="account-group"
        className="rounded-lg bg-inner-container shadow-md"
      >
        {row}
        {isOpen && (
          <div id={legsId} className="border-t border-border/60 py-1">
            {members.map((leg) => (
              <div
                key={leg.id}
                data-testid="account-leg-row"
                className="flex min-h-9 lg:min-h-7 items-center gap-xs pl-xs pr-1"
              >
                <span className="w-6 shrink-0" />
                <span className="truncate text-xs text-muted-foreground">
                  {legName(leg)}
                </span>
                {renderWarnings([leg])}
                <span className="flex-1" />
                {renderMenu(leg, head)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const totalGroup = groups.find((g) => g.head.type === "aggregate");
  const accountGroups = groups.filter((g) => g.head.type !== "aggregate");
  // Stacked above the page the list is short: the largest balances, plus any
  // account that is part of the filter or needs its key or wallet renewed.
  const largest = new Set(
    [...accountGroups]
      .sort((a, b) => (b.head.balance ?? 0) - (a.head.balance ?? 0))
      .slice(0, STACKED_LIMIT)
      .map((g) => g.head.id),
  );
  const overflowIds = new Set(
    accountGroups
      .filter(
        ({ head, legs }) =>
          !largest.has(head.id) &&
          ![head, ...legs].some(
            (m) =>
              m.rotationRequired ||
              selectedExchanges.includes(m.id) ||
              agentNeedsAttention(rawExchanges[m.id]),
          ),
      )
      .map((g) => g.head.id),
  );
  // A unified account is one account, however many legs it has.
  const filteredCount = accountGroups.filter(({ head, legs }) =>
    [head, ...legs].some((m) => selectedExchanges.includes(m.id)),
  ).length;

  if (isLoading) {
    return (
      <Widget className="p-md">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold">My Accounts</h3>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddExchangeDialog(true)}
            >
              <Plus className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleRefreshAll()}
              disabled={isUpdatingBalance || loadingUuids.includes("ALL")}
              title="Refresh balances"
            >
              <RotateCcw
                className={`w-4 h-4 ${isUpdatingBalance || loadingUuids.includes("ALL") ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>
        <div className="text-center py-4 text-muted-foreground">
          Loading exchanges...
        </div>
      </Widget>
    );
  }

  return (
    <Widget className="p-sm @container">
      <div className="flex items-center justify-between mb-3 sm:mb-4 shrink-0">
        <h3 className="font-semibold text-sm sm:text-base">My Accounts</h3>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setAddExchangeDialog(true)}
            className="h-8 w-8 p-0 sm:h-9 sm:w-9"
            disabled={readOnly}
            title={
              readOnly
                ? "Adding exchanges is not available in demo mode"
                : "Add exchange"
            }
          >
            <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:h-9 sm:w-9"
            onClick={() => handleRefreshAll()}
            disabled={isUpdatingBalance || loadingUuids.includes("ALL")}
            title="Refresh balances"
          >
            <RotateCcw
              className={`w-3 h-3 sm:w-4 sm:h-4 ${isUpdatingBalance || loadingUuids.includes("ALL") ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </div>

      {isFiltering && (
        <div
          data-testid="accounts-filter-status"
          className="flex items-center justify-between gap-xs mb-2 px-xs py-1.5 rounded-lg bg-primary/10 text-xs shrink-0"
          role="status"
        >
          <span className="text-foreground">
            Filtered: {filteredCount}{" "}
            {filteredCount === 1 ? "account" : "accounts"}
          </span>
          <button
            type="button"
            className="font-medium text-primary hover:underline"
            onClick={() => setSelectedExchanges(["ALL"])}
          >
            Show all
          </button>
        </div>
      )}

      {totalGroup && (
        <div className="shrink-0 border-b border-border/60 pb-1 mb-1.5">
          {renderAccount(totalGroup.head, totalGroup.legs)}
        </div>
      )}

      <div className="space-y-1.5 flex-1 min-h-0 overflow-y-auto">
        {accountGroups.map(({ head, legs }) => (
          <div
            key={head.id}
            className={cn(
              !showAllStacked && overflowIds.has(head.id) && "max-lg:hidden",
            )}
          >
            {renderAccount(head, legs)}
          </div>
        ))}
      </div>

      {overflowIds.size > 0 && (
        <Button
          variant="ghost"
          size="sm"
          data-testid="accounts-show-more"
          aria-expanded={showAllStacked}
          className="lg:hidden mt-2 h-10 w-full shrink-0"
          onClick={() => setShowAllStacked((v) => !v)}
        >
          {showAllStacked ? "Show less" : `Show ${overflowIds.size} more`}
        </Button>
      )}
    </Widget>
  );
};
