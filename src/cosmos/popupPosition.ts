// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
import { useLayoutEffect, useRef } from "react";

/** Position an absolutely positioned menu against its anchor, inside the visible viewport. */
export function usePopupPosition(
  open: boolean,
  gap: number,
  placement: "auto" | "below" = "auto",
  align: "start" | "end" = "end",
) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    const anchor = panel?.offsetParent;
    if (!open || !panel || !(anchor instanceof HTMLElement)) return;

    const viewport = window.visualViewport;
    const header = document.querySelector<HTMLElement>(".aura-header");
    const coveringHeader = header && !header.contains(anchor) ? header : null;
    const position = (opening: boolean) => {
      const edge = 8;
      const left = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const top = Math.max(viewportTop, coveringHeader?.getBoundingClientRect().bottom ?? viewportTop);
      const width = viewport?.width ?? document.documentElement.clientWidth;
      const height = viewport?.height ?? document.documentElement.clientHeight;
      const rect = anchor.getBoundingClientRect();
      panel.style.setProperty("--popup-available-width", `${Math.max(0, width - edge * 2)}px`);
      const desiredLeft = align === "start" ? rect.left : rect.right - panel.offsetWidth;
      const x = Math.max(left + edge, Math.min(desiredLeft, left + width - edge - panel.offsetWidth));
      panel.style.left = `${x - rect.left - anchor.clientLeft}px`;
      const below = viewportTop + height - edge - rect.bottom - gap;
      const above = rect.top - top - edge - gap;
      const contentHeight = panel.scrollHeight + 2;
      const flip = placement === "auto" && below < contentHeight && above > below;
      const minimumHeight = placement === "below" ? Math.min(96, contentHeight) : 0;
      panel.style.top = flip ? "auto" : `calc(100% + ${gap}px)`;
      panel.style.bottom = flip ? `calc(100% + ${gap}px)` : "auto";
      panel.style.maxHeight = `${Math.max(minimumHeight, flip ? above : below)}px`;

      if (opening && placement === "below" && below < minimumHeight) {
        // Reveal the start of the menu while keeping the trigger below the sticky header.
        const reveal = Math.min(minimumHeight - below, above + gap);
        if (reveal > 0) window.scrollBy({ top: Math.ceil(reveal), behavior: "instant" });
      }
    };

    position(true);
    const sync = () => position(false);
    const observer = new ResizeObserver(sync);
    observer.observe(anchor);
    observer.observe(panel);
    if (coveringHeader) observer.observe(coveringHeader);
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    viewport?.addEventListener("resize", sync);
    viewport?.addEventListener("scroll", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      viewport?.removeEventListener("resize", sync);
      viewport?.removeEventListener("scroll", sync);
    };
  }, [open, gap, placement, align]);
  return ref;
}
