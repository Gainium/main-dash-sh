import { create } from 'zustand';

/**
 * Which Hyperliquid connection the builder-fee approval dialog is open for.
 * One dialog is mounted in the layout; chips, the `?builderFee=` deep link and
 * notifications all open it through here.
 */
interface HyperliquidBuilderFeeState {
  targetUuid: string | null;
  open: (uuid: string) => void;
  close: () => void;
}

export const useHyperliquidBuilderFeeStore = create<HyperliquidBuilderFeeState>(
  (set) => ({
    targetUuid: null,
    open: (uuid) => set({ targetUuid: uuid }),
    close: () => set({ targetUuid: null }),
  }),
);
