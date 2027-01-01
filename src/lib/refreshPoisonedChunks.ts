/**
 * Replaces cached HTML stored under the URL of a code-split chunk.
 *
 * A server that answers a missing chunk with its HTML page, behind a CDN that
 * marks the answer as long-lived, leaves that HTML in the browser cache. The
 * import then fails on every later visit without the server being asked again.
 *
 * Starts at the entry script and follows the file names written in each chunk,
 * because the import error does not say which file is bad: Safari names none,
 * and Chromium names the page even when one of its imports failed.
 */
const CHUNK_REF = /["'`](?:\.\/|assets\/)([\w.-]+\.(?:js|css))["'`]/g;

const isHtml = (res: Response) =>
  (res.headers.get('content-type') ?? '').includes('text/html');

async function visit(url: string, seen: Set<string>, init?: RequestInit) {
  if (seen.has(url)) return;
  seen.add(url);
  try {
    let res = await fetch(url, init);
    if (isHtml(res)) res = await fetch(url, { cache: 'reload' });
    if (!res.ok || isHtml(res) || !url.endsWith('.js')) return;
    const code = await res.text();
    await Promise.all(
      [...code.matchAll(CHUNK_REF)].map(([, file]) =>
        visit(new URL(file, url).href, seen, {
          // Rejects when the browser holds no copy, so nothing is downloaded.
          cache: 'only-if-cached',
          mode: 'same-origin',
        })
      )
    );
  } catch {
    // Not cached, or offline: nothing to replace.
  }
}

let running: Promise<void> | null = null;

/** Never rejects. Calls made while a refresh is running share it. */
export function refreshPoisonedChunks(): Promise<void> {
  const entry = document.querySelector<HTMLScriptElement>(
    'script[type="module"][src]'
  )?.src;
  if (!entry) return Promise.resolve();
  return (running ??= visit(entry, new Set()).finally(() => {
    running = null;
  }));
}
