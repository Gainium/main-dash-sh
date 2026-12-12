import { useCallback, useLayoutEffect, useState } from 'react';

/**
 * Width of an element, kept current with a ResizeObserver, for grids that
 * need their own pixel width (react-grid-layout's `width` prop).
 *
 * Use this in place of react-grid-layout's `WidthProvider`. That wrapper
 * starts observing the node it finds at mount and never looks again; when
 * React later replaces the grid's element, it keeps watching the detached one
 * and the grid stays at its default 1280 px. On a phone that picks the desktop
 * breakpoint, so every widget keeps its desktop width (side by side, squeezed)
 * until the window happens to be resized.
 *
 * Here the ref is a callback ref: whichever element is current is the one
 * measured. The first measure runs in a layout effect, before paint, so the
 * grid never shows a frame at the wrong width.
 *
 * @returns [ref, width]. Attach `ref` to the box the grid fills; `width` is in
 *   CSS pixels and starts at the window width until the box is measured.
 */
export function useObservedWidth(): [
  (node: HTMLElement | null) => void,
  number,
] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );

  useLayoutEffect(() => {
    if (!node) return;
    setWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  const ref = useCallback((next: HTMLElement | null) => setNode(next), []);
  return [ref, width];
}

export default useObservedWidth;
