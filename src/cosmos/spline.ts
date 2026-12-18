// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
export interface SplinePoint {
  x: number;
  y: number;
}

export interface SplineResult {
  line: string;
  area: string;
  endPt: SplinePoint | null;
}

export function normalizeY(
  value: number,
  minVal: number,
  maxVal: number,
  yExponent = 1,
): number {
  const span = Math.max(1e-6, maxVal - minVal);
  const clamped = Math.max(minVal, Math.min(maxVal, value));
  const lin = (clamped - minVal) / span;
  if (yExponent === 1 || lin <= 0) return lin;
  return Math.pow(lin, yExponent);
}

export function invertNormalizedY(
  norm: number,
  minVal: number,
  maxVal: number,
  yExponent = 1,
): number {
  const n = Math.max(0, Math.min(1, norm));
  const lin = yExponent === 1 || n <= 0 ? n : Math.pow(n, 1 / yExponent);
  return minVal + lin * Math.max(0, maxVal - minVal);
}

/**
 * Fritsch-Carlson Monotone Cubic Hermite Spline -> SVG Cubic Bezier ("C") path.
 * - Guaranteed C1 smooth with ZERO overshoot / undershoot (never dips below baseline).
 * - Faithfully breaks on `null` gaps so missing samples are never faked.
 */
function segmentToBezier(pts: SplinePoint[]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) {
    const p = pts[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.8).toFixed(1)} ${p.y.toFixed(1)}`;
  }
  if (n === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const m: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-4, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    m[i] = dy[i] / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  // Enforce strict monotonicity (Fritsch-Carlson alpha/beta clamp)
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const alpha = tangents[i] / m[i];
    const beta = tangents[i + 1] / m[i];
    const sq = alpha * alpha + beta * beta;
    if (sq > 9) {
      const tau = 3 / Math.sqrt(sq);
      tangents[i] = tau * alpha * m[i];
      tangents[i + 1] = tau * beta * m[i];
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const c1x = pts[i].x + h;
    const c1y = pts[i].y + tangents[i] * h;
    const c2x = pts[i + 1].x - h;
    const c2y = pts[i + 1].y - tangents[i + 1] * h;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

export function buildSmoothSeries(
  values: (number | null)[],
  opts: {
    width: number;
    height: number;
    padTop?: number;
    padBottom?: number;
    min?: number;
    max: number;
    yExponent?: number;
    xFractions?: number[];
  },
): SplineResult {
  const n = values.length;
  if (n === 0) return { line: "", area: "", endPt: null };

  const padTop = opts.padTop ?? 4;
  const padBottom = opts.padBottom ?? 3;
  const minVal = opts.min ?? 0;
  const yExp = opts.yExponent ?? 1;
  const usableH = Math.max(4, opts.height - padTop - padBottom);
  const stepX = n > 1 ? opts.width / (n - 1) : 0;

  const segments: SplinePoint[][] = [];
  let cur: SplinePoint[] = [];
  let lastValid: SplinePoint | null = null;

  const useCustomX = Boolean(opts.xFractions && opts.xFractions.length === n);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (typeof v === "number" && Number.isFinite(v)) {
      const x = useCustomX ? opts.xFractions![i] * opts.width : i * stepX;
      const y = opts.height - padBottom - normalizeY(v, minVal, opts.max, yExp) * usableH;
      const pt = { x, y };
      cur.push(pt);
      lastValid = pt;
    } else if (cur.length > 0) {
      segments.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) segments.push(cur);

  const lineParts: string[] = [];
  const areaParts: string[] = [];
  const baseY = opts.height.toFixed(1);

  for (const seg of segments) {
    const segPath = segmentToBezier(seg);
    if (!segPath) continue;
    lineParts.push(segPath);
    if (seg.length >= 2) {
      const firstX = seg[0].x.toFixed(1);
      const lastX = seg[seg.length - 1].x.toFixed(1);
      areaParts.push(`${segPath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`);
    }
  }

  return {
    line: lineParts.join(" "),
    area: areaParts.join(" "),
    endPt: lastValid,
  };
}

/**
 * Continuous scrolling Fritsch-Carlson Monotone Cubic Spline for live oscilloscopes.
 * - `scrollOffset` in [0, values.length - visibleCount] smoothly slides the wave leftward
 *   without shifting tangents or distorting historical peaks.
 * - Computes exact right-edge Y coordinate on the cubic Bezier at x = width so an
 *   endpoint beacon glides seamlessly along the clipped curve edge.
 */
export function buildScrollingSpline(
  values: number[],
  opts: {
    width: number;
    height: number;
    visibleCount: number;
    scrollOffset: number;
    padTop?: number;
    padBottom?: number;
    max: number;
    yExponent?: number;
  },
): SplineResult {
  const n = values.length;
  if (n < 2) return { line: "", area: "", endPt: null };

  const padTop = opts.padTop ?? 6;
  const padBottom = opts.padBottom ?? 4;
  const yExp = opts.yExponent ?? 1;
  const usableH = Math.max(4, opts.height - padTop - padBottom);
  const stepX = opts.width / Math.max(1, opts.visibleCount - 1);
  const lastIdx = n - 1;

  const xs = new Array<number>(n);
  const ys = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    xs[i] = opts.width - (lastIdx - i - opts.scrollOffset) * stepX;
    ys[i] = opts.height - padBottom - normalizeY(values[i], 0, opts.max, yExp) * usableH;
  }

  const m = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    m[i] = (ys[i + 1] - ys[i]) / stepX;
  }

  const tangents = new Array<number>(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = 2 / (1 / m[i - 1] + 1 / m[i]);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const alpha = tangents[i] / m[i];
    const beta = tangents[i + 1] / m[i];
    const sq = alpha * alpha + beta * beta;
    if (sq > 9) {
      const tau = 3 / Math.sqrt(sq);
      tangents[i] = tau * alpha * m[i];
      tangents[i + 1] = tau * beta * m[i];
    }
  }

  const h = stepX / 3;
  let line = `M ${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const c1x = xs[i] + h;
    const c1y = ys[i] + tangents[i] * h;
    const c2x = xs[i + 1] - h;
    const c2y = ys[i + 1] - tangents[i + 1] * h;
    line += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${xs[i + 1].toFixed(2)} ${ys[i + 1].toFixed(2)}`;
  }

  const baseY = opts.height.toFixed(1);
  const area = `${line} L ${xs[lastIdx].toFixed(2)} ${baseY} L ${xs[0].toFixed(2)} ${baseY} Z`;

  // Exact cubic Bezier Y at x = opts.width (sample position = lastIdx - scrollOffset)
  const samplePos = Math.max(0, Math.min(lastIdx, lastIdx - opts.scrollOffset));
  const segIdx = Math.min(lastIdx - 1, Math.floor(samplePos));
  const t = samplePos - segIdx;
  const u = 1 - t;
  const y0 = ys[segIdx];
  const y1 = y0 + tangents[segIdx] * h;
  const y2 = ys[segIdx + 1] - tangents[segIdx + 1] * h;
  const y3 = ys[segIdx + 1];
  const edgeY = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;

  return {
    line,
    area,
    endPt: { x: opts.width, y: edgeY },
  };
}
