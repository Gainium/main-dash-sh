import { useEffect, useState } from "react";

/**
 * For a sticky side panel that should always reach the bottom of the page
 * area: returns a ref for the panel, and keeps `--panel-offset` on it at the
 * distance from the top of the scroll area to where the panel's column starts.
 * That distance covers whatever sits above (navbar, banners) and shrinks to 0
 * or below as the page scrolls, so a CSS height based on it fills the rest.
 */
export function usePanelOffset() {
  const [panel, setPanel] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const column = panel?.parentElement;
    const scroller = panel?.closest<HTMLElement>("[data-main-content]");
    if (!panel || !column || !scroller) return undefined;

    const update = () => {
      const offset =
        column.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top;
      panel.style.setProperty("--panel-offset", `${Math.max(0, offset)}px`);
    };
    update();

    scroller.addEventListener("scroll", update, { passive: true });
    // A banner above the page resizes <main> without resizing the window.
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    const main = panel.closest("main");
    if (main) observer.observe(main);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [panel]);

  return setPanel;
}
