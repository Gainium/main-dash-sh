import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShortcutPriority,
  useKeyboardShortcuts,
} from '@/hooks/useKeyboardShortcutManager';
import { toast } from '@/lib/toast';
import logger from '@/lib/loggerInstance';
import { useDealStore } from '@/stores/live/dealStore';
import {
  adjacentDeal,
  dealPosition,
  hasMorePages,
  loadAdjacentPage,
  type DealNavItem,
  type DealNavList,
} from './dealNavigation';

const heldDeal = (deal: DealNavItem) =>
  deal.botId
    ? useDealStore.getState().deals[deal.botId]?.[deal.id]
    : undefined;

const ENDED_STATUSES = ['closed', 'canceled'];

/** A modal or menu above the details owns the keyboard. */
const overlayOpen = (): boolean =>
  document.querySelector('[role="menu"], [role="alertdialog"]') !== null ||
  document.querySelectorAll('[role="dialog"]').length > 1;

export interface DealNavigation<T extends DealNavItem> {
  deals: T[];
  currentId: string;
  position: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  /** A form for the current deal is open: stepping away would discard it. */
  blocked: boolean;
  loading: boolean;
  isGone: (deal: T) => boolean;
  prev: () => void;
  next: () => void;
  goTo: (deal: T) => void;
}

/**
 * Stepping through the list a deal's details were opened from. Null when the
 * deal was opened without a list, or the list holds only that deal.
 */
export function useDealNavigation<T extends DealNavItem>({
  list,
  onListChange,
  currentId,
  blocked,
  hasEnded,
  onGoTo,
}: {
  list: DealNavList<T> | null;
  onListChange: (list: DealNavList<T>) => void;
  /** Empty while the details are not on screen. */
  currentId: string;
  blocked: boolean;
  /** For lists whose deals the live store does not hold (hedge bots). */
  hasEnded?: (deal: T) => boolean;
  onGoTo: (deal: T) => void;
}): DealNavigation<T> | null {
  const [loading, setLoading] = useState(false);
  const position = list && currentId ? dealPosition(list, currentId) : 0;
  const detailsOpen = !!currentId;
  const enabled = position > 0 && (list?.total ?? 0) > 1;

  // Open deals the live store held at some point since the list was frozen.
  // One it no longer holds, or holds as ended, closed meanwhile: its row is out of date and must
  // not be offered as an open deal. A deal it never held proves nothing.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const d of list?.deals ?? []) if (heldDeal(d)) seen.current.add(d.id);
  }, [list]);
  const isGone = useCallback(
    (deal: T) => {
      if (!deal.active) return false;
      if (hasEnded?.(deal)) return true;
      const held = heldDeal(deal);
      return held
        ? ENDED_STATUSES.includes(String(held.status).toLowerCase())
        : seen.current.has(deal.id);
    },
    [hasEnded]
  );

  // Read at the end of a page load, by which time they may have changed.
  const live = useRef({ currentId, blocked });
  live.current = { currentId, blocked };

  const goTo = useCallback(
    (deal: T) => {
      if (live.current.blocked || deal.id === live.current.currentId) return;
      onGoTo(deal);
    },
    [onGoTo]
  );

  const step = useCallback(
    async (dir: 1 | -1) => {
      if (!enabled || !list || blocked || loading) return;
      const target = adjacentDeal(list, currentId, dir, isGone);
      if (target) {
        goTo(target);
        return;
      }
      if (!hasMorePages(list, dir)) return;
      setLoading(true);
      try {
        const extended = await loadAdjacentPage(list, dir);
        // Back, another deal or a form opened while the page loaded.
        if (live.current.currentId !== currentId) return;
        onListChange(extended);
        const found = adjacentDeal(extended, currentId, dir, isGone);
        if (found) goTo(found);
      } catch (error) {
        logger.error('[useDealNavigation] Page load failed', error);
        toast.error('Could not load more deals');
      } finally {
        setLoading(false);
      }
    },
    [enabled, list, blocked, loading, currentId, isGone, goTo, onListChange]
  );
  const prev = useCallback(() => void step(-1), [step]);
  const next = useCallback(() => void step(1), [step]);

  // J / K. Registered above the global shortcuts for as long as the details
  // are open, also with nowhere to go or when a step is refused: J is the Journal shortcut, and
  // letting it through would leave the page with a form half filled in.
  const shortcuts = useMemo(
    () =>
      detailsOpen
        ? ([
            ['j', next, 'Next deal'],
            ['k', prev, 'Previous deal'],
          ] as const).map(([key, run, description]) => ({
            key,
            modifiers: {},
            callback: () => {
              if (!overlayOpen()) run();
            },
            priority: ShortcutPriority.GLOBAL + 1,
            enabled: true,
            description,
          }))
        : [],
    [detailsOpen, next, prev]
  );
  useKeyboardShortcuts(shortcuts, 'deal-navigation');

  if (!enabled || !list) return null;
  return {
    deals: list.deals,
    currentId,
    position,
    total: list.total,
    hasPrev:
      !!adjacentDeal(list, currentId, -1, isGone) || hasMorePages(list, -1),
    hasNext:
      !!adjacentDeal(list, currentId, 1, isGone) || hasMorePages(list, 1),
    blocked,
    loading,
    isGone,
    prev,
    next,
    goTo,
  };
}
