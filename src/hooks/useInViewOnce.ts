import { useEffect, useState } from 'react';

/**
 * True once the element has come within `rootMargin` of the viewport, and
 * stays true after that. Lets a long list of cards hold their per-card
 * requests until the user can actually see them.
 *
 * Returns a callback ref to put on the element (it may mount later than the
 * component) and the flag. Falls back to true where IntersectionObserver is
 * missing.
 */
export function useInViewOnce(
  rootMargin = '300px'
): [(el: Element | null) => void, boolean] {
  const [el, setEl] = useState<Element | null>(null);
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (seen || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, rootMargin, seen]);

  return [setEl, seen];
}
