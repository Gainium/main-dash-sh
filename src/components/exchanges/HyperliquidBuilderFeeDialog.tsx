import React, { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, Info, Loader2, Wallet } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { InlineError } from '@/components/ui/inline-error';
import { Tooltip } from '@/components/ui/tooltip';
import { WalletSelectorDialog } from '@/components/wallets/WalletSelectorDialog';
import { useWeb3Wallet, type WalletProvider } from '@/hooks/useWeb3Wallet';
import { useAuthStore } from '@/stores/authStore';
import { useExchangesStore } from '@/stores/exchangesStore';
import { useHyperliquidBuilderFeeStore } from '@/stores/hyperliquidBuilderFeeStore';
import { createExchangeService } from '@/services/exchangeService';
import { logger } from '@/lib/loggerInstance';
import { toast } from '@/lib/toast';
import {
  HYPERLIQUID_BUILDER_MAX_FEE_RATE,
  approveHyperliquidBuilderFee,
  signerOnArbitrum,
} from '@/utils/hyperliquid';
import {
  agentVenueName,
  agentVenueOf,
  shortAddress,
} from '@/utils/hyperliquidRenewal';
import { builderFeePercent } from '@/utils/hyperliquidBuilderFee';
import {
  approveAsterBuilders,
  asterBuilderMaxFeeRate,
  type AsterMarket,
} from '@/utils/aster';
import { ExchangeEnum } from '@/types/exchange.types';

type Stage = 'idle' | 'connecting' | 'signing' | 'checking' | 'done' | 'error';

const TOOLTIP = `On the free plan Gainium is paid through a Hyperliquid builder fee on each order (0.045% perps, 0.07% spot). Your wallet's approval no longer covers it, so Hyperliquid refuses these connections' orders. One signature approves up to ${HYPERLIQUID_BUILDER_MAX_FEE_RATE} again; nothing is transferred, and your bots resume on their own.`;

/** "0.07%" from Aster's fraction ("0.0007"). */
const fractionToPercent = (f: string) => `${+(Number(f) * 100).toFixed(4)}%`;

/** Aster's caps on `markets`, as this env approves them: "0.07% spot, 0.045% perps". */
const asterFeePercent = (markets: readonly AsterMarket[]) =>
  (['spot', 'perps'] as const)
    .filter((m) => markets.includes(m))
    .map((m) => `${fractionToPercent(asterBuilderMaxFeeRate(m))} ${m}`)
    .join(', ');

const asterTooltip = (markets: readonly AsterMarket[]) =>
  `On the free plan Gainium is paid through an Aster builder fee on each order (${asterFeePercent(
    markets
  )}). Your wallet's approval no longer covers it, so Aster refuses these connections' orders. ${
    markets.length > 1
      ? 'Two signatures approve both markets again'
      : 'One signature approves it again'
  }; nothing is transferred, and your bots resume on their own.`;

/**
 * Re-approve Gainium's Hyperliquid builder fee after the wallet revoked or
 * lowered it. Mounted once in the layout and opened through
 * `useHyperliquidBuilderFeeStore`. The connected wallet must be the
 * connection's own wallet, checked before asking for a signature.
 */
export const HyperliquidBuilderFeeDialog: React.FC = () => {
  const targetUuid = useHyperliquidBuilderFeeStore((s) => s.targetUuid);
  const close = useHyperliquidBuilderFeeStore((s) => s.close);
  const exchanges = useExchangesStore((s) => s.exchanges);
  const addOrUpdateExchange = useExchangesStore((s) => s.addOrUpdateExchange);
  const target = targetUuid ? (exchanges[targetUuid] ?? null) : null;
  const web3Wallet = useWeb3Wallet();

  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string | null>(null);
  const [wallets, setWallets] = useState<WalletProvider[]>([]);
  const [selectorOpen, setSelectorOpen] = useState(false);

  const venue = agentVenueOf(target?.provider) ?? 'hyperliquid';
  const venueName = agentVenueName(venue);

  // Every free-plan leg of the same wallet on the same venue: one approval
  // covers them all.
  const legs = useMemo(() => {
    if (!target) return [];
    const w = `${target.key ?? ''}`.trim().toLowerCase();
    return Object.values(exchanges).filter(
      (e) =>
        agentVenueOf(e.provider) === venue &&
        !!e.affiliate &&
        `${e.key ?? ''}`.trim().toLowerCase() === w
    );
  }, [target, exchanges, venue]);

  // Aster: re-approve every market the wallet's legs trade (both when it
  // has both legs), perps first.
  const asterMarkets = useMemo<AsterMarket[]>(() => {
    const m: AsterMarket[] = [];
    if (legs.some((l) => l.provider === ExchangeEnum.asterUsdm)) m.push('perps');
    if (legs.some((l) => l.provider === ExchangeEnum.aster)) m.push('spot');
    return m.length ? m : ['perps', 'spot'];
  }, [legs]);
  const neededPercent =
    venue === 'aster'
      ? asterFeePercent(asterMarkets)
      : HYPERLIQUID_BUILDER_MAX_FEE_RATE;


  const handleClose = () => {
    if (stage === 'connecting' || stage === 'signing' || stage === 'checking') {
      return;
    }
    setStage('idle');
    setError(null);
    close();
  };

  const recheck = useCallback(async () => {
    const endpoint =
      import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
    const tokens = useAuthStore.getState().tokens;
    const service = createExchangeService(
      endpoint,
      tokens?.accessToken,
      false
    );
    const rows = await service.recheckBuilderFee();
    for (const r of rows) {
      const e = useExchangesStore.getState().exchanges[r.uuid];
      if (e) addOrUpdateExchange({ ...e, builderFee: r.builderFee ?? null });
    }
    return rows;
  }, [addOrUpdateExchange]);

  const run = useCallback(
    async (provider?: WalletProvider) => {
      if (!target) return;
      setError(null);
      setStage('connecting');
      try {
        const w = await web3Wallet.connectWallet(provider);
        if (!w?.signer || !w.account || !w.selectedWalletProvider) {
          throw new Error('Could not connect to your wallet.');
        }
        if (w.account.toLowerCase() !== target.key.trim().toLowerCase()) {
          throw new Error(
            `Connected wallet ${shortAddress(w.account)} is not this connection's wallet ${shortAddress(target.key)}.`
          );
        }
        if (venue === 'aster') {
          // Signed on the wallet's current chain; no network switch. Both
          // markets are re-approved: one wallet, one builder, two caps.
          setStage('signing');
          const approved = await approveAsterBuilders(
            w.selectedWalletProvider,
            w.account,
            { markets: asterMarkets }
          );
          if (!approved.success) throw new Error(approved.details);
        } else {
          const signer = await signerOnArbitrum(w.selectedWalletProvider);
          setStage('signing');
          const approved = await approveHyperliquidBuilderFee(signer);
          if (!approved.success) {
            throw new Error(approved.details || approved.error);
          }
        }
        setStage('checking');
        try {
          await recheck();
        } catch (e) {
          // The approval is signed; the next scheduled re-check picks it up.
          logger.error('Builder fee re-check failed', e);
        }
        setStage('done');
        toast.success('Builder fee approved');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStage('error');
      }
    },
    [target, web3Wallet, recheck, venue, asterMarkets]
  );

  const start = () => {
    const detected = web3Wallet.detectWallets();
    setWallets(detected);
    if (detected.length === 1) {
      void run(detected[0]);
    } else if (detected.length > 1) {
      setSelectorOpen(true);
    } else {
      setError('No Web3 wallet detected.');
      setStage('error');
    }
  };

  if (!target) return null;

  const fee = target.builderFee;
  const busy =
    stage === 'connecting' || stage === 'signing' || stage === 'checking';
  const stageLabel =
    stage === 'connecting'
      ? 'Connecting wallet…'
      : stage === 'signing'
        ? 'Confirm in your wallet…'
        : 'Checking…';

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && handleClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Approve {venueName} builder fee
              <Tooltip tooltip={venue === 'aster' ? asterTooltip(asterMarkets) : TOOLTIP}>
                <Info className="w-4 h-4 text-muted-foreground" />
              </Tooltip>
            </DialogTitle>
          </DialogHeader>

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Wallet</dt>
            <dd className="font-mono">{shortAddress(target.key)}</dd>
            {stage !== 'done' && typeof fee?.approved === 'number' && (
              <>
                <dt className="text-muted-foreground">Approved</dt>
                <dd
                  className={
                    fee.state === 'low' ? 'text-destructive' : undefined
                  }
                >
                  {builderFeePercent(fee.approved)}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">
              {stage === 'done' ? 'Approved' : 'Needed'}
            </dt>
            <dd className={stage === 'done' ? 'text-success' : undefined}>
              {neededPercent}
            </dd>
            <dt className="text-muted-foreground">
              {legs.length > 1 ? 'Connections' : 'Connection'}
            </dt>
            <dd>
              <ul className="space-y-1">
                {legs.map((l) => (
                  <li key={l.uuid} className="flex items-center gap-1.5">
                    {stage === 'done' && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                    )}
                    <span>{l.name}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </dl>

          {error && stage === 'error' && (
            <InlineError message={web3Wallet.error || error} />
          )}

          <DialogFooter>
            {stage === 'done' ? (
              <Button onClick={handleClose}>Close</Button>
            ) : (
              <>
                <Button variant="outline" onClick={handleClose} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={start} disabled={busy}>
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {stageLabel}
                    </>
                  ) : (
                    <>
                      <Wallet className="w-4 h-4 mr-2" />
                      {stage === 'error' ? 'Try again' : 'Approve builder fee'}
                    </>
                  )}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <WalletSelectorDialog
        open={selectorOpen}
        onClose={() => setSelectorOpen(false)}
        onSelectWallet={(w) => void run(w)}
        wallets={wallets}
      />
    </>
  );
};

export default HyperliquidBuilderFeeDialog;
