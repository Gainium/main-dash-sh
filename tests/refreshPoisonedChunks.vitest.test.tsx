/**
 * Runner: Vitest (jsdom), from the parent:
 *   NODE_ENV=development npx vitest run core/tests/refreshPoisonedChunks.vitest.test.tsx
 * Spec 221 §3.3: before the one-time reload, HTML cached under a chunk URL is
 * fetched again from the server.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  __resetChunkReloadForTests,
  reloadOnceForStaleChunk,
} from '../src/lib/lazyPage';

const BASE = 'https://app.example/assets/';
const js = (code: string) =>
  new Response(code, { headers: { 'content-type': 'text/javascript' } });
const html = () =>
  new Response('<!doctype html>', {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

/** What the browser holds, and what the server would answer now. */
let cached: Record<string, () => Response>;
let server: Record<string, () => Response>;
let refetched: string[];
let reload: ReturnType<typeof vi.fn>;

beforeEach(() => {
  sessionStorage.clear();
  __resetChunkReloadForTests();
  document.head.innerHTML = `<script type="module" src="${BASE}index-1.js"></script>`;
  refetched = [];
  cached = {
    'index-1.js': () =>
      js(
        'm.f=["assets/Page-1.js","assets/Page-1.css"];()=>import("./Page-1.js");()=>import("./Other-1.js")'
      ),
    'Page-1.js': () => js('import{a}from"./Nested-1.js"'),
  };
  server = {};
  reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const file = url.slice(BASE.length);
    if (init?.cache === 'reload') {
      refetched.push(file);
      return server[file]?.() ?? new Response(null, { status: 404 });
    }
    if (!cached[file]) throw new TypeError('not cached');
    return cached[file]();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.head.innerHTML = '';
});

it('refetches a poisoned page chunk, then a poisoned import inside it, then reloads', async () => {
  cached['Page-1.js'] = html;
  cached['Nested-1.js'] = html;
  server['Page-1.js'] = () => js('import{a}from"./Nested-1.js"');
  expect(reloadOnceForStaleChunk()).toBe(true);
  expect(reload).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(refetched).toEqual(['Page-1.js', 'Nested-1.js']);
});

it('refetches a poisoned stylesheet, and leaves healthy and uncached files alone', async () => {
  cached['Page-1.css'] = html;
  reloadOnceForStaleChunk();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(refetched).toEqual(['Page-1.css']);
});

it('still repairs the cache when the loop guard refuses the reload', async () => {
  sessionStorage.setItem('gainium:chunk-reload-at', String(Date.now()));
  cached['Nested-1.js'] = html;
  expect(reloadOnceForStaleChunk()).toBe(false);
  await vi.waitFor(() => expect(refetched).toEqual(['Nested-1.js']));
  expect(reload).not.toHaveBeenCalled();
});

it('reloads anyway when the refresh hangs', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  reloadOnceForStaleChunk();
  await vi.advanceTimersByTimeAsync(4_900);
  expect(reload).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(reload).toHaveBeenCalledTimes(1);
});
