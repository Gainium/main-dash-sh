/**
 * Commit-loop probe — names the component that drives a React #185 loop.
 *
 * React's "Maximum update depth exceeded" (minified #185) is thrown when one
 * synchronous run commits more than 50 nested updates. The Error is created in
 * whichever setState happened to be the 51st, so the stored report names the
 * VICTIM (on the Smart Terminal: Radix Select's `setTrigger` ref callback) and
 * never the component whose re-render keeps feeding the loop. Two blind spots
 * made every report of that crash unactionable:
 *
 * 1. V8 keeps only 10 stack frames, so `error.stack` stopped inside Radix's
 *    `setRef` and never reached the commit, or the event / effect that started
 *    the run. Raised here, at the very first module the entry evaluates, so it
 *    applies to the Error React creates.
 * 2. Nothing recorded WHICH components re-rendered in the runaway commits. This
 *    module installs (or, if one exists, wraps) the React DevTools global hook
 *    before react-dom loads. React — production builds included — calls
 *    `onCommitFiberRoot` once per commit. Idle cost is a counter; only when one
 *    synchronous run reaches BURST_THRESHOLD commits does it walk the committed
 *    tree (the same "did this fiber render" test React DevTools uses) and keep
 *    a few samples of the components that rendered, and of the ORIGINS: those
 *    that rendered while no composite ancestor did, i.e. the update roots.
 *
 * `buildCrashMeta` attaches the latest report as `commitLoop`, so the next
 * production #185 names its driver. Never throws.
 *
 * Must be the FIRST import of every entry (`src/main.tsx`, `core/src/main.tsx`):
 * a hook installed after react-dom evaluated is never injected, and the report
 * then says `probe: "inactive"` rather than silently looking empty.
 */

const STACK_TRACE_LIMIT = 50;
/** React throws #185 at 50 nested commits; a healthy run stays in single digits. */
export const BURST_THRESHOLD = 20;
const MAX_SAMPLES = 3;
const MAX_BURSTS_PER_PAGE = 10;
const MAX_ORIGINS = 8;
const MAX_RENDERED = 12;
const MAX_NAME_LEN = 48;
const MAX_WALK = 5000;

// ReactWorkTags / ReactFiberFlags (stable across React 18–19).
const FUNCTION_COMPONENT = 0;
const CLASS_COMPONENT = 1;
const FORWARD_REF = 11;
const SIMPLE_MEMO_COMPONENT = 15;
const PERFORMED_WORK = 1;

/** The few Fiber fields the walk reads. */
export interface ProbeFiber {
  tag: number;
  type: unknown;
  flags: number;
  child: ProbeFiber | null;
  sibling: ProbeFiber | null;
  alternate: ProbeFiber | null;
}

export interface CommitLoopSample {
  /** Index of this commit within the synchronous run. */
  commit: number;
  /** Rendered components with no rendered composite ancestor — the update roots. */
  origins: string[];
  /** Every distinct composite that rendered (capped). */
  rendered: string[];
  /** Components rendered for the first time in this commit (remount loops). */
  mounted?: string[];
  renderedCount: number;
  truncated?: boolean;
}

export interface CommitLoopReport {
  at: number;
  /** Commits seen in the run so far (React throws past 50). */
  commits: number;
  samples: CommitLoopSample[];
}

type ProbeState = 'active' | 'wrapped' | 'inactive';

let probeState: ProbeState = 'inactive';
let runCommits = 0;
let resetScheduled = false;
let current: CommitLoopReport | null = null;
let latest: CommitLoopReport | null = null;
let bursts = 0;

function componentName(type: unknown): string {
  try {
    if (typeof type === 'function') {
      const fn = type as { displayName?: string; name?: string };
      return fn.displayName || fn.name || 'Anonymous';
    }
    if (type && typeof type === 'object') {
      const t = type as {
        displayName?: string;
        render?: { displayName?: string; name?: string };
        type?: unknown;
      };
      if (t.displayName) return t.displayName;
      if (t.render) return t.render.displayName || t.render.name || 'ForwardRef';
      if (t.type) return componentName(t.type);
    }
  } catch {
    /* noop */
  }
  return 'Anonymous';
}

function isComposite(tag: number): boolean {
  return (
    tag === FUNCTION_COMPONENT ||
    tag === CLASS_COMPONENT ||
    tag === FORWARD_REF ||
    tag === SIMPLE_MEMO_COMPONENT
  );
}

function pushUnique(list: string[], name: string, cap: number): void {
  const n = name.length > MAX_NAME_LEN ? name.slice(0, MAX_NAME_LEN) : name;
  if (list.length < cap && !list.includes(n)) list.push(n);
}

/**
 * Describe one committed tree: which composites rendered in it. Follows React
 * DevTools' rule — descend only where a fiber's child list changed (a subtree
 * React bailed out of keeps the same child objects), and count a composite as
 * rendered when it is new or carries the PerformedWork flag. Pure; exported for
 * the unit test.
 */
export function describeCommit(
  rootFiber: ProbeFiber,
  commit: number
): CommitLoopSample {
  const origins: string[] = [];
  const rendered: string[] = [];
  const mounted: string[] = [];
  let renderedCount = 0;
  let visited = 0;
  let truncated = false;

  const stack: Array<{ fiber: ProbeFiber; ancestorRendered: boolean }> = [];
  for (let f = rootFiber.child; f; f = f.sibling) {
    stack.push({ fiber: f, ancestorRendered: false });
  }
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) break;
    if (++visited > MAX_WALK) {
      truncated = true;
      break;
    }
    const { fiber, ancestorRendered } = entry;
    const prev = fiber.alternate;
    const isNew = prev === null;
    let didRender = false;
    if (isComposite(fiber.tag)) {
      didRender = isNew || (fiber.flags & PERFORMED_WORK) !== 0;
      if (didRender) {
        renderedCount++;
        const name = componentName(fiber.type);
        pushUnique(rendered, name, MAX_RENDERED);
        if (!ancestorRendered) pushUnique(origins, name, MAX_ORIGINS);
        if (isNew) pushUnique(mounted, name, MAX_RENDERED);
      }
    }
    if (isNew || fiber.child !== prev.child) {
      const nextAncestor = ancestorRendered || didRender;
      for (let c = fiber.child; c; c = c.sibling) {
        stack.push({ fiber: c, ancestorRendered: nextAncestor });
      }
    }
  }

  const sample: CommitLoopSample = { commit, origins, rendered, renderedCount };
  if (mounted.length > 0) sample.mounted = mounted;
  if (truncated) sample.truncated = true;
  return sample;
}

/**
 * Per-commit entry point. Exported for the unit test; called by the hook.
 * Never throws.
 */
export function recordCommit(root: { current?: ProbeFiber } | null): void {
  try {
    runCommits++;
    if (!resetScheduled) {
      // Every commit of a nested-update loop happens in one synchronous run, so
      // a macrotask boundary ends the run.
      resetScheduled = true;
      setTimeout(() => {
        resetScheduled = false;
        runCommits = 0;
        current = null;
      }, 0);
    }
    if (runCommits < BURST_THRESHOLD) return;
    if (!current) {
      if (bursts >= MAX_BURSTS_PER_PAGE) return;
      bursts++;
      current = { at: Date.now(), commits: runCommits, samples: [] };
      latest = current;
    }
    current.commits = runCommits;
    if (current.samples.length < MAX_SAMPLES && root?.current) {
      current.samples.push(describeCommit(root.current, runCommits));
    }
  } catch {
    /* a probe bug must never break a commit */
  }
}

/** The newest runaway-commit report this page load, if any. Never throws. */
export function getCommitLoopReport():
  | (CommitLoopReport & { probe: ProbeState })
  | { probe: ProbeState } {
  try {
    if (!latest) return { probe: probeState };
    return { probe: probeState, ...latest, samples: latest.samples.slice() };
  } catch {
    return { probe: probeState };
  }
}

/** Test-only: forget all recorded state. */
export function resetCommitLoopProbeForTest(): void {
  runCommits = 0;
  current = null;
  latest = null;
  bursts = 0;
}

type DevtoolsHook = {
  onCommitFiberRoot?: (...args: unknown[]) => unknown;
  __gainiumCommitProbe?: boolean;
  [key: string]: unknown;
};

function installHook(): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevtoolsHook };
  const existing = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (existing) {
    // The DevTools extension or react-refresh got here first: wrap, never
    // replace, the same way react-refresh wraps it.
    if (existing.__gainiumCommitProbe) return;
    const orig = existing.onCommitFiberRoot;
    if (typeof orig !== 'function') return;
    existing.onCommitFiberRoot = function (
      this: unknown,
      ...args: unknown[]
    ) {
      recordCommit(args[1] as { current?: ProbeFiber });
      return orig.apply(this, args);
    };
    existing.__gainiumCommitProbe = true;
    probeState = 'wrapped';
    return;
  }
  let nextId = 0;
  w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    __gainiumCommitProbe: true,
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject() {
      probeState = 'active';
      return ++nextId;
    },
    onCommitFiberRoot(_id: unknown, root: unknown) {
      recordCommit(root as { current?: ProbeFiber });
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
}

try {
  const E = Error as unknown as { stackTraceLimit?: number };
  if (typeof E.stackTraceLimit === 'number' && E.stackTraceLimit < STACK_TRACE_LIMIT) {
    E.stackTraceLimit = STACK_TRACE_LIMIT;
  }
} catch {
  /* noop */
}
try {
  installHook();
} catch {
  /* noop */
}
