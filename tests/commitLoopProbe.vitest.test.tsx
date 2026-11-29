// The probe must be evaluated before react-dom so React injects into its hook.
import {
  BURST_THRESHOLD,
  describeCommit,
  getCommitLoopReport,
  resetCommitLoopProbeForTest,
  type CommitLoopReport,
  type ProbeFiber,
} from '@/lib/commitLoopProbe';
import React, { Component, memo, useLayoutEffect, useState } from 'react';
import { describe, test, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { buildCrashMeta } from '@/lib/crashBreadcrumbs';

// React #185 reports name the setState that happened to be the 51st nested
// update, never the component whose re-render feeds the loop, and V8's default
// 10-frame stack stops before the commit. The probe has to (a) raise the frame
// limit, (b) be injected by React, and (c) name the loop's driver — the
// component that renders while no ancestor does — in the crash meta.

afterEach(() => cleanup());
beforeEach(() => resetCommitLoopProbeForTest());

class Boundary extends Component<
  { children: React.ReactNode; onError: (e: Error) => void },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Leaf() {
  return <span>leaf</span>;
}

// Updates its own state in every layout effect: an unbounded nested-update run.
function Driver() {
  const [n, setN] = useState(0);
  // Deliberately unbounded: this is the loop under test.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    setN(n + 1);
  });
  return (
    <div>
      <Leaf />
    </div>
  );
}

const Steady = memo(function Steady() {
  return <Driver />;
});

function App() {
  return (
    <section>
      <Steady />
    </section>
  );
}

describe('commitLoopProbe', () => {
  test('raises the V8 stack frame limit so a #185 stack reaches the commit', () => {
    expect((Error as unknown as { stackTraceLimit: number }).stackTraceLimit).toBeGreaterThanOrEqual(50);
  });

  test('names the component driving a runaway commit loop in the crash meta', () => {
    let caught: Error | undefined;
    const origError = console.error;
    console.error = () => {};
    try {
      render(
        <Boundary onError={(e) => (caught = e)}>
          <App />
        </Boundary>
      );
    } finally {
      console.error = origError;
    }
    expect(caught?.message).toMatch(/Maximum update depth|#185/);

    const meta = buildCrashMeta();
    const report = meta['commitLoop'] as CommitLoopReport & { probe: string };
    expect(report.probe).toBe('active');
    expect(report.commits).toBeGreaterThanOrEqual(BURST_THRESHOLD);
    expect(report.samples.length).toBeGreaterThan(0);
    for (const s of report.samples) {
      expect(s.origins).toEqual(['Driver']);
      expect(s.rendered).toContain('Leaf');
      expect(s.rendered).not.toContain('Steady');
      expect(s.rendered).not.toContain('App');
    }
  });

  test('a healthy app records no loop', () => {
    render(<Leaf />);
    expect(getCommitLoopReport()).toEqual({ probe: 'active' });
  });
});

describe('describeCommit', () => {
  const fiber = (
    tag: number,
    name: string | null,
    flags: number,
    child: ProbeFiber | null = null,
    sibling: ProbeFiber | null = null
  ): ProbeFiber => {
    const type = name ? { [name]: function () {} }[name] : 'div';
    return { tag, type, flags, child, sibling, alternate: null };
  };
  const withPrev = (f: ProbeFiber, prevChild: ProbeFiber | null): ProbeFiber => {
    f.alternate = { ...f, child: prevChild, alternate: null };
    return f;
  };

  test('does not descend into a bailed-out subtree, even with stale flags', () => {
    const staleChild = withPrev(fiber(0, 'Stale', 1), null);
    const bailed = withPrev(fiber(0, 'Bailed', 0, staleChild), staleChild);
    const leaf = withPrev(fiber(0, 'Leaf', 1), null);
    const hostUnderDriver = withPrev(fiber(5, null, 0, leaf), null);
    const driver = withPrev(fiber(0, 'Driver', 1, hostUnderDriver), null);
    const host = withPrev(fiber(5, null, 0, driver, bailed), null);
    const root = withPrev(fiber(3, null, 0, host), null);

    const s = describeCommit(root, 21);
    expect(s.origins).toEqual(['Driver']);
    expect(s.rendered.sort()).toEqual(['Driver', 'Leaf']);
    expect(s.renderedCount).toBe(2);
    expect(s.mounted).toBeUndefined();
  });

  test('reports fresh mounts (a remount loop)', () => {
    const child = fiber(0, 'Remounted', 1);
    const root = withPrev(fiber(3, null, 0, child), null);
    const s = describeCommit(root, 30);
    expect(s.mounted).toEqual(['Remounted']);
    expect(s.origins).toEqual(['Remounted']);
  });
});
