/**
 * Runner: Vitest (jsdom) —
 * `NODE_ENV=development npx vitest run core/tests/useObservedWidth.vitest.test.tsx`
 * (from the parent repo).
 *
 * The dashboard grid takes its width from useObservedWidth. react-grid-layout's
 * WidthProvider watched only the element it saw at mount; once React replaced
 * that element the grid stayed at its 1280 px default, and a phone got the
 * desktop layout. The hook must measure the element that is current, on mount
 * and after the element is replaced.
 */
import React from 'react';
import { describe, expect, test, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useObservedWidth } from '@/hooks/useObservedWidth';

const observers: Array<{ cb: ResizeObserverCallback; nodes: Element[] }> = [];
beforeEach(() => {
  observers.length = 0;
  (globalThis as Record<string, unknown>).ResizeObserver = class {
    entry: { cb: ResizeObserverCallback; nodes: Element[] };
    constructor(cb: ResizeObserverCallback) {
      this.entry = { cb, nodes: [] };
      observers.push(this.entry);
    }
    observe(node: Element) {
      this.entry.nodes.push(node);
    }
    unobserve() {}
    disconnect() {
      this.entry.nodes = [];
    }
  };
});
afterEach(() => cleanup());

const widthOf = (px: number) => () =>
  ({ width: px, height: 0, top: 0, left: 0, right: px, bottom: 0 }) as DOMRect;

function Probe({ k, onWidth }: { k: string; onWidth: (w: number) => void }) {
  const [ref, width] = useObservedWidth();
  onWidth(width);
  return (
    <div
      key={k}
      data-k={k}
      ref={(node) => {
        if (node) node.getBoundingClientRect = widthOf(k === 'a' ? 366 : 375);
        ref(node);
      }}
    />
  );
}

describe('useObservedWidth', () => {
  test('measures the element on mount, before any resize', () => {
    let seen = 0;
    render(<Probe k="a" onWidth={(w) => (seen = w)} />);
    expect(seen).toBe(366);
  });

  test('follows a replaced element and its later resizes', () => {
    let seen = 0;
    const { rerender, container } = render(
      <Probe k="a" onWidth={(w) => (seen = w)} />
    );
    rerender(<Probe k="b" onWidth={(w) => (seen = w)} />);
    expect(seen).toBe(375);

    const current = container.querySelector('[data-k="b"]') as Element;
    const live = observers.find((o) => o.nodes.includes(current));
    expect(live).toBeDefined();
    act(() => {
      live?.cb(
        [{ contentRect: { width: 400 } } as ResizeObserverEntry],
        {} as ResizeObserver
      );
    });
    expect(seen).toBe(400);
  });
});
