// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md). The hover time is formatted locally instead of by the DStatus SDK.
import { reduceMotion } from "./cosmos-settings";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChartPoint } from "./ChartPoint";
import { useChartPointer } from "./useChartPointer";
import { LINE_COLORS } from "./seriesPalette";
import {
  buildScrollingSpline,
  buildSmoothSeries,
  invertNormalizedY,
  normalizeY,
  type SplineResult,
} from "./spline";

interface ChartSeriesItem {
  id?: string;
  label: string;
  color: string;
  data: (number | null)[] | null | undefined;
}

interface InteractiveChartProps {
  tooltipLimit?: number;
  series: ChartSeriesItem[];
  timestamps?: number[];
  /** A new time window, measurement or grouping changes the view as a whole. */
  selectionKey?: string;
  /** Empty shows the overview. Editing an existing comparison only affects its changed lines. */
  selectedSeriesIds?: readonly string[];
  /** Keep selection history when the visible lines have no samples. */
  emptyState?: ReactNode;
  revealOnMount?: boolean;
  viewWidth?: number;
  height?: number;
  maxFixed?: number;
  minScale?: number;
  formatVal?: (v: number) => string;
  peakLabel?: string;
  compact?: boolean;
  /** Y-axis power scale exponent (< 1 compresses large spikes so low-end fluctuations stay visible). */
  yExponent?: number;
  /** Position points proportionally by timestamps instead of uniform index spacing. */
  timeScale?: boolean;
  /** Optional horizontal reference lines (e.g. P95 / P99 thresholds). */
  referenceLines?: { value: number; label: string; color: string }[];
}

interface NormalizedSeries extends ChartSeriesItem {
  id: string;
  arr: (number | null)[];
  latest: number | null;
}

interface MorphState {
  initialized: boolean;
  active: boolean;
  durationMs: number;
  slideMode: boolean;
  slideShift: number;
  fromYMax: number;
  targetYMax: number;
  curYMax: number;
  fromYExp: number;
  targetYExp: number;
  curYExp: number;
  fromNormMap: Map<string, (number | null)[]>;
  targetNormMap: Map<string, (number | null)[]>;
  curNormMap: Map<string, (number | null)[]>;
  targetMap: Map<string, (number | null)[]>;
  curMap: Map<string, (number | null)[]>;
  slideCombinedMap: Map<string, (number | null)[]>;
  prevTimestamps: number[];
}

function toNormalizedSeries(
  arr: (number | null)[],
  yMax: number,
  yExp: number,
): (number | null)[] {
  const out = new Array<number | null>(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = isFiniteNum(v) ? normalizeY(v, 0, yMax, yExp) : null;
  }
  return out;
}

function interpScale(from: number, to: number, ease: number): number {
  if (from > 0 && to > 0) {
    const ratio = Math.max(from, to) / Math.min(from, to);
    if (ratio > 3) {
      return from * Math.pow(to / from, ease);
    }
  }
  return from + (to - from) * ease;
}

function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function resampleNullable(src: (number | null)[], targetLen: number): (number | null)[] {
  if (targetLen <= 0) return [];
  if (src.length === 0) return new Array<number | null>(targetLen).fill(null);
  if (src.length === targetLen) return src.slice();
  if (src.length === 1) return new Array<number | null>(targetLen).fill(src[0]);

  const out = new Array<number | null>(targetLen);
  const lastSrc = src.length - 1;
  const denom = Math.max(1, targetLen - 1);
  for (let i = 0; i < targetLen; i++) {
    const pos = (i / denom) * lastSrc;
    const lo = Math.floor(pos);
    const hi = Math.min(lastSrc, lo + 1);
    const frac = pos - lo;
    const a = src[lo];
    const b = src[hi];
    if (isFiniteNum(a) && isFiniteNum(b)) {
      out[i] = a + (b - a) * frac;
    } else {
      out[i] = frac < 0.5 ? a : b;
    }
  }
  return out;
}

function sampleShiftedNullable(
  combined: (number | null)[],
  targetLen: number,
  shiftFrac: number,
): (number | null)[] {
  const out = new Array<number | null>(targetLen);
  const maxIdx = combined.length - 1;
  for (let i = 0; i < targetLen; i++) {
    const pos = Math.max(0, Math.min(maxIdx, i + shiftFrac));
    const lo = Math.floor(pos);
    const hi = Math.min(maxIdx, lo + 1);
    const frac = pos - lo;
    const a = combined[lo];
    const b = combined[hi];
    if (isFiniteNum(a) && isFiniteNum(b)) {
      out[i] = a + (b - a) * frac;
    } else {
      out[i] = frac < 0.5 ? a : b;
    }
  }
  return out;
}

function detectTimeShift(prevT: number[], nextT: number[]): number {
  const n = nextT.length;
  if (n < 4 || prevT.length !== n) return 0;
  for (let shift = 1; shift <= 3 && shift < n - 1; shift++) {
    if (prevT[n - 1] === nextT[n - 1 - shift] && prevT[shift] === nextT[0]) {
      return shift;
    }
  }
  return 0;
}

function sameSeriesValues(
  prevMap: Map<string, (number | null)[]>,
  norm: NormalizedSeries[],
  prevYMax: number,
  nextYMax: number,
  prevYExp: number,
  nextYExp: number,
): boolean {
  if (Math.abs(prevYMax - nextYMax) > 1e-6) return false;
  if (Math.abs(prevYExp - nextYExp) > 1e-6) return false;
  if (prevMap.size !== norm.length) return false;
  const orderedIds = prevMap.keys();
  for (const s of norm) {
    if (orderedIds.next().value !== s.id) return false;
    const prev = prevMap.get(s.id);
    if (!prev || prev.length !== s.arr.length) return false;
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] !== s.arr[i]) return false;
    }
  }
  return true;
}

export const InteractiveChart = memo(function InteractiveChart({
  series,
  tooltipLimit = 0,
  timestamps,
  selectionKey,
  selectedSeriesIds,
  emptyState,
  revealOnMount = false,
  viewWidth = 520,
  height = 132,
  maxFixed,
  minScale = 1,
  formatVal,
  peakLabel = "PEAK",
  compact = false,
  yExponent = 1,
  timeScale = false,
  referenceLines,
}: InteractiveChartProps) {
  const uid = useId().replace(/:/g, "");

  const plotRef = useRef<SVGGElement>(null);
  const focused = Boolean(selectedSeriesIds?.length);
  const previousView = useRef({ selectionKey, focused });
  const hasDrawnData = useRef(false);
  const areaRefs = useRef<(SVGPathElement | null)[]>([]);
  const lineRefs = useRef<(SVGPathElement | null)[]>([]);
  const bloomRefs = useRef<(SVGPathElement | null)[]>([]);
  const endDotRefs = useRef<(SVGSVGElement | null)[]>([]);
  const hoverDotRefs = useRef<(SVGSVGElement | null)[]>([]);
  const yTopRef = useRef<HTMLSpanElement | null>(null);
  const yMidRef = useRef<HTMLSpanElement | null>(null);

  const viewHeight = 124;
  const padTop = 8;
  const padBottom = 6;
  const plotHeight = viewHeight - padTop - padBottom;

  const { norm, truePeak, yMax, pointCount } = useMemo(() => {
    let maxFound: number | null = null;
    let maxLen = timestamps?.length ?? 0;

    const normalized: NormalizedSeries[] = series.map((s, index) => {
      const arr = s.data ?? [];
      if (arr.length > maxLen) maxLen = arr.length;
      let latest: number | null = null;
      for (let i = 0; i < arr.length; i++) {
        const v = arr[i];
        if (isFiniteNum(v)) {
          if (maxFound == null || v > maxFound) maxFound = v;
          latest = v;
        }
      }
      return { ...s, id: s.id ?? String(index), arr, latest };
    });

    const scaleMax =
      maxFixed ?? Math.max(minScale, maxFound != null ? maxFound * 1.12 : minScale);

    return {
      norm: normalized,
      truePeak: maxFound,
      yMax: scaleMax,
      pointCount: maxLen,
    };
  }, [series, timestamps, maxFixed, minScale]);

  // Keep keyed paths and endpoints alive long enough to fade out. A quick
  // re-selection reverses the same layer's opacity transition.
  const seriesIds = JSON.stringify(norm.map((item) => item.id));
  const [retained, setRetained] = useState(norm);
  const entering = useMemo(() => {
    const prevIds = new Set(retained.map((old) => old.id));
    return new Set(norm.filter((item) => !prevIds.has(item.id)).map((item) => item.id));
  }, [norm, retained]);
  const layers = [...norm, ...retained.filter((item) => !norm.some((active) => active.id === item.id))];
  // Selection order can change without changing a line. Keep its visual weight tied to its palette slot.
  const emphasizedId = (selectedSeriesIds ? layers.find((line) => line.color === LINE_COLORS[0]) : layers[0])?.id;
  const drawingLayers = layers.map((line, index) => ({ line, index }));
  if (selectedSeriesIds) {
    // Coincident lines and points should also keep their relative paint order.
    const paletteRank = (color: string) => {
      const rank = LINE_COLORS.indexOf(color);
      return rank >= 0 ? rank : LINE_COLORS.length;
    };
    drawingLayers.sort((a, b) => paletteRank(a.line.color) - paletteRank(b.line.color));
  }

  const xFractions = useMemo(() => {
    if (!timeScale || !timestamps || timestamps.length !== pointCount || pointCount < 2) return undefined;
    const first = timestamps[0];
    const last = timestamps[timestamps.length - 1];
    if (!Number.isFinite(first) || !Number.isFinite(last) || last <= first) return undefined;
    const span = last - first;
    return timestamps.map((t) => Math.max(0, Math.min(1, (t - first) / span)));
  }, [timeScale, timestamps, pointCount]);
  const xFractionsRef = useRef<number[] | undefined>(xFractions);
  xFractionsRef.current = xFractions;

  const pointer = useChartPointer(pointCount, "point", JSON.stringify([selectionKey, selectedSeriesIds]), xFractions);
  const hoverIdx = pointer.selected;
  const hoverIndex = useRef(hoverIdx);
  hoverIndex.current = hoverIdx;

  const fmt = useCallback(
    (v: number | null | undefined) =>
      v == null ? "—" : formatVal ? formatVal(v) : `${Math.round(v)}%`,
    [formatVal],
  );

  const normRef = useRef(norm);
  normRef.current = norm;

  const animRef = useRef<MorphState>({
    initialized: false,
    active: false,
    durationMs: 480,
    slideMode: false,
    slideShift: 0,
    fromYMax: yMax,
    targetYMax: yMax,
    curYMax: yMax,
    fromYExp: yExponent,
    targetYExp: yExponent,
    curYExp: yExponent,
    fromNormMap: new Map(),
    targetNormMap: new Map(),
    curNormMap: new Map(),
    targetMap: new Map(),
    curMap: new Map(),
    slideCombinedMap: new Map(),
    prevTimestamps: [],
  });

  useLayoutEffect(() => {
    const active = normRef.current;
    const ids = new Set(active.map((item) => item.id));
    if (reduceMotion()) {
      setRetained(active);
      return;
    }
    setRetained((last) => [...active, ...last.filter((item) => !ids.has(item.id))]);
    const timer = window.setTimeout(() => {
      setRetained(active);
      const state = animRef.current;
      for (const id of state.curNormMap.keys()) {
        if (!ids.has(id)) {
          state.curMap.delete(id);
          state.curNormMap.delete(id);
        }
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [seriesIds]);

  const paintAtEase = useCallback(
    (ease: number) => {
      const st = animRef.current;
      const curSeries = normRef.current;
      const curY = interpScale(st.fromYMax, st.targetYMax, ease);
      const curExp = st.fromYExp + (st.targetYExp - st.fromYExp) * ease;
      st.curYMax = curY;
      st.curYExp = curExp;

      const topText = fmt(curY);
      if (yTopRef.current && topText !== yTopRef.current.textContent) {
        yTopRef.current.textContent = topText;
      }
      const midText = fmt(invertNormalizedY(0.5, 0, curY, curExp));
      if (yMidRef.current && midText !== yMidRef.current.textContent) {
        yMidRef.current.textContent = midText;
      }

      for (let idx = 0; idx < curSeries.length; idx++) {
        const s = curSeries[idx];
        const targetArr = st.targetMap.get(s.id) ?? s.arr;
        let spline: SplineResult = { line: "", area: "", endPt: null };

        if (targetArr.length > 0) {
          if (st.slideMode && ease < 1) {
            const combined = st.slideCombinedMap.get(s.id);
            if (combined && combined.length === targetArr.length + st.slideShift) {
              const allFinite = combined.every(isFiniteNum);
              const sampled = sampleShiftedNullable(combined, targetArr.length, st.slideShift * ease);
              st.curMap.set(s.id, sampled);
              st.curNormMap.set(s.id, toNormalizedSeries(sampled, curY, curExp));

              if (allFinite && combined.length >= 2) {
                spline = buildScrollingSpline(combined as number[], {
                  width: viewWidth,
                  height: viewHeight,
                  visibleCount: targetArr.length,
                  scrollOffset: st.slideShift * (1 - ease),
                  padTop,
                  padBottom,
                  max: curY,
                  yExponent: curExp,
                });
              } else {
                spline = buildSmoothSeries(sampled, {
                  width: viewWidth,
                  height: viewHeight,
                  padTop,
                  padBottom,
                  min: 0,
                  max: curY,
                  yExponent: curExp,
                  xFractions: xFractionsRef.current,
                });
              }
            }
          } else {
            const targetNorm =
              st.targetNormMap.get(s.id) ??
              toNormalizedSeries(targetArr, st.targetYMax, st.targetYExp);
            const fromNorm = st.fromNormMap.get(s.id);
            let frameNorm: (number | null)[];
            if (ease >= 1 || !fromNorm || fromNorm.length !== targetNorm.length) {
              frameNorm = targetNorm;
            } else {
              frameNorm = new Array<number | null>(targetNorm.length);
              for (let i = 0; i < targetNorm.length; i++) {
                const tv = targetNorm[i];
                const fv = fromNorm[i];
                if (!isFiniteNum(tv)) {
                  frameNorm[i] = null;
                } else if (isFiniteNum(fv)) {
                  frameNorm[i] = fv + (tv - fv) * ease;
                } else {
                  frameNorm[i] = tv;
                }
              }
            }
            st.curNormMap.set(s.id, frameNorm);
            if (ease >= 1) {
              st.curMap.set(s.id, targetArr);
            }
            // Symmetric screen-Y spline interpolation: switching latency <-> loss glides identically both ways
            spline = buildSmoothSeries(frameNorm, {
              width: viewWidth,
              height: viewHeight,
              padTop,
              padBottom,
              min: 0,
              max: 1,
              yExponent: 1,
              xFractions: xFractionsRef.current,
            });
          }
        } else {
          st.curMap.set(s.id, []);
          st.curNormMap.set(s.id, []);
        }

        const areaEl = areaRefs.current[idx];
        if (areaEl) areaEl.setAttribute("d", spline.area);
        const lineEl = lineRefs.current[idx];
        if (lineEl) lineEl.setAttribute("d", spline.line);
        const bloomEl = bloomRefs.current[idx];
        if (bloomEl) bloomEl.setAttribute("d", spline.line);

        const hoverDot = hoverDotRefs.current[idx];
        const sample = hoverIndex.current;
        const hoverValue = sample === null ? null : st.curNormMap.get(s.id)?.[sample];
        if (hoverDot && isFiniteNum(hoverValue)) {
          const y = viewHeight - padBottom - hoverValue * plotHeight;
          hoverDot.setAttribute("y", `${100 * y / viewHeight}%`);
        }
        const dotEl = endDotRefs.current[idx];
        if (dotEl) {
          dotEl.setAttribute("visibility", spline.endPt ? "visible" : "hidden");
          if (spline.endPt) {
            dotEl.setAttribute("x", `${100 * spline.endPt.x / viewWidth}%`);
            dotEl.setAttribute("y", `${100 * spline.endPt.y / viewHeight}%`);
          }
        }
      }
    },
    [fmt, padBottom, padTop, plotHeight, viewHeight, viewWidth],
  );

  const rafRef = useRef<number>(0);

  useLayoutEffect(() => {
    const st = animRef.current;
    const nextT = timestamps ?? [];
    const selectionChanged = previousView.current.selectionKey !== selectionKey || previousView.current.focused !== focused;
    previousView.current = { selectionKey, focused };

    const reducedMotion = reduceMotion();
    if (truePeak !== null && !hasDrawnData.current) {
      hasDrawnData.current = true;
      if (revealOnMount && !reducedMotion) {
        plotRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 220, easing: "ease-out",
        });
      }
    }

    if (
      st.initialized &&
      sameSeriesValues(st.targetMap, norm, st.targetYMax, yMax, st.targetYExp, yExponent)
    ) {
      st.prevTimestamps = nextT;
      return;
    }

    const nextTargetMap = new Map<string, (number | null)[]>();
    const nextTargetNormMap = new Map<string, (number | null)[]>();
    for (const s of norm) {
      const cloned = s.arr.slice();
      nextTargetMap.set(s.id, cloned);
      nextTargetNormMap.set(s.id, toNormalizedSeries(cloned, yMax, yExponent));
    }

    if (!st.initialized || reducedMotion || truePeak === null) {
      cancelAnimationFrame(rafRef.current);
      st.initialized = true;
      st.active = false;
      st.slideMode = false;
      st.slideShift = 0;
      st.fromYMax = yMax;
      st.targetYMax = yMax;
      st.curYMax = yMax;
      st.fromYExp = yExponent;
      st.targetYExp = yExponent;
      st.curYExp = yExponent;
      st.fromNormMap = new Map(nextTargetNormMap);
      st.targetNormMap = nextTargetNormMap;
      st.curNormMap = new Map(nextTargetNormMap);
      st.targetMap = nextTargetMap;
      st.curMap = new Map(nextTargetMap);
      st.slideCombinedMap = new Map();
      st.prevTimestamps = nextT.slice();
      paintAtEase(1);
      return;
    }

    const seriesChanged = st.targetMap.size !== norm.length || norm.some((s) => !st.targetMap.has(s.id));
    const shift = selectionChanged || seriesChanged ? 0 : detectTimeShift(st.prevTimestamps, nextT);
    const sameExp = Math.abs(st.curYExp - yExponent) < 1e-6;
    const canSlide =
      sameExp && (!st.active || st.slideMode) &&
      shift > 0 &&
      norm.length > 0 &&
      norm.every((s) => {
        const cur = st.curMap.get(s.id);
        return cur != null && cur.length === s.arr.length;
      });

    st.fromYMax = st.curYMax;
    st.targetYMax = yMax;
    st.fromYExp = st.curYExp;
    st.targetYExp = yExponent;
    st.targetMap = nextTargetMap;
    st.targetNormMap = nextTargetNormMap;
    st.prevTimestamps = nextT.slice();

    if (canSlide) {
      st.slideMode = true;
      st.slideShift = shift;
      st.durationMs = Math.min(760, 560 + shift * 80);
      const combinedMap = new Map<string, (number | null)[]>();
      for (const s of norm) {
        const cur = st.curMap.get(s.id) ?? s.arr;
        combinedMap.set(s.id, [...cur, ...s.arr.slice(s.arr.length - shift)]);
      }
      st.slideCombinedMap = combinedMap;
    } else {
      st.slideMode = false;
      st.slideShift = 0;
      st.durationMs = 480;
      st.slideCombinedMap = new Map();
      const nextFromNormMap = new Map<string, (number | null)[]>();
      for (const s of norm) {
        const curNorm = st.curNormMap.get(s.id);
        if (curNorm && curNorm.length > 0) {
          nextFromNormMap.set(s.id, resampleNullable(curNorm, s.arr.length));
        } else {
          // A new line fades in at its own measured values.
          nextFromNormMap.set(s.id, nextTargetNormMap.get(s.id)!);
        }
      }
      st.fromNormMap = nextFromNormMap;
    }

    st.active = true;

    cancelAnimationFrame(rafRef.current);
    let elapsed = 0;
    let previousFrame: number | undefined;
    const tick = (now: number) => {
      if (!st.active) return;
      if (document.hidden) {
        st.active = false;
        st.slideMode = false;
        st.fromYMax = st.targetYMax;
        st.fromYExp = st.targetYExp;
        st.fromNormMap = new Map(st.targetNormMap);
        paintAtEase(1);
        return;
      }

      // Expensive layout can delay the first frame of a newly selected time window.
      // Advance from rendered frames so that a delayed callback cannot skip the morph.
      const delta = previousFrame === undefined ? 0 : now - previousFrame;
      elapsed += selectionChanged || seriesChanged ? Math.min(delta, st.durationMs / 4) : delta;
      previousFrame = now;
      const rawP = Math.min(1, elapsed / st.durationMs);
      // Smooth symmetric exponential-feel ease-out curve
      const ease = 1 - Math.pow(1 - rawP, 3.6);
      paintAtEase(ease);

      if (rawP < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        st.active = false;
        st.slideMode = false;
        st.fromYMax = st.targetYMax;
        st.fromYExp = st.targetYExp;
        st.fromNormMap = new Map(st.targetNormMap);
        paintAtEase(1);
      }
    };

    paintAtEase(0);
    rafRef.current = requestAnimationFrame(tick);
  }, [norm, timestamps, yMax, yExponent, truePeak, paintAtEase, selectionKey, focused, revealOnMount]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const tipRef = useRef<HTMLDivElement | null>(null);
  const [tipShiftY, setTipShiftY] = useState(0);
  const [tipHidden, setTipHidden] = useState(false);

  const hoverPct =
    hoverIdx != null
      ? xFractions && xFractions[hoverIdx] != null
        ? xFractions[hoverIdx] * 100
        : (hoverIdx / Math.max(1, pointCount - 1)) * 100
      : null;
  const hoverTime =
    hoverIdx != null && timestamps && timestamps[hoverIdx] != null
      ? new Date(timestamps[hoverIdx]).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      : "";

  // Keep chart tooltip inside the visible viewport vertically, and hide it if the chart itself scrolled off-screen.
  useLayoutEffect(() => {
    if (hoverIdx == null) {
      setTipShiftY(0);
      setTipHidden(false);
      return;
    }
    const clampY = () => {
      const tip = tipRef.current;
      const plot = pointer.ref.current;
      if (!tip || !plot) return;
      const plotRect = plot.getBoundingClientRect();
      const headerEdge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--aura-header-edge")) || 60;
      const visTop = Math.max(plotRect.top, headerEdge + 4);
      const visBottom = Math.min(plotRect.bottom, window.innerHeight - 6);
      if (visBottom - visTop < 18) {
        setTipHidden(true);
        return;
      }
      setTipHidden(false);
      tip.style.setProperty("--chart-tip-y", "0px");
      const rect = tip.getBoundingClientRect();
      const minTop = headerEdge + 8;
      const maxBottom = window.innerHeight - 10;
      let dy = 0;
      if (rect.bottom > maxBottom) {
        dy = maxBottom - rect.bottom;
        if (rect.top + dy < minTop) dy = minTop - rect.top;
      } else if (rect.top < minTop) {
        dy = minTop - rect.top;
      }
      const rounded = Math.round(dy);
      tip.style.setProperty("--chart-tip-y", `${rounded}px`);
      setTipShiftY(rounded);
    };
    clampY();
    window.addEventListener("scroll", clampY, { passive: true });
    window.addEventListener("resize", clampY, { passive: true });
    return () => {
      window.removeEventListener("scroll", clampY);
      window.removeEventListener("resize", clampY);
    };
  }, [hoverIdx, norm.length, pointer.ref]);

  if (truePeak === null && emptyState != null) return emptyState;

  return (
    <div className={`chart-box ${compact ? "is-compact" : ""}`} data-selectable-series={selectedSeriesIds ? true : undefined}>
      <div className="chart-legend-row">
        {norm.map((c) => (
          <span key={c.id} className="chart-leg-item" style={{ color: c.color }}>
            <span className="chart-leg-swatch" style={{ background: c.color }} />
            <span className="chart-leg-label" title={c.label}>{c.label}</span>
            <strong>{fmt(c.latest)}</strong>
          </span>
        ))}
        {truePeak != null && (
          <span className="chart-leg-peak">
            {peakLabel} {fmt(truePeak)}
          </span>
        )}
      </div>

      <div
        ref={pointer.ref}
        className="chart-plot-interactive"
        data-chart-hover-guard="true"
        role="group"
        aria-label="历史曲线，可用左右方向键读取采样"
        {...pointer.handlers}
      >
        {/* Whisper-subtle Y-axis reference scale marks */}
        <span ref={yTopRef} className="chart-y-tick is-top" aria-hidden="true" />
        <span ref={yMidRef} className="chart-y-tick is-mid" aria-hidden="true" />

        <svg
          width="100%"
          height={height}
          className="chart-svg-hdr"
        >
          <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} width="100%" height="100%" preserveAspectRatio="none" overflow="visible">
            <defs>
              <clipPath id={`cClip-${uid}`}>
                <rect x="0" y="-8" width={viewWidth} height={viewHeight + 16} />
              </clipPath>
              {layers.map((c, idx) => (
                <linearGradient
                  key={c.id}
                  id={`cGrad-${uid}-${idx}`}
                  gradientUnits="userSpaceOnUse"
                  x1="0"
                  y1={padTop}
                  x2="0"
                  y2={viewHeight - padBottom}
                >
                  <stop offset="0%" stopColor={c.color} stopOpacity={c.id === emphasizedId ? "0.24" : "0.12"} />
                  <stop offset="68%" stopColor={c.color} stopOpacity={c.id === emphasizedId ? "0.05" : "0.02"} />
                  <stop offset="100%" stopColor={c.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>

            {/* Ultra-fine precision guide lines */}
            <line
              x1="0"
              y1={padTop}
              x2={viewWidth}
              y2={padTop}
              stroke="var(--chart-grid)"
              strokeWidth="0.75"
              strokeDasharray="2 5"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1={padTop + plotHeight * 0.5}
              x2={viewWidth}
              y2={padTop + plotHeight * 0.5}
              stroke="var(--chart-grid)"
              strokeWidth="0.75"
              strokeDasharray="2 5"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1={viewHeight - padBottom}
              x2={viewWidth}
              y2={viewHeight - padBottom}
              stroke="var(--chart-grid)"
              strokeWidth="0.85"
              vectorEffect="non-scaling-stroke"
            />
            {referenceLines?.map((ref) => {
              if (!Number.isFinite(ref.value) || ref.value <= 0 || ref.value > yMax) return null;
              const ry = viewHeight - padBottom - normalizeY(ref.value, 0, yMax, yExponent) * plotHeight;
              return (
                <line
                  key={ref.label}
                  x1="0"
                  y1={ry}
                  x2={viewWidth}
                  y2={ry}
                  stroke={ref.color}
                  strokeOpacity="0.46"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}

          </svg>
          <g ref={plotRef} className={revealOnMount && truePeak !== null ? "chart-reveal" : undefined}>
            <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} width="100%" height="100%" preserveAspectRatio="none" overflow="visible">
              <g clipPath={`url(#cClip-${uid})`}>
                {drawingLayers.map(({ line: c, index: idx }) => (
                  <path key={c.id} className="chart-series-layer" data-entering={entering.has(c.id) || undefined} data-exiting={idx >= norm.length || undefined}
                    ref={(el) => { areaRefs.current[idx] = el; }} fill={`url(#cGrad-${uid}-${idx})`} />
                ))}
                {drawingLayers.map(({ line: c, index: idx }) => (
                  <g key={c.id} className="chart-series-layer" data-entering={entering.has(c.id) || undefined} data-exiting={idx >= norm.length || undefined}>
                    {c.id === emphasizedId && <path ref={(el) => { bloomRefs.current[idx] = el; }} fill="none" stroke={c.color} strokeOpacity=".22"
                      strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                    <path ref={(el) => { lineRefs.current[idx] = el; }} fill="none" stroke={c.color}
                      strokeWidth={c.id === emphasizedId ? "1.85" : "1.5"} strokeOpacity={c.id === emphasizedId ? "1" : ".92"}
                      strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  </g>
                )).reverse()}
              </g>
            </svg>
            <g className={`chart-end-group ${hoverPct != null ? "is-hidden" : ""}`}>
              {drawingLayers.map(({ line: c, index: idx }) => (
                <g key={c.id} className="chart-series-layer" data-entering={entering.has(c.id) || undefined} data-exiting={idx >= norm.length || undefined}>
                  <ChartPoint className="chart-end-dot" color={c.color} pulse={c.id === emphasizedId}
                    ref={(el) => { endDotRefs.current[idx] = el; }} />
                </g>
              )).reverse()}
            </g>
            {hoverPct != null && hoverIdx != null && (
              <>
                <line
                  x1={`${hoverPct}%`}
                  y1={`${100 * padTop / viewHeight}%`}
                  x2={`${hoverPct}%`}
                  y2={`${100 * (viewHeight - padBottom) / viewHeight}%`}
                  stroke="var(--chart-cursor)"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                  vectorEffect="non-scaling-stroke"
                />
                {norm.map((c, idx) => {
                  const value = c.arr[hoverIdx];
                  if (!isFiniteNum(value)) return null;
                  const drawn = animRef.current.curNormMap.get(c.id)?.[hoverIdx];
                  const y = viewHeight - padBottom - (drawn ?? normalizeY(value, 0, yMax, yExponent)) * plotHeight;
                  return (
                    <ChartPoint key={c.id} className="chart-hover-point" color={c.color}
                      ref={(el) => { hoverDotRefs.current[idx] = el; }}
                      x={`${hoverPct}%`} y={`${100 * y / viewHeight}%`} />
                  );
                }).reverse()}
              </>
            )}
          </g>
        </svg>

        {referenceLines && referenceLines.length > 0 && (() => {
          const cssH = Math.max(80, height);
          const minY = 12;
          const maxY = cssH - 12;
          const minGap = 20;
          const placed = referenceLines
            .filter((ref) => Number.isFinite(ref.value) && ref.value > 0 && ref.value <= yMax)
            .map((ref) => {
              const ry = viewHeight - padBottom - normalizeY(ref.value, 0, yMax, yExponent) * plotHeight;
              const yPx = (ry / viewHeight) * cssH;
              return { ref, y: Math.max(minY, Math.min(maxY, yPx)) };
            })
            .sort((a, b) => a.y - b.y);
          if (placed.length === 0) return null;
          for (let i = 1; i < placed.length; i++) {
            if (placed[i].y < placed[i - 1].y + minGap) {
              placed[i].y = placed[i - 1].y + minGap;
            }
          }
          if (placed[placed.length - 1].y > maxY) {
            placed[placed.length - 1].y = maxY;
            for (let i = placed.length - 2; i >= 0; i--) {
              if (placed[i].y > placed[i + 1].y - minGap) {
                placed[i].y = Math.max(minY, placed[i + 1].y - minGap);
              }
            }
          }
          return (
            <div className="chart-ref-labels" aria-hidden="true">
              {placed.map(({ ref, y }) => (
                <span
                  key={ref.label}
                  className="chart-ref-tag"
                  style={{ top: `${((y / cssH) * 100).toFixed(1)}%`, color: ref.color }}
                >
                  {ref.label}
                </span>
              ))}
            </div>
          );
        })()}

        {hoverIdx != null && hoverPct != null && (
          <div
            ref={tipRef}
            role="status"
            className={`chart-tooltip ${hoverPct > 68 ? "is-left" : ""} ${tipHidden ? "is-offscreen" : ""}`}
            aria-hidden={tipHidden || undefined}
            style={{ "--chart-point": `${hoverPct}cqi`, "--chart-tip-y": `${tipShiftY}px` } as CSSProperties}
          >
            {hoverTime && <div className="chart-tip-time">{hoverTime}</div>}
            {(tooltipLimit > 0 ? norm.slice(0, tooltipLimit) : norm).map((c) => (
              <div key={c.id} className="chart-tip-row">
                <span className="chart-tip-dot" style={{ background: c.color }} />
                <span className="chart-tip-lbl">{c.label}</span>
                <strong style={{ color: c.color }}>{fmt(c.arr[hoverIdx])}</strong>
              </div>
            ))}
            {tooltipLimit > 0 && norm.length > tooltipLimit && (
              <span className="tone-muted">另有 {norm.length - tooltipLimit} 条线路</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
