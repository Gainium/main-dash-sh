import React, { useEffect } from 'react';
import { describe, test, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }));

import { BotPanelLayout } from '@/components/bots/panels';
import { useBotPanelLayoutStore } from '@/stores/botPanelLayoutStore';

// Phone layout of the bot pages: the chart learns the bot's pair only from
// the settings form, and the last mobile tab is remembered per bot type. A
// page reopened straight onto Chart must still mount the form (hidden), or
// the chart falls back to its default pair.

afterEach(() => cleanup());

const FormProbe = ({ onMount }: { onMount: () => void }) => {
  useEffect(() => {
    onMount();
  }, [onMount]);
  return <div data-testid="form-probe">form</div>;
};

const renderLayout = (onMount: () => void) =>
  render(
    <MemoryRouter>
      <BotPanelLayout
        botType="combo-probe"
        mobileFullscreen
        chart={{ content: <div data-testid="chart-probe">chart</div> }}
        form={{ content: <FormProbe onMount={onMount} /> }}
      />
    </MemoryRouter>
  );

describe('BotPanelLayout phone tabs', () => {
  beforeEach(() => {
    useBotPanelLayoutStore
      .getState()
      .setPanelLayout('combo-probe', { mobileActiveTab: 'chart' });
  });

  test('opening on the remembered Chart tab still mounts the settings form', () => {
    const onMount = vi.fn();
    renderLayout(onMount);
    expect(
      screen.getByRole('tab', { name: 'Chart' }).getAttribute('data-state')
    ).toBe('active');
    expect(onMount).toHaveBeenCalledTimes(1);
    const panel = screen.getByTestId('form-probe').closest('[role=tabpanel]');
    expect(panel?.getAttribute('data-state')).toBe('inactive');
    expect(panel?.className).toContain('data-[state=inactive]:hidden');
  });

  test('switching tabs keeps the same form instance', () => {
    const onMount = vi.fn();
    renderLayout(onMount);
    const settings = screen.getByRole('tab', { name: 'Settings' });
    fireEvent.mouseDown(settings);
    fireEvent.click(settings);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chart' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    expect(
      screen.getByRole('tab', { name: 'Settings' }).getAttribute('data-state')
    ).toBe('active');
    expect(onMount).toHaveBeenCalledTimes(1);
  });
});
