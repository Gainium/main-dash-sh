/**
 * A bot surface that shows the bot (the detail drawer) passes `onDeleted` to
 * the shared action runner and closes itself there, so it does not stay open
 * on a bot that is gone. `onDeleted` fires once the delete succeeded: when the
 * success modal is dismissed, or right away without that modal. A failed
 * delete never fires it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

const state = vi.hoisted(() => ({ fail: false, deletes: 0 }));

vi.mock('../src/hooks/useBotMutations', () => {
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: async () => {
      state.deletes += 1;
      if (state.fail) throw new Error('nope');
    },
    isPending: false,
  });
  return {
    useBotStatusToggle: mutation,
    useBotRestart: mutation,
    useBotDelete: mutation,
    useBotArchive: mutation,
  };
});

vi.mock('../src/hooks/usePaperContext', () => ({
  usePaperContext: () => ({ setLiveTrading: vi.fn() }),
}));

import { useBotActions } from '../src/hooks/useBotActions';
import { toBotRef } from '../src/features/bots/actions/botRef';

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(MemoryRouter, null, children);

const ref = toBotRef(
  {
    _id: 'dca-1',
    status: 'closed',
    settings: { name: 'DCA one' },
    dealsInBot: { active: 0 },
  } as never,
  'dca'
);

afterEach(() => {
  state.fail = false;
  state.deletes = 0;
});

describe('useBotActions onDeleted', () => {
  it('fires after the delete success modal is dismissed', async () => {
    const onDeleted = vi.fn();
    const { result } = renderHook(() => useBotActions(ref, { onDeleted }), {
      wrapper,
    });
    await act(async () => {
      await result.current.modalProps.onConfirmDelete();
    });
    expect(state.deletes).toBe(1);
    expect(result.current.modalProps.successModalOpen).toBe(true);
    expect(onDeleted).not.toHaveBeenCalled();
    act(() => result.current.modalProps.onSuccessModalOpenChange(false));
    expect(onDeleted).toHaveBeenCalledTimes(1);
    // Closing the modal again does not fire it twice.
    act(() => result.current.modalProps.onSuccessModalOpenChange(false));
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('fires at once without the success modal', async () => {
    const onDeleted = vi.fn();
    const { result } = renderHook(
      () => useBotActions(ref, { onDeleted, showSuccessModal: false }),
      { wrapper }
    );
    await act(async () => {
      await result.current.modalProps.onConfirmDelete();
    });
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('does not fire when the delete fails', async () => {
    state.fail = true;
    const onDeleted = vi.fn();
    const { result } = renderHook(() => useBotActions(ref, { onDeleted }), {
      wrapper,
    });
    await act(async () => {
      await result.current.modalProps.onConfirmDelete();
    });
    act(() => result.current.modalProps.onSuccessModalOpenChange(false));
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
