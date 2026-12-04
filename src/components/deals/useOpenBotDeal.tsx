// "Open new deal" for one bot: the pair picker a multi-pair bot needs, the
// deal-limit check and the open mutation, with their dialogs. At a limit the
// user can raise it in place (MaxDealsRaiseDialog) and open in one step.
// Shared by the bot drawer's deal list and the bot edit page's Deals tab.
import { Check, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { pruneBotVars } from '@/hooks/bots/global-variables/botVarBindingUtils';
import { useBotUpdate } from '@/hooks/useBotMutations';
import { useOpenDeal } from '@/hooks/useOpenDeal';
import { GraphQLClient } from '@/lib/api/GraphQLClient';
import { dealQueries } from '@/lib/api/GraphQLQueries-deal-queries';
import { logger } from '@/lib/loggerInstance';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { BotTypesEnum, type DCABot } from '@/types';

import {
  blockingLimits,
  countOpenDeals,
  type OpenDealCounts,
  type OpenDealLike,
  type RaiseTarget,
} from './maxDealsRaise';
import {
  MaxDealsRaiseDialog,
  type MaxDealsRaiseRequest,
} from './MaxDealsRaiseDialog';

const LOG_PREFIX = 'useOpenBotDeal';

const OPEN_DEAL_FIELDS = `_id
  botId
  status
  symbol { symbol }`;

type RawDeal = {
  botId?: string | null;
  status?: string | null;
  symbol?: { symbol?: string | null } | string | null;
};

export interface UseOpenBotDealOptions {
  botId: string | undefined;
  /** The bot; settings/symbols for the limits, the rest for the raise dialog. */
  bot:
    | (Pick<DCABot, 'settings' | 'symbol'> &
        Partial<Pick<DCABot, 'status' | 'exchangeUUID' | 'vars'>>)
    | undefined;
  isComboBot: boolean;
  /** Fallback bot-wide count when the open-deal list cannot be read. */
  activeDealsCount: number;
}

export interface UseOpenBotDealResult {
  openNewDeal: () => void;
  isPending: boolean;
  /** Pair picker + max-deals dialogs; mount once next to the button. */
  dialogs: ReactNode;
}

export function useOpenBotDeal({
  botId,
  bot,
  isComboBot,
  activeDealsCount,
}: UseOpenBotDealOptions): UseOpenBotDealResult {
  const botType = isComboBot ? BotTypesEnum.combo : BotTypesEnum.dca;
  const {
    openDeal,
    openDealAsync,
    isPending: isOpenDealPending,
  } = useOpenDeal(botType);
  const botUpdate = useBotUpdate(botType);
  const tokens = useAuthStore((s) => s.tokens);
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  // State for pair selection dialog (for multi-coin bots)
  const [pairSelectDialogOpen, setPairSelectDialogOpen] = useState(false);
  const [selectedPairForDeal, setSelectedPairForDeal] = useState<string | null>(
    null
  );
  const [pairSearchQuery, setPairSearchQuery] = useState('');

  // Deal-limit check and the raise dialog
  const [checking, setChecking] = useState(false);
  const [raiseRequest, setRaiseRequest] = useState<
    (MaxDealsRaiseRequest & { openSymbol: string | undefined }) | null
  >(null);
  const [raisePending, setRaisePending] = useState(false);
  const [raiseError, setRaiseError] = useState<string | null>(null);

  // Determine if bot is multi-coin and get available pairs
  const isMultiCoin = bot?.settings?.useMulti === true;

  const availablePairs = useMemo(() => {
    // Get pairs from bot settings or symbol array
    const settingsPairs = bot?.settings?.pair;
    if (
      settingsPairs &&
      Array.isArray(settingsPairs) &&
      settingsPairs.length > 0
    ) {
      return settingsPairs;
    }
    // Fallback to symbol array
    const symbolPairs = bot?.symbol?.map((s) => s.value?.symbol || s.key);
    return symbolPairs || [];
  }, [bot]);

  // Filter pairs based on search query
  const filteredPairs = useMemo(() => {
    if (!pairSearchQuery.trim()) {
      return availablePairs;
    }
    const query = pairSearchQuery.toLowerCase();
    return availablePairs.filter((pair) => pair.toLowerCase().includes(query));
  }, [availablePairs, pairSearchQuery]);

  // Initialize selected pair when dialog opens and reset search
  useEffect(() => {
    if (pairSelectDialogOpen) {
      setPairSearchQuery('');
      if (availablePairs.length > 0 && !selectedPairForDeal) {
        setSelectedPairForDeal(availablePairs[0]);
      }
    }
  }, [pairSelectDialogOpen, availablePairs, selectedPairForDeal]);

  /** The bot's open deals now, counted as main-app counts them; null if unreadable. */
  const fetchCounts = useCallback(async (): Promise<OpenDealCounts | null> => {
    if (!botId || !tokens?.accessToken) return null;
    try {
      const client = new GraphQLClient(
        import.meta.env['VITE_API_ENDPOINT'],
        tokens.accessToken,
        !isLiveTrading
      );
      const input = {
        botId,
        dataGridInput: { page: 0, pageSize: 500 },
      };
      const key = isComboBot ? 'comboDealList' : 'dcaDealList';
      const { query, variables } = isComboBot
        ? dealQueries.comboDealList(input, OPEN_DEAL_FIELDS)
        : dealQueries.dcaDealList({ ...input, terminal: false }, OPEN_DEAL_FIELDS);
      const answer = await client.request<
        Record<
          string,
          {
            status: string;
            reason?: string | null;
            data?: { result?: RawDeal[] | null } | null;
          }
        >
      >(query, variables);
      const list = answer[key];
      if (list?.status !== 'OK') throw new Error(list?.reason || 'deal list');
      const deals: OpenDealLike[] = (list.data?.result ?? [])
        .filter((d) => !d.botId || d.botId === botId)
        .map((d) => ({
          status: d.status ?? null,
          symbol:
            typeof d.symbol === 'string' ? d.symbol : (d.symbol?.symbol ?? null),
        }));
      return countOpenDeals(deals, bot?.settings?.ignoreStartDeals);
    } catch (error) {
      logger.warn(`${LOG_PREFIX}: open deals unavailable, using the shown count`, {
        botId,
        error,
      });
      return null;
    }
  }, [botId, tokens?.accessToken, isLiveTrading, isComboBot, bot]);

  /**
   * Open on `symbol` (multi-pair pick) unless a deal limit refuses it; then
   * offer the raise. `limitSymbol` is the pair the per-pair limit is read on.
   */
  const checkAndOpen = useCallback(
    async (openSymbol: string | undefined, limitSymbol: string | undefined) => {
      if (!botId) return;
      setChecking(true);
      const fetched = await fetchCounts();
      setChecking(false);
      const counts = fetched ?? { bot: activeDealsCount, perPair: {} };
      const limits = blockingLimits(
        bot?.settings,
        counts,
        fetched ? limitSymbol : undefined
      );
      if (limits.length === 0) {
        logger.info(`${LOG_PREFIX}: Opening new deal`, {
          botId,
          isComboBot,
          symbol: openSymbol,
        });
        openDeal({ botId, symbol: openSymbol });
        return;
      }
      logger.info(`${LOG_PREFIX}: Deal limit reached`, { botId, limits });
      setRaiseError(null);
      setRaiseRequest({ limits, counts, symbol: limitSymbol, openSymbol });
    },
    [botId, bot, isComboBot, activeDealsCount, fetchCounts, openDeal]
  );

  const openNewDeal = useCallback(() => {
    if (!botId) {
      logger.error(`${LOG_PREFIX}: Cannot open deal - missing botId`);
      toast.error('Cannot open deal - missing bot ID');
      return;
    }

    if (isMultiCoin && availablePairs.length > 1) {
      logger.info(
        `${LOG_PREFIX}: Multi-coin bot - opening pair selection dialog`,
        { botId, availablePairs }
      );
      setPairSelectDialogOpen(true);
      return;
    }

    // Single pair: open without a symbol, as before
    void checkAndOpen(undefined, availablePairs[0]);
  }, [botId, isMultiCoin, availablePairs, checkAndOpen]);

  // Opens the deal for the pair picked in the dialog
  const handleConfirmOpenDeal = useCallback(() => {
    if (!botId) {
      toast.error('Cannot open deal - missing bot ID');
      return;
    }
    const symbol = selectedPairForDeal || undefined;
    setPairSelectDialogOpen(false);
    setSelectedPairForDeal(null);
    void checkAndOpen(symbol, symbol);
  }, [botId, selectedPairForDeal, checkAndOpen]);

  // Save the raised limit(s), then open. A var-bound limit loses its binding
  // so the typed value is the one the engine reads.
  const handleConfirmRaise = useCallback(
    async (target: RaiseTarget) => {
      if (!botId || !raiseRequest) return;
      const settings: Record<string, string> = {};
      let vars = bot?.vars ?? null;
      let varsChanged = false;
      for (const field of ['maxNumberOfOpenDeals', 'maxDealsPerPair'] as const) {
        const value = target[field];
        if (value === undefined) continue;
        settings[field] = value;
        if (vars?.paths.some((p) => p.path === field)) {
          vars = pruneBotVars(vars, field);
          varsChanged = true;
        }
      }
      setRaisePending(true);
      setRaiseError(null);
      try {
        await botUpdate.mutateAsync({
          id: botId,
          settings,
          ...(varsChanged ? { vars } : {}),
        });
      } catch (error) {
        setRaisePending(false);
        setRaiseError(error instanceof Error ? error.message : String(error));
        return;
      }
      try {
        await openDealAsync({ botId, symbol: raiseRequest.openSymbol });
      } catch (error) {
        // useOpenDeal already toasts the refusal; the raised limit stays saved.
        logger.warn(`${LOG_PREFIX}: open refused after the raise`, {
          botId,
          error,
        });
      }
      setRaisePending(false);
      setRaiseRequest(null);
    },
    [botId, bot, raiseRequest, botUpdate, openDealAsync]
  );

  const dialogs = (
    <>
      {/* Pair Selection Dialog for Multi-Coin Bots */}
      <Dialog
        open={pairSelectDialogOpen}
        onOpenChange={setPairSelectDialogOpen}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Select Trading Pair</DialogTitle>
            <DialogDescription>
              Choose which trading pair to open a new deal for.
              {availablePairs.length > 10 && (
                <span className="text-xs ml-1">
                  ({availablePairs.length} pairs available)
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {/* Search Input */}
            <div className="mb-3">
              <Input
                placeholder="Search pairs..."
                value={pairSearchQuery}
                onChange={(e) => setPairSearchQuery(e.target.value)}
                startAdornment={
                  <Search className="w-4 h-4 text-muted-foreground" />
                }
                className="w-full"
              />
            </div>
            {/* Pair List */}
            <div className="max-h-64 overflow-y-auto border rounded-md">
              {filteredPairs.length > 0 ? (
                filteredPairs.map((pair) => (
                  <div
                    key={pair}
                    className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-accent transition-colors ${
                      selectedPairForDeal === pair ? 'bg-accent' : ''
                    }`}
                    onClick={() => setSelectedPairForDeal(pair)}
                  >
                    <span className="font-medium text-sm">{pair}</span>
                    {selectedPairForDeal === pair && (
                      <Check className="w-4 h-4 text-primary" />
                    )}
                  </div>
                ))
              ) : (
                <div className="px-3 py-4 text-center text-muted-foreground text-sm">
                  No pairs found matching "{pairSearchQuery}"
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPairSelectDialogOpen(false);
                setSelectedPairForDeal(null);
                setPairSearchQuery('');
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleConfirmOpenDeal}
              disabled={!selectedPairForDeal || isOpenDealPending}
            >
              {isOpenDealPending ? 'Opening...' : 'Open Deal'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MaxDealsRaiseDialog
        request={raiseRequest}
        bot={bot}
        isComboBot={isComboBot}
        pairs={availablePairs}
        pending={raisePending}
        error={raiseError}
        onCancel={() => setRaiseRequest(null)}
        onConfirm={(target) => void handleConfirmRaise(target)}
      />
    </>
  );

  return {
    openNewDeal,
    isPending: isOpenDealPending || checking || raisePending,
    dialogs,
  };
}
