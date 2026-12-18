// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md). Changes for Jiwo Probe:
// the world outline comes from ./cosmos-map instead of the DStatus SDK, and speeds are formatted by the caller.
import { memo, useEffect, useRef, useState } from "react";
import { cosmosMap, type CosmosMapModule, type MapCoordinate, type MapOutline } from "./cosmos-map";
import { paceDelay, useThemeSettings } from "./cosmos-settings";

interface GlobeRegionSummary {
  key: string;
  label: string;
  total: number;
  online: number;
  inSpeed: number | null;
  outSpeed: number | null;
}

interface StarMapGlobeProps {
  regions: GlobeRegionSummary[];
  regionMap: { view: "3d" | "2d"; arcs: boolean; speed: boolean; hideMobile: boolean };
  formatSpeed: (bytesPerSecond: number) => string;
  selectedRegion: string;
  hoveredRegion: string;
  onInteractionStart: () => void;
  onSelectRegion: (key: string) => void;
}

// 本站改动（浅色模式）：画布上的颜色原来是写死的琥珀色加浅色字，这里收成两套调色板，按明暗取用。
// 各项是 "r, g, b"：base / core 球体底色，accent 主色，glow / hot 高亮（深色下更亮，浅色下更深），ink 经纬线与文字。
const GLOBE_DARK = { base: "10, 10, 11", core: "24, 21, 18", accent: "240, 179, 90", glow: "255, 230, 180", hot: "255, 246, 224", ink: "238, 233, 223", pin: "#f5c470", pinHot: "#fff4dc" };
const GLOBE_LIGHT = { base: "250, 247, 240", core: "255, 253, 247", accent: "176, 112, 22", glow: "132, 78, 8", hot: "96, 54, 4", ink: "38, 33, 26", pin: "#b07016", pinHot: "#7a4606" };

const FALLBACK_ANCHORS: Record<string, MapCoordinate> = {
  CN: [104.2, 35.8],
  HK: [114.17, 22.32],
  TW: [121.0, 23.7],
  MO: [113.54, 22.2],
  JP: [138.25, 36.2],
  KR: [127.77, 35.9],
  SG: [103.82, 1.35],
  US: [-98.58, 39.83],
  CA: [-106.35, 56.13],
  GB: [-3.44, 55.38],
  UK: [-3.44, 55.38],
  DE: [10.45, 51.17],
  FR: [2.21, 46.23],
  NL: [5.29, 52.13],
  RU: [95.0, 61.5],
  AU: [133.78, -25.27],
  IN: [78.96, 20.59],
  MY: [101.98, 4.21],
  TH: [100.99, 15.87],
  VN: [108.28, 14.06],
  PH: [121.77, 12.88],
  ID: [113.92, -0.79],
  CH: [8.23, 46.82],
  SE: [18.64, 60.13],
  FI: [25.75, 61.92],
  NO: [8.47, 60.47],
  IT: [12.57, 41.87],
  ES: [-3.75, 40.46],
  PL: [19.15, 51.92],
  TR: [35.24, 38.96],
  AE: [53.85, 23.42],
  BR: [-51.93, -14.24],
  ZA: [22.94, -30.56],
};

const DEG = Math.PI / 180;

function lonLatToVec(lon: number, lat: number): [number, number, number] {
  const la = lat * DEG;
  const lo = lon * DEG;
  const cosLa = Math.cos(la);
  return [cosLa * Math.sin(lo), Math.sin(la), cosLa * Math.cos(lo)];
}

interface OrthoBasis {
  cLo: number;
  sLo: number;
  cLa: number;
  sLa: number;
  cx: number;
  cy: number;
  R: number;
}

function makeBasis(
  rotLon: number,
  rotLat: number,
  cx: number,
  cy: number,
  R: number,
): OrthoBasis {
  const rLo = rotLon * DEG;
  const rLa = rotLat * DEG;
  return {
    cLo: Math.cos(rLo),
    sLo: Math.sin(rLo),
    cLa: Math.cos(rLa),
    sLa: Math.sin(rLa),
    cx,
    cy,
    R,
  };
}

function projectVec(
  vx: number,
  vy: number,
  vz: number,
  b: OrthoBasis,
  alt = 1,
): { x: number; y: number; z: number } {
  const x1 = vx * b.cLo - vz * b.sLo;
  const z1 = vx * b.sLo + vz * b.cLo;
  const y2 = vy * b.cLa - z1 * b.sLa;
  const z2 = vy * b.sLa + z1 * b.cLa;
  const r = b.R * alt;
  return { x: b.cx + x1 * r, y: b.cy - y2 * r, z: z2 };
}

interface CompiledCountry {
  code: string;
  rings: Float32Array[];
}

function compileOutline(outline: MapOutline): CompiledCountry[] {
  const out: CompiledCountry[] = [];
  for (const country of outline.countries) {
    const rings: Float32Array[] = [];
    for (const poly of country.polygons) {
      for (const ring of poly) {
        if (ring.length < 2) continue;
        const buf = new Float32Array(ring.length * 3);
        for (let i = 0; i < ring.length; i++) {
          const [lo, la] = ring[i];
          const [vx, vy, vz] = lonLatToVec(lo, la);
          const o = i * 3;
          buf[o] = vx;
          buf[o + 1] = vy;
          buf[o + 2] = vz;
        }
        rings.push(buf);
      }
    }
    if (rings.length > 0) {
      out.push({ code: country.code.toUpperCase(), rings });
    }
  }
  return out;
}

// Precomputed static graticule unit-vector rings (zero per-frame trig)
const GRATICULE_PARALLELS: { isEquator: boolean; pts: Float32Array }[] = (() => {
  const list: { isEquator: boolean; pts: Float32Array }[] = [];
  for (let lat = -60; lat <= 60; lat += 30) {
    const count = 61;
    const pts = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const lon = -180 + i * 6;
      const [vx, vy, vz] = lonLatToVec(lon, lat);
      pts[i * 3] = vx;
      pts[i * 3 + 1] = vy;
      pts[i * 3 + 2] = vz;
    }
    list.push({ isEquator: lat === 0, pts });
  }
  return list;
})();

const GRATICULE_MERIDIANS: Float32Array[] = (() => {
  const list: Float32Array[] = [];
  for (let lon = -180; lon < 180; lon += 30) {
    const count = 29;
    const pts = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const lat = -84 + i * 6;
      const [vx, vy, vz] = lonLatToVec(lon, lat);
      pts[i * 3] = vx;
      pts[i * 3 + 1] = vy;
      pts[i * 3 + 2] = vz;
    }
    list.push(pts);
  }
  return list;
})();

interface SlerpArc {
  va: [number, number, number];
  vb: [number, number, number];
  omega: number;
  sinO: number;
  liftScale: number;
  samples: Float32Array; // 49 * 4: vx, vy, vz, alt
}

function evalSlerpVec(
  va: [number, number, number],
  vb: [number, number, number],
  omega: number,
  sinO: number,
  t: number,
): [number, number, number] {
  let x: number;
  let y: number;
  let z: number;
  if (sinO < 1e-4) {
    x = va[0] * (1 - t) + vb[0] * t;
    y = va[1] * (1 - t) + vb[1] * t;
    z = va[2] * (1 - t) + vb[2] * t;
  } else {
    const s0 = Math.sin((1 - t) * omega) / sinO;
    const s1 = Math.sin(t * omega) / sinO;
    x = va[0] * s0 + vb[0] * s1;
    y = va[1] * s0 + vb[1] * s1;
    z = va[2] * s0 + vb[2] * s1;
  }
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function createSlerpArc(a: MapCoordinate, b: MapCoordinate): SlerpArc {
  const va = lonLatToVec(a[0], a[1]);
  const vb = lonLatToVec(b[0], b[1]);
  const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);
  const liftScale = Math.min(0.2, 0.08 + (omega / Math.PI) * 0.14);
  const steps = 48;
  const samples = new Float32Array((steps + 1) * 4);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const [vx, vy, vz] = evalSlerpVec(va, vb, omega, sinO, t);
    const o = s * 4;
    samples[o] = vx;
    samples[o + 1] = vy;
    samples[o + 2] = vz;
    samples[o + 3] = 1 + liftScale * Math.sin(t * Math.PI);
  }
  return { va, vb, omega, sinO, liftScale, samples };
}

function evalQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * x0 + 2 * u * t * cx + t * t * x1,
    y: u * u * y0 + 2 * u * t * cy + t * t * y1,
  };
}

function shortestLonDelta(from: number, to: number): number {
  let d = ((to - from + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

interface ScreenPin {
  key: string;
  x: number;
  y: number;
  z: number;
}

// Module-level cache so returning to HomePage never re-fetches or re-compiles 199 country polygons
let cachedMapMod: CosmosMapModule | null = null;
let cachedOutline: MapOutline | null = null;
let cachedCompiledOutline: CompiledCountry[] | null = null;

export const StarMapGlobe = memo(function StarMapGlobe({
  regions: activeRegions,
  regionMap,
  formatSpeed,
  selectedRegion,
  hoveredRegion,
  onInteractionStart,
  onSelectRegion,
}: StarMapGlobeProps) {
  const { quiet, eco, rotation, light } = useThemeSettings();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapModRef = useRef<CosmosMapModule | null>(cachedMapMod);
  const outlineRef = useRef<MapOutline | null>(cachedOutline);
  const compiledRef = useRef<CompiledCountry[] | null>(cachedCompiledOutline);
  const pinsRef = useRef<ScreenPin[]>([]);
  const requestFrameRef = useRef<(() => void) | null>(null);
  const [tipPin, setTipPin] = useState<ScreenPin | null>(null);

  const is3D = regionMap.view !== "2d";

  const activeRegionsRef = useRef(activeRegions);
  activeRegionsRef.current = activeRegions;
  const regionKeys = activeRegions.map((r) => r.key).join(",");
  const regionKeysRef = useRef(regionKeys);
  regionKeysRef.current = regionKeys;

  const selectedRef = useRef(selectedRegion);
  selectedRef.current = selectedRegion;

  const hoveredRef = useRef(hoveredRegion);
  hoveredRef.current = hoveredRegion;

  const localHoverKeyRef = useRef<string>("");
  const pressRef = useRef<{
    id: number;
    x: number;
    y: number;
    key?: string;
    touch: boolean;
    axis: "pending" | "spin";
  } | null>(null);

  const rotRef = useRef({
    lon: 118,
    lat: 24,
    velLon: 0,
    velLat: 0,
    dragging: false,
    moved: false,
    lastX: 0,
    lastY: 0,
    initialized: false,
  });

  // Load SDK lazy map outline once & precompile 3D unit vectors (reused across HomePage remounts)
  useEffect(() => {
    if (cachedMapMod && cachedOutline && cachedCompiledOutline) {
      mapModRef.current = cachedMapMod;
      outlineRef.current = cachedOutline;
      compiledRef.current = cachedCompiledOutline;
      return;
    }
    let alive = true;
    Promise.resolve(cosmosMap)
      .then(async (mod) => {
        cachedMapMod = mod;
        if (!alive) return;
        mapModRef.current = mod;
        requestFrameRef.current?.();
        const outline = await mod.outline();
        cachedOutline = outline;
        cachedCompiledOutline = compileOutline(outline);
        if (!alive) return;
        outlineRef.current = outline;
        compiledRef.current = cachedCompiledOutline;
        requestFrameRef.current?.();
      })
      .catch(() => {
        // Sphere, graticule, beacons, and arcs still render cleanly even if outline fails
      });
    return () => {
      alive = false;
    };
  }, []);

  // Helper to resolve country anchor coordinate
  const resolveAnchor = (code: string): MapCoordinate | null => {
    const mod = mapModRef.current;
    const fromSdk = mod?.anchor(code);
    if (fromSdk) return fromSdk;
    return FALLBACK_ANCHORS[code] ?? null;
  };

  // Focus initial longitude on primary active region once ready
  useEffect(() => {
    if (rotRef.current.initialized || activeRegions.length === 0) return;
    const firstAnchor = resolveAnchor(activeRegions[0].key);
    if (firstAnchor) {
      rotRef.current.lon = firstAnchor[0];
      rotRef.current.lat = Math.max(-28, Math.min(36, firstAnchor[1] * 0.65));
      rotRef.current.initialized = true;
      requestFrameRef.current?.();
    }
  }, [activeRegions]);

  // The canvas only uses region keys. Live speeds and counts update the HTML tooltip.
  useEffect(() => {
    requestFrameRef.current?.();
  }, [regionKeys, selectedRegion, hoveredRegion, tipPin?.key]);

  // Main render loop (3D Orthographic Celestial Globe / 2D Star-Chart)
  useEffect(() => {
    if (!canvasRef.current || !wrapRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = quiet || motion.matches;
    const P = light ? GLOBE_LIGHT : GLOBE_DARK;

    let visible = true;

    let w = 360;
    let h = 216;
    let dpr = 1;
    let cx = w * 0.52;
    let cy = h * 0.5;
    let R = Math.min(w * 0.44, h * 0.45);
    let haloGrad: CanvasGradient | null = null;
    let sphereBgGrad: CanvasGradient | null = null;
    let rimGrad: CanvasGradient | null = null;

    // Offscreen 2D static base-map cache (reticle + all inactive countries)
    let base2DCanvas: HTMLCanvasElement | null = null;
    let base2DSig = "";

    // Memoized active-region geometry (only rebuilt when region keys or SDK map module changes)
    let activeGeoSig = "";
    let cachedActiveSet = new Set<string>();
    let cachedAnchored3D: { key: string; coord: MapCoordinate; vec: [number, number, number] }[] = [];
    let cachedArcs3D: SlerpArc[] = [];
    let cachedActiveOutlineCountries: MapOutline["countries"] = [];

    const ensureActiveGeo = () => {
      const list = activeRegionsRef.current;
      const modReady = mapModRef.current ? "1" : "0";
      const outlineReady = outlineRef.current ? "1" : "0";
      const sig = `${modReady}:${outlineReady}:${regionKeysRef.current}`;
      if (sig === activeGeoSig) return;
      activeGeoSig = sig;

      cachedActiveSet = new Set(list.map((r) => r.key));
      cachedAnchored3D = [];
      for (let i = 0; i < list.length; i++) {
        const coord = resolveAnchor(list[i].key);
        if (coord) {
          cachedAnchored3D.push({
            key: list[i].key,
            coord,
            vec: lonLatToVec(coord[0], coord[1]),
          });
        }
      }
      cachedArcs3D = [];
      if (cachedAnchored3D.length >= 2) {
        const hub = cachedAnchored3D[0];
        for (let i = 1; i < cachedAnchored3D.length; i++) {
          cachedArcs3D.push(createSlerpArc(hub.coord, cachedAnchored3D[i].coord));
        }
      }
      cachedActiveOutlineCountries = outlineRef.current
        ? outlineRef.current.countries.filter((c) => cachedActiveSet.has(c.code.toUpperCase()))
        : [];
    };

    const rebuildGradients = () => {
      cx = w * 0.52;
      cy = h * 0.5;
      R = Math.min(w * 0.44, h * 0.45);

      const halo = ctx.createRadialGradient(cx, cy, R * 0.52, cx, cy, R * 1.18);
      halo.addColorStop(0, `rgba(${P.base}, 0.36)`);
      halo.addColorStop(0.76, `rgba(${P.accent}, 0.045)`);
      halo.addColorStop(0.88, `rgba(${P.accent}, 0.11)`);
      halo.addColorStop(1, `rgba(${P.accent}, 0)`);
      haloGrad = halo;

      const sphereBg = ctx.createRadialGradient(
        cx - R * 0.3,
        cy - R * 0.3,
        R * 0.1,
        cx,
        cy,
        R,
      );
      sphereBg.addColorStop(0, `rgba(${P.core}, 0.32)`);
      sphereBg.addColorStop(0.75, `rgba(${P.base}, 0.52)`);
      sphereBg.addColorStop(1, `rgba(${P.accent}, 0.09)`);
      sphereBgGrad = sphereBg;

      const rim = ctx.createLinearGradient(cx + R, cy - R, cx - R, cy + R);
      rim.addColorStop(0, `rgba(${P.glow}, 0.55)`);
      rim.addColorStop(0.45, `rgba(${P.accent}, 0.22)`);
      rim.addColorStop(1, `rgba(${P.ink}, 0.08)`);
      rimGrad = rim;
    };

    const resize = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect || rect.width < 40 || rect.height < 40) return;
      // 本站改动：省电档只限帧率，不降像素比（地球只有三四百像素见方，按 1 倍画在高分屏上发糊）
      const nextDpr = Math.min(2, window.devicePixelRatio || 1);
      if (haloGrad && rect.width === w && rect.height === h && nextDpr === dpr) return;
      w = rect.width;
      h = rect.height;
      dpr = nextDpr;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildGradients();
      base2DSig = "";
      requestFrame();
    };

    let rafId = 0;
    let lastNow = performance.now();
    let elapsedSec = 0;
    const focusWeights = new Map<string, number>();

    const stepFocusWeight = (code: string, isTarget: boolean, dt: number): number => {
      const goal = isTarget ? 1 : 0;
      if (reducedMotion) return goal;
      const prev = focusWeights.get(code) ?? goal;
      const next = prev + (goal - prev) * (1 - Math.exp(-dt * 8.5));
      const settled = Math.abs(goal - next) < 0.004 ? goal : next;
      if (settled === 0) focusWeights.delete(code);
      else focusWeights.set(code, settled);
      return settled;
    };

    const draw3D = (dt: number) => {
      ensureActiveGeo();
      const compiled = compiledRef.current;

      const rot = rotRef.current;
      const focusKey = localHoverKeyRef.current || hoveredRef.current || selectedRef.current;
      const cameraKey = (reducedMotion ? null : hoveredRef.current) || selectedRef.current;
      const focusAnchor = cameraKey ? resolveAnchor(cameraKey) : null;

      if (!rot.dragging && !localHoverKeyRef.current) {
        if (focusAnchor) {
          const targetLon = focusAnchor[0];
          const targetLat = Math.max(-34, Math.min(42, focusAnchor[1] * 0.72));
          const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.2);
          rot.lon += shortestLonDelta(rot.lon, targetLon) * ease;
          rot.lat += (targetLat - rot.lat) * ease;
          rot.velLon *= 0.82;
          rot.velLat *= 0.82;
        } else if (!reducedMotion) {
          if (Math.abs(rot.velLon) > 0.01 || Math.abs(rot.velLat) > 0.01) {
            rot.lon += rot.velLon * dt;
            rot.lat = Math.max(-45, Math.min(48, rot.lat + rot.velLat * dt));
            const damp = Math.exp(-dt * 4.5);
            rot.velLon *= damp;
            rot.velLat *= damp;
          } else if (rotation) {
            rot.lon = ((rot.lon + dt * rotation + 180) % 360) - 180;
            rot.lat += (22 - rot.lat) * (1 - Math.exp(-dt * 0.6));
          }
        }
      }

      ctx.clearRect(0, 0, w, h);

      const basis = makeBasis(rot.lon, rot.lat, cx, cy, R);
      const { cLo, sLo, cLa, sLa } = basis;

      // Subtle radial obsidian-gold atmospheric aura behind sphere (cached gradient)
      if (haloGrad) {
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Delicate oblique astronomical armillary ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.28);
      ctx.scale(1, 0.27);
      ctx.strokeStyle = `rgba(${P.accent}, 0.13)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Clip interior of sphere for graticule + continents
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();

      // Soft dark core shading (cached gradient)
      if (sphereBgGrad) {
        ctx.fillStyle = sphereBgGrad;
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      }

      // Whisper-thin graticule (precomputed unit vectors, batched into 2 strokes)
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = `rgba(${P.ink}, 0.052)`;
      ctx.beginPath();
      for (let p = 0; p < GRATICULE_PARALLELS.length; p++) {
        const para = GRATICULE_PARALLELS[p];
        if (para.isEquator) continue;
        const pts = para.pts;
        let pen = false;
        for (let i = 0; i < pts.length; i += 3) {
          const vx = pts[i];
          const vy = pts[i + 1];
          const vz = pts[i + 2];
          const x1 = vx * cLo - vz * sLo;
          const z1 = vx * sLo + vz * cLo;
          const z2 = vy * sLa + z1 * cLa;
          if (z2 >= 0) {
            const sx = cx + x1 * R;
            const sy = cy - (vy * cLa - z1 * sLa) * R;
            if (!pen) {
              ctx.moveTo(sx, sy);
              pen = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            pen = false;
          }
        }
      }
      for (let m = 0; m < GRATICULE_MERIDIANS.length; m++) {
        const pts = GRATICULE_MERIDIANS[m];
        let pen = false;
        for (let i = 0; i < pts.length; i += 3) {
          const vx = pts[i];
          const vy = pts[i + 1];
          const vz = pts[i + 2];
          const x1 = vx * cLo - vz * sLo;
          const z1 = vx * sLo + vz * cLo;
          const z2 = vy * sLa + z1 * cLa;
          if (z2 >= 0) {
            const sx = cx + x1 * R;
            const sy = cy - (vy * cLa - z1 * sLa) * R;
            if (!pen) {
              ctx.moveTo(sx, sy);
              pen = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            pen = false;
          }
        }
      }
      ctx.stroke();

      // Golden equator ring
      const eq = GRATICULE_PARALLELS[2]; // lat === 0
      if (eq) {
        const pts = eq.pts;
        ctx.strokeStyle = `rgba(${P.accent}, 0.13)`;
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < pts.length; i += 3) {
          const vx = pts[i];
          const vy = pts[i + 1];
          const vz = pts[i + 2];
          const x1 = vx * cLo - vz * sLo;
          const z1 = vx * sLo + vz * cLo;
          const z2 = vy * sLa + z1 * cLa;
          if (z2 >= 0) {
            const sx = cx + x1 * R;
            const sy = cy - (vy * cLa - z1 * sLa) * R;
            if (!pen) {
              ctx.moveTo(sx, sy);
              pen = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }

      // Draw precompiled 3D countries:
      // Pass 1: batch ALL inactive countries into a SINGLE fill + stroke call
      if (compiled) {
        const activeCountries: CompiledCountry[] = [];
        ctx.beginPath();
        let hasInactive = false;
        for (let c = 0; c < compiled.length; c++) {
          const country = compiled[c];
          if (cachedActiveSet.has(country.code)) {
            activeCountries.push(country);
            continue;
          }
          const rings = country.rings;
          for (let r = 0; r < rings.length; r++) {
            const pts = rings[r];
            let pen = false;
            for (let i = 0; i < pts.length; i += 3) {
              const vx = pts[i];
              const vy = pts[i + 1];
              const vz = pts[i + 2];
              const x1 = vx * cLo - vz * sLo;
              const z1 = vx * sLo + vz * cLo;
              const z2 = vy * sLa + z1 * cLa;
              if (z2 >= -0.02) {
                hasInactive = true;
                const sx = cx + x1 * R;
                const sy = cy - (vy * cLa - z1 * sLa) * R;
                if (!pen) {
                  ctx.moveTo(sx, sy);
                  pen = true;
                } else {
                  ctx.lineTo(sx, sy);
                }
              } else {
                pen = false;
              }
            }
          }
        }
        if (hasInactive) {
          ctx.fillStyle = `rgba(${P.ink}, 0.035)`;
          ctx.strokeStyle = `rgba(${P.ink}, 0.15)`;
          ctx.lineWidth = 0.65;
          ctx.fill();
          ctx.stroke();
        }

        // Pass 2: draw only the few active countries with smooth golden focus weight
        for (let c = 0; c < activeCountries.length; c++) {
          const country = activeCountries[c];
          const fw = stepFocusWeight(country.code, focusKey === country.code, dt);
          ctx.beginPath();
          let hasVisible = false;
          const rings = country.rings;
          for (let r = 0; r < rings.length; r++) {
            const pts = rings[r];
            let pen = false;
            for (let i = 0; i < pts.length; i += 3) {
              const vx = pts[i];
              const vy = pts[i + 1];
              const vz = pts[i + 2];
              const x1 = vx * cLo - vz * sLo;
              const z1 = vx * sLo + vz * cLo;
              const z2 = vy * sLa + z1 * cLa;
              if (z2 >= -0.02) {
                hasVisible = true;
                const sx = cx + x1 * R;
                const sy = cy - (vy * cLa - z1 * sLa) * R;
                if (!pen) {
                  ctx.moveTo(sx, sy);
                  pen = true;
                } else {
                  ctx.lineTo(sx, sy);
                }
              } else {
                pen = false;
              }
            }
          }
          if (!hasVisible) continue;
          const fillA = 0.16 + fw * 0.15;
          const strokeA = 0.46 + fw * 0.28;
          ctx.fillStyle = `rgba(${P.accent}, ${fillA.toFixed(3)})`;
          ctx.strokeStyle =
            fw > 0.35
              ? `rgba(${P.glow}, ${strokeA.toFixed(3)})`
              : `rgba(${P.accent}, ${strokeA.toFixed(3)})`;
          ctx.lineWidth = 0.85 + fw * 0.25;
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.restore();

      // Crisp outer sphere limb rim (cached gradient)
      if (rimGrad) {
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw 3D lifted great-circle arcs (batched) + continuous sub-pixel 60fps starlight comets
      if (regionMap.arcs && cachedArcs3D.length > 0) {
        const basePhase = (elapsedSec * 0.32) % 1;
        const trailSteps = 12;
        const trailSpan = 0.17;

        // Batched base amber arcs from precomputed 3D sample vectors
        ctx.beginPath();
        for (let a = 0; a < cachedArcs3D.length; a++) {
          const samples = cachedArcs3D[a].samples;
          let pen = false;
          for (let s = 0; s < samples.length; s += 4) {
            const vx = samples[s];
            const vy = samples[s + 1];
            const vz = samples[s + 2];
            const alt = samples[s + 3];
            const x1 = vx * cLo - vz * sLo;
            const z1 = vx * sLo + vz * cLo;
            const z2 = vy * sLa + z1 * cLa;
            if (z2 >= -0.06) {
              const rad = R * alt;
              const sx = cx + x1 * rad;
              const sy = cy - (vy * cLa - z1 * sLa) * rad;
              if (!pen) {
                ctx.moveTo(sx, sy);
                pen = true;
              } else {
                ctx.lineTo(sx, sy);
              }
            } else {
              pen = false;
            }
          }
        }
        ctx.strokeStyle = `rgba(${P.accent}, 0.28)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Continuous sub-pixel starlight comets with tapered luminous tail & soft bloom
        if (!reducedMotion) {
          ctx.lineCap = "round";
          for (let a = 0; a < cachedArcs3D.length; a++) {
            const arc = cachedArcs3D[a];
            const beadT = (basePhase + (a + 1) * 0.31) % 1;
            const env = Math.pow(Math.sin(beadT * Math.PI), 0.52);

            let prevPt: { x: number; y: number; z: number } | null = null;
            for (let k = 0; k <= trailSteps; k++) {
              const frac = k / trailSteps;
              const tt = Math.max(0, beadT - (1 - frac) * trailSpan);
              const [vx, vy, vz] = evalSlerpVec(arc.va, arc.vb, arc.omega, arc.sinO, tt);
              const alt = 1 + arc.liftScale * Math.sin(tt * Math.PI);
              const pt = projectVec(vx, vy, vz, basis, alt);
              if (prevPt && pt.z >= -0.04 && prevPt.z >= -0.04) {
                const limbFade = Math.max(0, Math.min(1, (pt.z + 0.04) / 0.16));
                const segAlpha = env * limbFade * frac * frac * 0.85;
                if (segAlpha > 0.015) {
                  ctx.strokeStyle = `rgba(${P.glow}, ${segAlpha.toFixed(3)})`;
                  ctx.lineWidth = 0.65 + frac * 1.45;
                  ctx.beginPath();
                  ctx.moveTo(prevPt.x, prevPt.y);
                  ctx.lineTo(pt.x, pt.y);
                  ctx.stroke();
                }
              }
              prevPt = pt;
            }

            // Incandescent comet head at exact continuous beadT
            if (prevPt && prevPt.z >= -0.03) {
              const limbFade = Math.max(0, Math.min(1, (prevPt.z + 0.03) / 0.16));
              const headAlpha = env * limbFade;
              if (headAlpha > 0.02) {
                const glowR = 5.4;
                const cometGlow = ctx.createRadialGradient(
                  prevPt.x,
                  prevPt.y,
                  0.4,
                  prevPt.x,
                  prevPt.y,
                  glowR,
                );
                cometGlow.addColorStop(0, `rgba(${P.hot}, ${(0.78 * headAlpha).toFixed(3)})`);
                cometGlow.addColorStop(0.45, `rgba(${P.accent}, ${(0.34 * headAlpha).toFixed(3)})`);
                cometGlow.addColorStop(1, `rgba(${P.accent}, 0)`);
                ctx.fillStyle = cometGlow;
                ctx.beginPath();
                ctx.arc(prevPt.x, prevPt.y, glowR, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = `rgba(${P.hot}, ${(0.96 * headAlpha).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(prevPt.x, prevPt.y, 1.7, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }
      }

      // Draw glowing star beacons & collect hit targets from the cached anchors.
      const nextPins: ScreenPin[] = [];
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.6);
      for (let i = 0; i < cachedAnchored3D.length; i++) {
        const entry = cachedAnchored3D[i];
        const pt = projectVec(entry.vec[0], entry.vec[1], entry.vec[2], basis, 1.01);
        const fw = stepFocusWeight(entry.key, focusKey === entry.key, dt);
        nextPins.push({
          key: entry.key,
          x: pt.x,
          y: pt.y,
          z: pt.z,
        });

        if (pt.z < 0) {
          const backAlpha = Math.max(0.05, 0.14 * (1 + pt.z));
          ctx.fillStyle = `rgba(${P.accent}, ${backAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        const limbVis = Math.max(0.25, Math.min(1, pt.z / 0.18));
        const haloR = (6.2 + fw * 2.6) + pulse * 2.1;
        const glow = ctx.createRadialGradient(pt.x, pt.y, 0.8, pt.x, pt.y, haloR);
        glow.addColorStop(
          0,
          `rgba(${P.glow}, ${((0.52 + fw * 0.24) * limbVis).toFixed(3)})`,
        );
        glow.addColorStop(1, `rgba(${P.accent}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = fw > 0.4 ? P.pinHot : P.pin;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.45 + fw * 0.8, 0, Math.PI * 2);
        ctx.fill();

        if (pt.z > 0.18) {
          const textVis = Math.min(1, (pt.z - 0.18) / 0.22);
          ctx.font = `500 10px "JetBrains Mono", ui-monospace, monospace`;
          ctx.fillStyle =
            fw > 0.4
              ? `rgba(${P.hot}, ${(0.96 * textVis).toFixed(3)})`
              : `rgba(${P.ink}, ${((0.46 + pt.z * 0.38) * textVis).toFixed(3)})`;
          ctx.fillText(entry.key, pt.x + 6, pt.y + 3.5);
        }
      }
      pinsRef.current = nextPins;
    };

    const draw2D = (dt: number) => {
      const outline = outlineRef.current;
      const mod = mapModRef.current;
      if (!outline || !mod) return;
      ensureActiveGeo();

      const padX = 8;
      const padY = 12;
      const mw = Math.max(40, w - padX * 2);
      const mh = Math.max(40, h - padY * 2);

      // Render static 2D reticle + inactive countries to offscreen canvas once per size/region change
      const wantBaseSig = `${Math.round(w)}x${Math.round(h)}x${dpr}:${activeGeoSig}`;
      if (wantBaseSig !== base2DSig) {
        if (!base2DCanvas) base2DCanvas = document.createElement("canvas");
        base2DCanvas.width = Math.max(1, Math.round(w * dpr));
        base2DCanvas.height = Math.max(1, Math.round(h * dpr));
        const bctx = base2DCanvas.getContext("2d");
        if (bctx) {
          bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          bctx.clearRect(0, 0, w, h);

          // Subtle map reticle lines
          bctx.strokeStyle = `rgba(${P.ink}, 0.05)`;
          bctx.lineWidth = 0.65;
          bctx.beginPath();
          for (let i = 1; i <= 3; i++) {
            const y = padY + (mh * i) / 4;
            bctx.moveTo(padX, y);
            bctx.lineTo(padX + mw, y);
          }
          bctx.stroke();

          // Single batched path for all inactive countries
          bctx.beginPath();
          for (const country of outline.countries) {
            if (cachedActiveSet.has(country.code.toUpperCase())) continue;
            for (const poly of country.polygons) {
              for (const ring of poly) {
                for (let i = 0; i < ring.length; i++) {
                  const [px, py] = mod.project(ring[i][0], ring[i][1], mw, mh);
                  if (i === 0) bctx.moveTo(padX + px, padY + py);
                  else bctx.lineTo(padX + px, padY + py);
                }
                bctx.closePath();
              }
            }
          }
          bctx.fillStyle = `rgba(${P.ink}, 0.03)`;
          bctx.strokeStyle = `rgba(${P.ink}, 0.13)`;
          bctx.lineWidth = 0.6;
          bctx.fill();
          bctx.stroke();
          base2DSig = wantBaseSig;
        }
      }

      ctx.clearRect(0, 0, w, h);
      if (base2DCanvas) {
        ctx.drawImage(base2DCanvas, 0, 0, w, h);
      }

      const focusKey = localHoverKeyRef.current || hoveredRef.current || selectedRef.current;

      // Draw only the few active countries per frame
      for (const country of cachedActiveOutlineCountries) {
        const code = country.code.toUpperCase();
        const fw = stepFocusWeight(code, focusKey === code, dt);

        ctx.beginPath();
        for (const poly of country.polygons) {
          for (const ring of poly) {
            for (let i = 0; i < ring.length; i++) {
              const [px, py] = mod.project(ring[i][0], ring[i][1], mw, mh);
              if (i === 0) ctx.moveTo(padX + px, padY + py);
              else ctx.lineTo(padX + px, padY + py);
            }
            ctx.closePath();
          }
        }
        ctx.fillStyle = `rgba(${P.accent}, ${(0.14 + fw * 0.15).toFixed(3)})`;
        ctx.strokeStyle =
          fw > 0.35
            ? `rgba(${P.glow}, ${(0.44 + fw * 0.28).toFixed(3)})`
            : `rgba(${P.accent}, ${(0.44 + fw * 0.26).toFixed(3)})`;
        ctx.lineWidth = 0.75 + fw * 0.25;
        ctx.fill();
        ctx.stroke();
      }

      const anchored: { key: string; x: number; y: number }[] = [];
      for (let i = 0; i < cachedAnchored3D.length; i++) {
        const entry = cachedAnchored3D[i];
        const [px, py] = mod.project(entry.coord[0], entry.coord[1], mw, mh);
        anchored.push({ key: entry.key, x: padX + px, y: padY + py });
      }

      if (regionMap.arcs && anchored.length >= 2) {
        const hub = anchored[0];
        const basePhase = (elapsedSec * 0.32) % 1;
        const trailSteps = 12;
        const trailSpan = 0.17;

        for (let i = 1; i < anchored.length; i++) {
          const peer = anchored[i];
          const mx = (hub.x + peer.x) / 2;
          const my = Math.min(hub.y, peer.y) - Math.min(34, Math.hypot(peer.x - hub.x, peer.y - hub.y) * 0.2);

          ctx.strokeStyle = `rgba(${P.accent}, 0.28)`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hub.x, hub.y);
          ctx.quadraticCurveTo(mx, my, peer.x, peer.y);
          ctx.stroke();

          // Continuous sub-pixel 2D comet + tapered tail
          if (!reducedMotion) {
            const beadT = (basePhase + i * 0.31) % 1;
            const env = Math.pow(Math.sin(beadT * Math.PI), 0.52);

            let prevPt: { x: number; y: number } | null = null;
            for (let k = 0; k <= trailSteps; k++) {
              const frac = k / trailSteps;
              const tt = Math.max(0, beadT - (1 - frac) * trailSpan);
              const pt = evalQuadBezier(hub.x, hub.y, mx, my, peer.x, peer.y, tt);
              if (prevPt) {
                const segAlpha = env * frac * frac * 0.85;
                if (segAlpha > 0.015) {
                  ctx.strokeStyle = `rgba(${P.glow}, ${segAlpha.toFixed(3)})`;
                  ctx.lineWidth = 0.65 + frac * 1.4;
                  ctx.lineCap = "round";
                  ctx.beginPath();
                  ctx.moveTo(prevPt.x, prevPt.y);
                  ctx.lineTo(pt.x, pt.y);
                  ctx.stroke();
                }
              }
              prevPt = pt;
            }

            if (prevPt && env > 0.02) {
              const glowR = 5.2;
              const cometGlow = ctx.createRadialGradient(prevPt.x, prevPt.y, 0.4, prevPt.x, prevPt.y, glowR);
              cometGlow.addColorStop(0, `rgba(${P.hot}, ${(0.78 * env).toFixed(3)})`);
              cometGlow.addColorStop(0.45, `rgba(${P.accent}, ${(0.34 * env).toFixed(3)})`);
              cometGlow.addColorStop(1, `rgba(${P.accent}, 0)`);
              ctx.fillStyle = cometGlow;
              ctx.beginPath();
              ctx.arc(prevPt.x, prevPt.y, glowR, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = `rgba(${P.hot}, ${(0.96 * env).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(prevPt.x, prevPt.y, 1.65, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.6);
      const nextPins: ScreenPin[] = [];
      for (const { key, x, y } of anchored) {
        const fw = stepFocusWeight(key, focusKey === key, dt);
        nextPins.push({
          key,
          x,
          y,
          z: 1,
        });

        const haloR = (5.8 + fw * 2.4) + pulse * 2;
        const glow = ctx.createRadialGradient(x, y, 0.8, x, y, haloR);
        glow.addColorStop(0, `rgba(${P.glow}, ${(0.54 + fw * 0.24).toFixed(3)})`);
        glow.addColorStop(1, `rgba(${P.accent}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = fw > 0.4 ? P.pinHot : P.pin;
        ctx.beginPath();
        ctx.arc(x, y, 2.4 + fw * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      pinsRef.current = nextPins;
    };

    // 本站改动：限帧时按 50ms 的整格要下一帧（和星空同一个格子），不每个刷新周期都要一帧再丢掉。
    let waitId = 0;
    const requestFrame = (paced = false) => {
      // 不带 paced 的请求（拖动、悬停、选中地区）不等节拍：正在等的定时器作废，下一帧就画
      if (!paced && waitId) {
        window.clearTimeout(waitId);
        waitId = 0;
      }
      if (rafId || waitId || !visible || document.hidden) return;
      if (paced) {
        waitId = window.setTimeout(() => {
          waitId = 0;
          requestFrame();
        }, paceDelay());
      } else rafId = requestAnimationFrame(tick);
    };
    const cancelFrame = () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(waitId);
      rafId = 0;
      waitId = 0;
    };
    const tick = (now: number) => {
      rafId = 0;
      if (document.hidden || !visible) return;
      // 拖着地球转的时候逐帧画，松手后回到每秒 20 帧
      const paced = eco && !rotRef.current.dragging;
      if (paced && !reducedMotion && now - lastNow < 28) {
        requestFrame(true);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      if (!reducedMotion) elapsedSec += dt;
      if (is3D) draw3D(dt);
      else draw2D(dt);
      if (!reducedMotion) requestFrame(paced);
    };

    const syncVisibility = () => {
      if (!visible || document.hidden) {
        cancelFrame();
        return;
      }
      lastNow = performance.now();
      requestFrame();
    };
    const onMotionChange = () => {
      reducedMotion = quiet || motion.matches;
      focusWeights.clear();
      rotRef.current.velLon = 0;
      rotRef.current.velLat = 0;
      lastNow = performance.now();
      requestFrame();
    };
    requestFrameRef.current = requestFrame;
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrapRef.current);
    const io = new IntersectionObserver((entries) => {
      const next = entries[entries.length - 1].isIntersecting;
      if (visible === next) return;
      visible = next;
      syncVisibility();
    }, { threshold: 0.02 });
    io.observe(wrapRef.current);
    document.addEventListener("visibilitychange", syncVisibility);
    motion.addEventListener("change", onMotionChange);
    return () => {
      requestFrameRef.current = null;
      cancelFrame();
      document.removeEventListener("visibilitychange", syncVisibility);
      motion.removeEventListener("change", onMotionChange);
      io.disconnect();
      ro.disconnect();
    };
  }, [is3D, regionMap.arcs, rotation, quiet, eco, light]);

  const hitTestPin = (clientX: number, clientY: number): ScreenPin | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: ScreenPin | null = null;
    let bestDist = 18;
    for (const p of pinsRef.current) {
      if (p.z < 0) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    const isTouch = e.pointerType === "touch";
    onInteractionStart();
    const pin = hitTestPin(e.clientX, e.clientY);
    pressRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      key: pin?.key,
      touch: isTouch,
      axis: isTouch ? "pending" : "spin",
    };
    const rot = rotRef.current;
    rot.dragging = !isTouch;
    rot.moved = false;
    rot.lastX = e.clientX;
    rot.lastY = e.clientY;
    rot.velLon = 0;
    rot.velLat = 0;
    if (!isTouch) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!e.isPrimary) return;
    const rot = rotRef.current;
    const press = pressRef.current;
    if (press && press.id === e.pointerId) {
      const totalDx = e.clientX - press.x;
      const totalDy = e.clientY - press.y;
      if (!rot.moved && Math.hypot(totalDx, totalDy) < 6) return;
      if (press.touch && press.axis === "pending") {
        // Yield vertical drags to page scroll; only capture explicit horizontal swipes to spin the globe.
        if (Math.abs(totalDy) >= Math.abs(totalDx) * 0.9) {
          pressRef.current = null;
          rot.dragging = false;
          return;
        }
        press.axis = "spin";
        rot.dragging = true;
        rot.lastX = e.clientX;
        rot.lastY = e.clientY;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if browser already committed the touch to scrolling
        }
      }
      rot.moved = true;
      const dx = e.clientX - rot.lastX;
      const dy = e.clientY - rot.lastY;
      if (is3D) {
        rot.lon = ((rot.lon - dx * 0.45 + 180) % 360) - 180;
        if (!press.touch) {
          rot.lat = Math.max(-45, Math.min(48, rot.lat + dy * 0.35));
          rot.velLat = dy * 8;
        }
        rot.velLon = -dx * 10;
        requestFrameRef.current?.();
      }
      rot.lastX = e.clientX;
      rot.lastY = e.clientY;
      setTipPin(null);
      localHoverKeyRef.current = "";
      return;
    }

    if (e.pointerType === "touch") return;
    const hit = hitTestPin(e.clientX, e.clientY);
    localHoverKeyRef.current = hit ? hit.key : "";
    setTipPin((prev) => {
      if (!hit && !prev) return prev;
      if (hit && prev && hit.key === prev.key && Math.abs(hit.x - prev.x) < 2) return prev;
      return hit;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const press = pressRef.current;
    if (!press || press.id !== e.pointerId) return;
    pressRef.current = null;
    const rot = rotRef.current;
    rot.dragging = false;
    requestFrameRef.current?.();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!rot.moved && press.key && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6
        && hitTestPin(e.clientX, e.clientY)?.key === press.key) {
      localHoverKeyRef.current = "";
      setTipPin(null);
      onSelectRegion(selectedRegion === press.key ? "" : press.key);
    }
  };

  const cancelPress = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pressRef.current?.id !== e.pointerId) return;
    pressRef.current = null;
    rotRef.current.dragging = false;
    localHoverKeyRef.current = "";
    requestFrameRef.current?.();
    setTipPin(null);
  };

  const handlePointerLeave = () => {
    localHoverKeyRef.current = "";
    setTipPin(null);
  };

  const liveTipRegion = tipPin
    ? activeRegions.find((r) => r.key === tipPin.key) ?? null
    : null;

  return (
    <div
      ref={wrapRef}
      className={`cw-globe-stage ${is3D ? "is-3d" : "is-2d"} ${regionMap.hideMobile ? "is-hide-mob" : ""}`}
    >
      <canvas
        ref={canvasRef}
        className={`cw-globe-canvas ${tipPin ? "is-pointer" : is3D ? "is-grab" : ""}`}
        aria-label="全球节点星盘视图"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelPress}
        onLostPointerCapture={cancelPress}
        onPointerLeave={handlePointerLeave}
      />

      {tipPin && liveTipRegion && (
        <div
          className="cw-globe-tip"
          style={{
            left: `${Math.min(Math.max(tipPin.x, 76), 290)}px`,
            top: `${Math.max(12, tipPin.y - 14)}px`,
          }}
        >
          <div className="cw-globe-tip-top">
            <strong>{liveTipRegion.label}</strong>
            <span className="tone-gold">
              {liveTipRegion.online}/{liveTipRegion.total}
            </span>
          </div>
          {regionMap.speed && (
            <div className="cw-globe-tip-spd">
              <span className="tone-gold">↓ {liveTipRegion.inSpeed == null ? "—" : formatSpeed(Math.max(0, liveTipRegion.inSpeed))}</span>
              <span className="tone-ice">↑ {liveTipRegion.outSpeed == null ? "—" : formatSpeed(Math.max(0, liveTipRegion.outSpeed))}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
