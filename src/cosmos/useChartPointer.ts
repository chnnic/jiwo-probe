// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

/**
 * Decides whether a floating bar-strip tooltip should open below the strip
 * to avoid colliding with a sticky top header or controls directly above it.
 */
export function useBarTipBelow(
  wrapRef: RefObject<HTMLElement | null>,
  active: boolean,
  preferBelow = false,
  trackKey?: string | number | null,
): boolean {
  const [below, setBelow] = useState(preferBelow);

  useLayoutEffect(() => {
    if (!active) return;
    if (preferBelow) {
      setBelow(true);
      return;
    }
    const sync = () => {
      const el = wrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const header = document.querySelector<HTMLElement>(".aura-header:not(.is-scroll)");
      const topEdge = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
      const spaceAbove = rect.top - topEdge;
      const spaceBelow = window.innerHeight - rect.bottom;
      // Flip below when top space cannot cleanly fit a 2-line tooltip (~76px) + gap
      setBelow(spaceAbove < 82 && spaceBelow > spaceAbove);
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [wrapRef, active, preferBelow, trackKey]);

  return preferBelow || below;
}

/** Shared mouse hover and persistent touch selection for sample plots and history buckets. */
export function useChartPointer(
  count: number,
  placement: "point" | "bucket",
  selectionKey?: string,
  xFractions?: number[],
) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; axis: "x" | "y" | null } | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const selected = index !== null && index < count ? index : null;

  useLayoutEffect(() => {
    gesture.current = null;
    setIndex(null);
  }, [selectionKey]);

  const active = selected !== null;
  useEffect(() => {
    if (!active) return;
    let outsideTouch: { id: number; x: number; y: number } | null = null;
    const onDocDown = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (ref.current?.contains(event.target) || event.target.closest(".cw-bar-tip")) return;
      if (event.pointerType === "mouse") {
        setIndex(null);
      } else {
        // For touch, wait until pointerup without drag so vertical page scrolling doesn't wipe selection.
        outsideTouch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    };
    const onDocUp = (event: globalThis.PointerEvent) => {
      if (!outsideTouch || outsideTouch.id !== event.pointerId) return;
      const moved = Math.hypot(event.clientX - outsideTouch.x, event.clientY - outsideTouch.y);
      outsideTouch = null;
      if (moved < 8) setIndex(null);
    };
    const onDocCancel = (event: globalThis.PointerEvent) => {
      if (outsideTouch && outsideTouch.id === event.pointerId) outsideTouch = null;
    };
    document.addEventListener("pointerdown", onDocDown, true);
    document.addEventListener("pointerup", onDocUp, true);
    document.addEventListener("pointercancel", onDocCancel, true);
    return () => {
      document.removeEventListener("pointerdown", onDocDown, true);
      document.removeEventListener("pointerup", onDocUp, true);
      document.removeEventListener("pointercancel", onDocCancel, true);
    };
  }, [active]);

  function select(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (!count || !box.width) return;
    const fraction = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
    if (xFractions && xFractions.length === count) {
      let best = 0;
      let bestDist = Math.abs(xFractions[0] - fraction);
      for (let i = 1; i < count; i++) {
        const d = Math.abs(xFractions[i] - fraction);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      setIndex(best);
      return;
    }
    setIndex(placement === "bucket"
      ? Math.min(count - 1, Math.floor(fraction * count))
      : Math.round(fraction * (count - 1)));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.pointerType === "mouse") return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null };
  }

  function track(e: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== e.pointerId) return null;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (start.axis === null && Math.max(dx, dy) >= 6) start.axis = dx > dy ? "x" : "y";
    return start;
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" || track(e)?.axis === "x") select(e);
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const start = track(e);
    if (!start) return;
    if (start.axis !== "y") select(e);
    gesture.current = null;
  }

  function onPointerCancel() {
    // Browser took over the touch gesture for native page scrolling: keep the previously selected bar active.
    gesture.current = null;
  }

  function onPointerLeave(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse") setIndex(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!count || e.altKey || e.ctrlKey || e.metaKey) return;
    switch (e.key) {
      case "ArrowRight": setIndex((i) => Math.min((i ?? -1) + 1, count - 1)); break;
      case "ArrowLeft": setIndex((i) => Math.max((i ?? count) - 1, 0)); break;
      case "Home": setIndex(0); break;
      case "End": setIndex(count - 1); break;
      case "Escape": setIndex(null); break;
      default: return;
    }
    e.preventDefault();
  }

  return { selected, ref, handlers: { tabIndex: count ? 0 : -1, onKeyDown, onBlur: () => setIndex(null), onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave } };
}
