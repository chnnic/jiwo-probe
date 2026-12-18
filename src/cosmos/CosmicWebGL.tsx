// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md). Only the settings import was changed.
import { paceDelay, useThemeSettings } from "./cosmos-settings";
import { memo, useEffect, useRef } from "react";

export type NavDirection = "init" | "deep" | "back" | "peer";

interface CosmicWebGLProps {
  routeKey: string;
  navDir: NavDirection;
  pageTransitions: boolean;
}

const STAR_VERT = `
precision highp float;
attribute vec3 a_pos;
attribute float a_size;
attribute vec3 a_color;
attribute float a_phase;

uniform float u_time;
uniform float u_camZ;
uniform float u_warp;
uniform vec2 u_mouse;
uniform vec2 u_res;
uniform float u_dpr;

varying vec3 v_color;
varying float v_alpha;

void main() {
  float depthSpan = 56.0;
  float zRaw = a_pos.z + u_camZ + u_time * 0.16;
  float z = mod(zRaw + 48.0, depthSpan) - 48.0;

  float yaw = (u_mouse.x - 0.5) * 0.16 + sin(u_time * 0.045) * 0.04;
  float pitch = (u_mouse.y - 0.5) * 0.11 + cos(u_time * 0.038) * 0.025;

  float cy = cos(yaw);
  float sy = sin(yaw);
  float x1 = a_pos.x * cy + z * sy;
  float z1 = -a_pos.x * sy + z * cy;

  float cp = cos(pitch);
  float sp = sin(pitch);
  float y2 = a_pos.y * cp - z1 * sp;
  float z2 = a_pos.y * sp + z1 * cp;

  float camDist = 10.5 - z2;
  if (camDist < 0.8) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    v_alpha = 0.0;
    v_color = a_color;
    return;
  }

  float fov = 1.48 + u_warp * 0.03;
  float aspect = u_res.x / max(1.0, u_res.y);
  float px = (x1 * fov) / (camDist * aspect);
  float py = (y2 * fov) / camDist;

  gl_Position = vec4(px, py, 0.0, 1.0);

  float twinkle = 0.78 + 0.22 * sin(u_time * (1.1 + a_phase * 2.2) + a_phase * 62.83);
  float pt = (a_size * (21.0 + u_warp * 2.4) * u_dpr) / camDist;
  gl_PointSize = clamp(pt, 1.15 * u_dpr, 20.0 * u_dpr);

  float farFade = smoothstep(60.0, 14.0, camDist);
  float nearFade = smoothstep(0.8, 4.2, camDist);
  v_alpha = min(1.0, farFade * nearFade * twinkle * (1.0 + u_warp * 0.18));
  v_color = mix(a_color, vec3(0.98, 0.82, 0.54), u_warp * 0.16);
}
`;

const STAR_FRAG = `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c);
  if (d2 > 0.25) discard;

  float core = exp(-d2 * 36.0);
  float halo = exp(-d2 * 8.5) * 0.54;
  float intensity = (core + halo) * v_alpha;
  gl_FragColor = vec4(v_color * intensity, intensity);
}
`;

const NEBULA_VERT = `
precision highp float;
attribute vec3 a_pos;
attribute float a_size;
attribute vec3 a_color;

uniform float u_time;
uniform float u_camZ;
uniform vec2 u_mouse;
uniform vec2 u_res;
uniform float u_dpr;

varying vec3 v_color;
varying float v_alpha;

void main() {
  float depthSpan = 56.0;
  float zRaw = a_pos.z + u_camZ * 0.35 + u_time * 0.06;
  float z = mod(zRaw + 48.0, depthSpan) - 48.0;

  float yaw = (u_mouse.x - 0.5) * 0.09 + sin(u_time * 0.03) * 0.02;
  float pitch = (u_mouse.y - 0.5) * 0.06;

  float cy = cos(yaw);
  float sy = sin(yaw);
  float x1 = a_pos.x * cy + z * sy;
  float z1 = -a_pos.x * sy + z * cy;

  float cp = cos(pitch);
  float sp = sin(pitch);
  float y2 = a_pos.y * cp - z1 * sp;
  float z2 = a_pos.y * sp + z1 * cp;

  float camDist = 11.5 - z2;
  if (camDist < 3.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    v_alpha = 0.0;
    v_color = a_color;
    return;
  }

  float fov = 1.48;
  float aspect = u_res.x / max(1.0, u_res.y);
  gl_Position = vec4((x1 * fov) / (camDist * aspect), (y2 * fov) / camDist, 0.0, 1.0);
  gl_PointSize = clamp((a_size * 520.0 * u_dpr) / camDist, 48.0 * u_dpr, 340.0 * u_dpr);

  float farFade = smoothstep(56.0, 18.0, camDist);
  float nearFade = smoothstep(3.0, 12.0, camDist);
  v_alpha = farFade * nearFade * 0.11;
  v_color = a_color;
}
`;

const NEBULA_FRAG = `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c);
  if (d2 > 0.25) discard;
  float glow = exp(-d2 * 13.0) * v_alpha;
  gl_FragColor = vec4(v_color * glow, glow);
}
`;

const LINE_VERT = `
precision highp float;
attribute vec3 a_pos;
attribute vec3 a_color;
attribute float a_alpha;

uniform float u_time;
uniform float u_camZ;
uniform vec2 u_mouse;
uniform vec2 u_res;
uniform float u_wrap;

varying vec3 v_color;
varying float v_alpha;

void main() {
  float z = a_pos.z;
  if (u_wrap > 0.5) {
    float depthSpan = 56.0;
    float zRaw = a_pos.z + u_camZ + u_time * 0.16;
    z = mod(zRaw + 48.0, depthSpan) - 48.0;
  }

  float yaw = (u_mouse.x - 0.5) * 0.16 + sin(u_time * 0.045) * 0.04;
  float pitch = (u_mouse.y - 0.5) * 0.11 + cos(u_time * 0.038) * 0.025;

  float cy = cos(yaw);
  float sy = sin(yaw);
  float x1 = a_pos.x * cy + z * sy;
  float z1 = -a_pos.x * sy + z * cy;

  float cp = cos(pitch);
  float sp = sin(pitch);
  float y2 = a_pos.y * cp - z1 * sp;
  float z2 = a_pos.y * sp + z1 * cp;

  float camDist = 10.5 - z2;
  if (camDist < 1.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_alpha = 0.0;
    v_color = a_color;
    return;
  }

  float fov = 1.48;
  float aspect = u_res.x / max(1.0, u_res.y);
  gl_Position = vec4((x1 * fov) / (camDist * aspect), (y2 * fov) / camDist, 0.0, 1.0);

  float farFade = smoothstep(54.0, 14.0, camDist);
  float nearFade = smoothstep(1.2, 5.0, camDist);
  v_alpha = farFade * nearFade * a_alpha;
  v_color = a_color;
}
`;

const LINE_FRAG = `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;

void main() {
  gl_FragColor = vec4(v_color * v_alpha, v_alpha);
}
`;

function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  const u = Math.max(1e-6, rng());
  const v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function buildCosmicWebGeometry(starCount: number) {
  const rng = createRng(0x44454a56);
  const stride = 8; // x, y, z, size, r, g, b, phase
  const stars = new Float32Array(starCount * stride);

  // 1. 36 Galactic Cluster Hubs (anchoring 3 luminous clusters in the open right hero space)
  const hubCount = 36;
  const hubs: [number, number, number][] = [
    [9.8, 3.6, -12.5],
    [13.4, -1.2, -19.0],
    [5.2, 5.8, -22.5],
  ];
  for (let i = hubs.length; i < hubCount; i++) {
    const x = (rng() - 0.42) * 34;
    const y = (rng() - 0.5) * 20;
    const z = -46 + (i / hubCount) * 52 + (rng() - 0.5) * 3.5;
    hubs.push([x, y, z]);
  }

  // 2. Connect each hub to 2-3 nearest neighbors (3D Voronoi Cosmic Web bridges)
  const filaments: {
    a: [number, number, number];
    b: [number, number, number];
    ctrl: [number, number, number];
  }[] = [];
  const edgeSet = new Set<string>();

  for (let i = 0; i < hubCount; i++) {
    const dists: { j: number; d: number }[] = [];
    for (let j = 0; j < hubCount; j++) {
      if (i === j) continue;
      const dx = hubs[i][0] - hubs[j][0];
      const dy = hubs[i][1] - hubs[j][1];
      const dz = hubs[i][2] - hubs[j][2];
      dists.push({ j, d: Math.hypot(dx, dy, dz) });
    }
    dists.sort((u, v) => u.d - v.d);
    const links = i % 3 === 0 ? 3 : 2;
    for (let k = 0; k < links && k < dists.length; k++) {
      const j = dists[k].j;
      if (dists[k].d > 22) continue;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      const a = hubs[i];
      const b = hubs[j];
      const bend = 2.6;
      const ctrl: [number, number, number] = [
        (a[0] + b[0]) * 0.5 + (rng() - 0.5) * bend,
        (a[1] + b[1]) * 0.5 + (rng() - 0.5) * bend,
        (a[2] + b[2]) * 0.5 + (rng() - 0.5) * bend,
      ];
      filaments.push({ a, b, ctrl });
    }
  }

  // 3. Populate 3D stars across Cluster Cores, Filament Bridges, and Deep Field
  const clusterCount = Math.floor(starCount * 0.28);
  const filamentCount = Math.floor(starCount * 0.56);

  for (let i = 0; i < starCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let size = 1.0;
    let r = 0.85;
    let g = 0.86;
    let b = 0.94;

    if (i < clusterCount) {
      const h = hubs[i % hubCount];
      const spread = 0.22 + Math.pow(rng(), 2.2) * 2.1;
      x = h[0] + gauss(rng) * spread;
      y = h[1] + gauss(rng) * spread * 0.85;
      z = h[2] + gauss(rng) * spread;

      const coreHeat = Math.exp(-spread * 1.15);
      size = 0.9 + coreHeat * 2.6 + (rng() > 0.96 ? 1.8 : 0);
      r = 0.95 + coreHeat * 0.05;
      g = 0.78 + coreHeat * 0.18;
      b = 0.52 + coreHeat * 0.34;
    } else if (i < clusterCount + filamentCount && filaments.length > 0) {
      const f = filaments[i % filaments.length];
      const t = rng();
      const inv = 1 - t;
      const bx = inv * inv * f.a[0] + 2 * inv * t * f.ctrl[0] + t * t * f.b[0];
      const by = inv * inv * f.a[1] + 2 * inv * t * f.ctrl[1] + t * t * f.b[1];
      const bz = inv * inv * f.a[2] + 2 * inv * t * f.ctrl[2] + t * t * f.b[2];

      const thickness = 0.24 + Math.pow(rng(), 1.6) * 0.95;
      x = bx + gauss(rng) * thickness;
      y = by + gauss(rng) * thickness;
      z = bz + gauss(rng) * thickness;

      size = 0.65 + Math.pow(rng(), 3.0) * 1.9;
      if (rng() > 0.82) {
        r = 0.96;
        g = 0.74;
        b = 0.44;
      } else {
        const cool = rng();
        r = 0.62 + cool * 0.26;
        g = 0.68 + cool * 0.22;
        b = 0.92 + cool * 0.08;
      }
    } else {
      x = (rng() - 0.5) * 44;
      y = (rng() - 0.5) * 28;
      z = -48 + rng() * 56;
      size = 0.55 + Math.pow(rng(), 3.4) * 1.8;
      const warm = rng() > 0.7;
      r = warm ? 0.95 : 0.78;
      g = warm ? 0.82 : 0.83;
      b = warm ? 0.64 : 0.96;
    }

    const base = i * stride;
    stars[base] = x;
    stars[base + 1] = y;
    stars[base + 2] = z;
    stars[base + 3] = size;
    stars[base + 4] = r;
    stars[base + 5] = g;
    stars[base + 6] = b;
    stars[base + 7] = rng();
  }

  // 4. Build 3D Filament Skeleton Lines (sampled Bezier segments that never wrap across seam)
  const segsPerFilament = 7;
  const lineVals: number[] = [];
  for (let fi = 0; fi < filaments.length; fi++) {
    const f = filaments[fi];
    const warmEdge = fi % 3 !== 0;
    const r = warmEdge ? 0.94 : 0.78;
    const g = warmEdge ? 0.71 : 0.8;
    const b = warmEdge ? 0.36 : 0.9;
    const alpha = warmEdge ? 0.13 : 0.085;

    for (let s = 0; s < segsPerFilament; s++) {
      const t0 = s / segsPerFilament;
      const t1 = (s + 1) / segsPerFilament;
      const i0 = 1 - t0;
      const i1 = 1 - t1;
      const x0 = i0 * i0 * f.a[0] + 2 * i0 * t0 * f.ctrl[0] + t0 * t0 * f.b[0];
      const y0 = i0 * i0 * f.a[1] + 2 * i0 * t0 * f.ctrl[1] + t0 * t0 * f.b[1];
      const z0 = i0 * i0 * f.a[2] + 2 * i0 * t0 * f.ctrl[2] + t0 * t0 * f.b[2];
      const x1 = i1 * i1 * f.a[0] + 2 * i1 * t1 * f.ctrl[0] + t1 * t1 * f.b[0];
      const y1 = i1 * i1 * f.a[1] + 2 * i1 * t1 * f.ctrl[1] + t1 * t1 * f.b[1];
      const z1 = i1 * i1 * f.a[2] + 2 * i1 * t1 * f.ctrl[2] + t1 * t1 * f.b[2];

      // Skip segments whose Z endpoints are far apart so modulo wrapping never creates screen-wide lines
      if (Math.abs(z1 - z0) > 6.0) continue;

      const edgeFade0 = Math.sin(t0 * Math.PI) * 0.65 + 0.35;
      const edgeFade1 = Math.sin(t1 * Math.PI) * 0.65 + 0.35;

      lineVals.push(x0, y0, z0, r, g, b, alpha * edgeFade0);
      lineVals.push(x1, y1, z1, r, g, b, alpha * edgeFade1);
    }
  }

  // 5. Build Soft Deep-Space Nebula Dust Clouds (8 gentle atmospheric nodes)
  const nebulaList: [number, number, number, number, number, number, number][] = [
    [10.2, 3.8, -14.0, 2.2, 0.94, 0.68, 0.34],
    [13.8, -1.5, -21.0, 2.5, 0.88, 0.54, 0.28],
    [5.8, 5.5, -25.0, 2.1, 0.72, 0.74, 0.88],
    [-8.5, -4.2, -28.0, 2.4, 0.92, 0.66, 0.36],
    [11.5, 6.0, -34.0, 2.6, 0.78, 0.72, 0.64],
    [2.0, -6.5, -18.0, 2.0, 0.82, 0.62, 0.38],
    [-11.0, 5.0, -38.0, 2.3, 0.68, 0.72, 0.9],
    [8.2, -5.2, -42.0, 2.4, 0.95, 0.64, 0.32],
  ];
  const nebulae = new Float32Array(nebulaList.length * 7);
  nebulaList.forEach((n, idx) => {
    const o = idx * 7;
    nebulae[o] = n[0];
    nebulae[o + 1] = n[1];
    nebulae[o + 2] = n[2];
    nebulae[o + 3] = n[3];
    nebulae[o + 4] = n[4];
    nebulae[o + 5] = n[5];
    nebulae[o + 6] = n[6];
  });

  return {
    stars,
    lines: new Float32Array(lineVals),
    lineVertexCount: lineVals.length / 7,
    nebulae,
    nebulaCount: nebulaList.length,
  };
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGLRenderingContext, vSrc: string, fSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

interface MeteorState {
  active: boolean;
  startAt: number;
  duration: number;
  nextAt: number;
  x0: number;
  y0: number;
  z0: number;
  vx: number;
  vy: number;
  vz: number;
}

export const CosmicWebGL = memo(function CosmicWebGL({ routeKey, navDir, pageTransitions }: CosmicWebGLProps) {
  const { quiet, sparse, eco, drift, light } = useThemeSettings();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const depthTextRef = useRef<HTMLSpanElement | null>(null);
  const warpCallbackRef = useRef<((dir: NavDirection, animate: boolean) => void) | null>(null);
  const prevRouteRef = useRef<string>(routeKey);

  // Trigger directional cosmic camera impulse on every route transition
  useEffect(() => {
    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      warpCallbackRef.current?.(navDir, pageTransitions);
    }
  }, [routeKey, navDir, pageTransitions]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = quiet || motion.matches;
    const isNarrow = window.innerWidth <= 780;
    const starCount = (isNarrow ? 15000 : 28000) * (sparse || eco ? 0.5 : 1);
    const geom = buildCosmicWebGeometry(starCount);

    let starProg: WebGLProgram | null = null;
    let nebulaProg: WebGLProgram | null = null;
    let lineProg: WebGLProgram | null = null;
    let starVbo: WebGLBuffer | null = null;
    let nebulaVbo: WebGLBuffer | null = null;
    let lineVbo: WebGLBuffer | null = null;
    let meteorVbo: WebGLBuffer | null = null;

    let sPos = -1, sSize = -1, sColor = -1, sPhase = -1;
    let sTime: WebGLUniformLocation | null = null;
    let sCamZ: WebGLUniformLocation | null = null;
    let sWarp: WebGLUniformLocation | null = null;
    let sMouse: WebGLUniformLocation | null = null;
    let sRes: WebGLUniformLocation | null = null;
    let sDpr: WebGLUniformLocation | null = null;

    let nPos = -1, nSize = -1, nColor = -1;
    let nTime: WebGLUniformLocation | null = null;
    let nCamZ: WebGLUniformLocation | null = null;
    let nMouse: WebGLUniformLocation | null = null;
    let nRes: WebGLUniformLocation | null = null;
    let nDpr: WebGLUniformLocation | null = null;

    let lPos = -1, lColor = -1, lAlpha = -1;
    let lTime: WebGLUniformLocation | null = null;
    let lCamZ: WebGLUniformLocation | null = null;
    let lMouse: WebGLUniformLocation | null = null;
    let lRes: WebGLUniformLocation | null = null;
    let lWrap: WebGLUniformLocation | null = null;

    const meteorData = new Float32Array(14);
    let contextLost = false;

    const initResources = (): boolean => {
      // 本站改动（浅色模式）：深色是往黑底上叠加发光；浅色改成从纸色里减掉颜色，星星画成墨点。
      // 减的是星色的补色（1 - 0.5 × 星色），落在纸上就是同一色相的深色。
      const ink = (source: string) => light ? source.replace("vec4(v_color *", "vec4((vec3(1.0) - v_color * 0.5) *") : source;
      starProg = createProgram(gl, STAR_VERT, ink(STAR_FRAG));
      nebulaProg = createProgram(gl, NEBULA_VERT, ink(NEBULA_FRAG));
      lineProg = createProgram(gl, LINE_VERT, ink(LINE_FRAG));
      if (!starProg || !nebulaProg || !lineProg) return false;

      starVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, starVbo);
      gl.bufferData(gl.ARRAY_BUFFER, geom.stars, gl.STATIC_DRAW);

      nebulaVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, nebulaVbo);
      gl.bufferData(gl.ARRAY_BUFFER, geom.nebulae, gl.STATIC_DRAW);

      lineVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo);
      gl.bufferData(gl.ARRAY_BUFFER, geom.lines, gl.STATIC_DRAW);

      meteorVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, meteorVbo);
      gl.bufferData(gl.ARRAY_BUFFER, meteorData, gl.DYNAMIC_DRAW);

      sPos = gl.getAttribLocation(starProg, "a_pos");
      sSize = gl.getAttribLocation(starProg, "a_size");
      sColor = gl.getAttribLocation(starProg, "a_color");
      sPhase = gl.getAttribLocation(starProg, "a_phase");
      sTime = gl.getUniformLocation(starProg, "u_time");
      sCamZ = gl.getUniformLocation(starProg, "u_camZ");
      sWarp = gl.getUniformLocation(starProg, "u_warp");
      sMouse = gl.getUniformLocation(starProg, "u_mouse");
      sRes = gl.getUniformLocation(starProg, "u_res");
      sDpr = gl.getUniformLocation(starProg, "u_dpr");

      nPos = gl.getAttribLocation(nebulaProg, "a_pos");
      nSize = gl.getAttribLocation(nebulaProg, "a_size");
      nColor = gl.getAttribLocation(nebulaProg, "a_color");
      nTime = gl.getUniformLocation(nebulaProg, "u_time");
      nCamZ = gl.getUniformLocation(nebulaProg, "u_camZ");
      nMouse = gl.getUniformLocation(nebulaProg, "u_mouse");
      nRes = gl.getUniformLocation(nebulaProg, "u_res");
      nDpr = gl.getUniformLocation(nebulaProg, "u_dpr");

      lPos = gl.getAttribLocation(lineProg, "a_pos");
      lColor = gl.getAttribLocation(lineProg, "a_color");
      lAlpha = gl.getAttribLocation(lineProg, "a_alpha");
      lTime = gl.getUniformLocation(lineProg, "u_time");
      lCamZ = gl.getUniformLocation(lineProg, "u_camZ");
      lMouse = gl.getUniformLocation(lineProg, "u_mouse");
      lRes = gl.getUniformLocation(lineProg, "u_res");
      lWrap = gl.getUniformLocation(lineProg, "u_wrap");

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      if (light) {
        gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
        gl.clearColor(0.961, 0.949, 0.922, 1.0);
      } else {
        gl.blendEquation(gl.FUNC_ADD);
        gl.clearColor(0.039, 0.039, 0.043, 1.0);
      }
      return true;
    };

    if (!initResources()) return;

    let lastCssW = 0;
    let lastCssH = 0;
    let lastDpr = 0;

    const resize = (force = false) => {
      const cw = window.innerWidth;
      const ch = window.innerHeight;
      const dpr = Math.min(eco ? 1 : 1.5, window.devicePixelRatio || 1);
      // Ignore mobile browser address-bar height jitters when viewport width is unchanged
      if (!force && lastCssW === cw && lastDpr === dpr &&
          (lastCssH === ch || (cw <= 780 && Math.abs(ch - lastCssH) < 160))) {
        return;
      }
      lastCssW = cw;
      lastCssH = ch;
      lastDpr = dpr;
      const w = Math.max(320, Math.round(cw * dpr));
      const h = Math.max(320, Math.round(ch * dpr));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      // These uniforms persist until resize or context restoration.
      gl.useProgram(nebulaProg);
      gl.uniform2f(nRes, w, h);
      gl.uniform1f(nDpr, dpr);
      gl.useProgram(lineProg);
      gl.uniform2f(lRes, w, h);
      gl.useProgram(starProg);
      gl.uniform2f(sRes, w, h);
      gl.uniform1f(sDpr, dpr);
    };
    resize(true);

    // Delta-based Z-depth camera: smooth initial aperture focus-in + immune to route scrollTo(0) rewind
    const state = {
      camZ: (window.scrollY || 0) * 0.011 - (reducedMotion ? 0 : 1.2),
      targetCamZ: (window.scrollY || 0) * 0.011,
      warp: 0,
      warpTarget: reducedMotion ? 0 : 0.35,
      lastScrollY: window.scrollY || 0,
      ignoreScrollUntil: 0,
      mx: 0.5,
      my: 0.5,
      tmx: 0.5,
      tmy: 0.5,
    };

    warpCallbackRef.current = (dir, animate) => {
      state.lastScrollY = window.scrollY;
      state.ignoreScrollUntil = performance.now() + 260;
      if (!animate || reducedMotion || window.innerWidth <= 780) return;
      // Bounded expressive starfield glide from current camZ so route changes feel lush without runaway depth.
      if (dir === "deep") {
        state.targetCamZ = state.camZ + 1.5;
        state.warpTarget = 0.58;
      } else if (dir === "back") {
        state.targetCamZ = state.camZ - 0.8;
        state.warpTarget = 0.34;
      } else {
        state.targetCamZ = state.camZ + 1.05;
        state.warpTarget = 0.45;
      }
    };

    const onScroll = () => {
      const y = window.scrollY || 0;
      if (reducedMotion || performance.now() < state.ignoreScrollUntil) {
        state.lastScrollY = y;
        return;
      }
      const delta = y - state.lastScrollY;
      state.lastScrollY = y;
      // Guard against huge instant browser scroll jumps on route change
      if (Math.abs(delta) > 900 && y === 0) return;
      state.targetCamZ += delta * 0.011;
      requestRender();
    };

    let hoveringChart = false;
    let chartHoverUntil = 0;

    const onPointerMove = (e: PointerEvent) => {
      // Mouse-only parallax: touch taps on mobile should never yank the 3D starfield camera.
      // Pause parallax target updates & gently pace background draws while sweeping interactive charts/bars.
      if (reducedMotion || e.pointerType !== "mouse") return;
      const target = e.target;
      const inChart = Boolean(
        target instanceof Element &&
          target.closest(
            "[data-chart-hover-guard], .chart-plot-interactive, .cw-thist-bars, .uptime-bars, .aura-nq-fleet-bars",
          ),
      );
      if (inChart) {
        hoveringChart = true;
        chartHoverUntil = performance.now() + 360;
        return;
      }
      hoveringChart = false;
      state.tmx = e.clientX / Math.max(1, window.innerWidth);
      state.tmy = e.clientY / Math.max(1, window.innerHeight);
      requestRender();
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
      if (initResources()) {
        resize(true);
        requestRender();
      }
    };

    const onResize = () => {
      resize(false);
      requestRender();
    };

    const meteor: MeteorState = {
      active: false,
      startAt: 0,
      duration: 0.9,
      nextAt: 3.4,
      x0: 0,
      y0: 0,
      z0: -14,
      vx: -9,
      vy: -4.2,
      vz: 2.5,
    };

    let rafId = 0;
    let elapsed = 0;
    let lastRenderAt = 0;
    let lastHudUpdate = -1;

    // 本站改动：限帧时按 50ms 的整格要下一帧。原写法每个刷新周期都要一帧再丢掉，页面不动也有 60 个主线程帧；
    // 星空和地球都对齐同一个格子，两边落在同一帧里。不带 paced 的请求（滚动、切页、鼠标移动、窗口变化）
    // 不等这个格子：正在等的定时器作废，下一帧就画。
    let waitId = 0;
    function requestRender(paced = false) {
      if (!paced && waitId) {
        window.clearTimeout(waitId);
        waitId = 0;
      }
      if (rafId || waitId || document.hidden || contextLost) return;
      if (paced) {
        waitId = window.setTimeout(() => {
          waitId = 0;
          requestRender();
        }, paceDelay());
      } else rafId = window.requestAnimationFrame(render);
    }
    function cancelRender() {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(waitId);
      rafId = 0;
      waitId = 0;
    }

    const render = (now: number) => {
      rafId = 0;
      if (document.hidden || contextLost || !starProg || !nebulaProg || !lineProg) return;
      // Adaptive frame pacing: full 60fps during scroll/warp/mouse-parallax/meteor, 30fps when serene,
      // and gentle ~20fps while actively sweeping charts/bars so tooltip updates keep full frame budget.
      const isRouteMoving =
        Math.abs(state.targetCamZ - state.camZ) > 0.012 ||
        state.warp > 0.006 ||
        state.warpTarget > 0.006;
      // 本站改动：省电档只在镜头静止时限到每秒 20 帧。镜头跟着滚动、切页或鼠标在动的时候逐帧画，
      // 否则星星一顿一顿地跳（镜头每帧都在走，画面却 50ms 才更新一次）。
      const cameraMoving =
        isRouteMoving ||
        Math.abs(state.tmx - state.mx) > 0.0025 ||
        Math.abs(state.tmy - state.my) > 0.0025;
      const paced = eco && !reducedMotion && !cameraMoving;
      // 节拍本身保证了约 50ms 的间隔；这里只挡事件触发的重复请求。阈值不能贴近 50ms：
      // 定时器到点后要等下一个刷新周期，两次间隔会在 33～67ms 之间摆动，卡 40ms 会隔三差五漏掉一格。
      const throttled = paced && lastRenderAt > 0 && now - lastRenderAt < 28;
      if (!reducedMotion) requestRender(paced);
      if (throttled) return;
      const chartPaced = hoveringChart && now < chartHoverUntil && !isRouteMoving;
      if (!reducedMotion && lastRenderAt && chartPaced && now - lastRenderAt < 48) return;

      const isInteractive =
        isRouteMoving ||
        Math.abs(state.tmx - state.mx) > 0.0025 ||
        Math.abs(state.tmy - state.my) > 0.0025 ||
        meteor.active;
      if (!reducedMotion && lastRenderAt && !isInteractive && now - lastRenderAt < 31) return;

      const dt = reducedMotion ? 0 : lastRenderAt ? Math.min(0.06, (now - lastRenderAt) / 1000) : 0.016;
      lastRenderAt = now;
      elapsed += dt * drift;

      const camAlpha = 1 - Math.exp(-dt * 4.2);
      state.camZ += (state.targetCamZ - state.camZ) * camAlpha;
      state.warpTarget *= Math.exp(-dt * 4.6);
      if (state.warpTarget < 0.002) state.warpTarget = 0;
      state.warp += (state.warpTarget - state.warp) * (1 - Math.exp(-dt * 9.5));
      if (state.warp < 0.002 && state.warpTarget === 0) state.warp = 0;
      const mouseAlpha = 1 - Math.exp(-dt * 3.8);
      state.mx += (state.tmx - state.mx) * mouseAlpha;
      state.my += (state.tmy - state.my) * mouseAlpha;

      // Update microscopic astronomical Z-DEPTH HUD at ~10Hz (zero React overhead)
      if (depthTextRef.current && elapsed - lastHudUpdate > 0.1) {
        lastHudUpdate = elapsed;
        const mly = 12.4 + Math.abs((state.camZ + elapsed * 0.16) * 1.35);
        const label = `${mly.toFixed(1)} MLy`;
        if (depthTextRef.current.textContent !== label) depthTextRef.current.textContent = label;
      }

      gl.clear(gl.COLOR_BUFFER_BIT);

      // Pass 1: Soft Deep-Space Nebula Dust Clouds
      gl.useProgram(nebulaProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, nebulaVbo);
      gl.enableVertexAttribArray(nPos);
      gl.vertexAttribPointer(nPos, 3, gl.FLOAT, false, 7 * 4, 0);
      gl.enableVertexAttribArray(nSize);
      gl.vertexAttribPointer(nSize, 1, gl.FLOAT, false, 7 * 4, 3 * 4);
      gl.enableVertexAttribArray(nColor);
      gl.vertexAttribPointer(nColor, 3, gl.FLOAT, false, 7 * 4, 4 * 4);
      gl.uniform1f(nTime, elapsed);
      gl.uniform1f(nCamZ, state.camZ);
      gl.uniform2f(nMouse, state.mx, state.my);
      gl.drawArrays(gl.POINTS, 0, geom.nebulaCount);
      gl.disableVertexAttribArray(nPos);
      gl.disableVertexAttribArray(nSize);
      gl.disableVertexAttribArray(nColor);

      // Pass 2: 3D Cosmic Web Filament Skeleton Lines
      if (geom.lineVertexCount > 0) {
        gl.useProgram(lineProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo);
        gl.enableVertexAttribArray(lPos);
        gl.vertexAttribPointer(lPos, 3, gl.FLOAT, false, 7 * 4, 0);
        gl.enableVertexAttribArray(lColor);
        gl.vertexAttribPointer(lColor, 3, gl.FLOAT, false, 7 * 4, 3 * 4);
        gl.enableVertexAttribArray(lAlpha);
        gl.vertexAttribPointer(lAlpha, 1, gl.FLOAT, false, 7 * 4, 6 * 4);
        gl.uniform1f(lTime, elapsed);
        gl.uniform1f(lCamZ, state.camZ);
        gl.uniform2f(lMouse, state.mx, state.my);
        gl.uniform1f(lWrap, 1.0);
        gl.drawArrays(gl.LINES, 0, geom.lineVertexCount);
        gl.disableVertexAttribArray(lPos);
        gl.disableVertexAttribArray(lColor);
        gl.disableVertexAttribArray(lAlpha);
      }

      // Pass 3: 3D Stars
      gl.useProgram(starProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, starVbo);
      gl.enableVertexAttribArray(sPos);
      gl.vertexAttribPointer(sPos, 3, gl.FLOAT, false, 8 * 4, 0);
      gl.enableVertexAttribArray(sSize);
      gl.vertexAttribPointer(sSize, 1, gl.FLOAT, false, 8 * 4, 3 * 4);
      gl.enableVertexAttribArray(sColor);
      gl.vertexAttribPointer(sColor, 3, gl.FLOAT, false, 8 * 4, 4 * 4);
      gl.enableVertexAttribArray(sPhase);
      gl.vertexAttribPointer(sPhase, 1, gl.FLOAT, false, 8 * 4, 7 * 4);
      gl.uniform1f(sTime, elapsed);
      gl.uniform1f(sCamZ, state.camZ);
      gl.uniform1f(sWarp, state.warp);
      gl.uniform2f(sMouse, state.mx, state.my);
      gl.drawArrays(gl.POINTS, 0, starCount);
      gl.disableVertexAttribArray(sPos);
      gl.disableVertexAttribArray(sSize);
      gl.disableVertexAttribArray(sColor);
      gl.disableVertexAttribArray(sPhase);

      // Pass 4: Occasional Warm Ivory-Gold Shooting Star
      if (!reducedMotion && !meteor.active && elapsed >= meteor.nextAt) {
        meteor.active = true;
        meteor.startAt = elapsed;
        meteor.duration = 0.72 + Math.random() * 0.35;
        meteor.nextAt = elapsed + 5.0 + Math.random() * 4.5;
        meteor.x0 = 4 + Math.random() * 14;
        meteor.y0 = 4 + Math.random() * 7;
        meteor.z0 = -10 - Math.random() * 12;
        meteor.vx = -14 - Math.random() * 7;
        meteor.vy = -5.5 - Math.random() * 3.5;
        meteor.vz = 2.0 + Math.random() * 2.5;
      }

      if (meteor.active) {
        const p = (elapsed - meteor.startAt) / meteor.duration;
        if (p >= 1) {
          meteor.active = false;
        } else {
          const headT = p;
          const tailT = Math.max(0, p - 0.24);
          const env = Math.sin(p * Math.PI);

          // Head (incandescent ivory-gold)
          meteorData[0] = meteor.x0 + meteor.vx * headT;
          meteorData[1] = meteor.y0 + meteor.vy * headT;
          meteorData[2] = meteor.z0 + meteor.vz * headT;
          meteorData[3] = 0.99;
          meteorData[4] = 0.94;
          meteorData[5] = 0.82;
          meteorData[6] = 0.85 * env;

          // Tail (fading ember gold)
          meteorData[7] = meteor.x0 + meteor.vx * tailT;
          meteorData[8] = meteor.y0 + meteor.vy * tailT;
          meteorData[9] = meteor.z0 + meteor.vz * tailT;
          meteorData[10] = 0.94;
          meteorData[11] = 0.68;
          meteorData[12] = 0.32;
          meteorData[13] = 0.0;

          gl.useProgram(lineProg);
          gl.bindBuffer(gl.ARRAY_BUFFER, meteorVbo);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, meteorData);
          gl.enableVertexAttribArray(lPos);
          gl.vertexAttribPointer(lPos, 3, gl.FLOAT, false, 7 * 4, 0);
          gl.enableVertexAttribArray(lColor);
          gl.vertexAttribPointer(lColor, 3, gl.FLOAT, false, 7 * 4, 3 * 4);
          gl.enableVertexAttribArray(lAlpha);
          gl.vertexAttribPointer(lAlpha, 1, gl.FLOAT, false, 7 * 4, 6 * 4);
          gl.uniform1f(lTime, elapsed);
          gl.uniform1f(lCamZ, 0.0);
          gl.uniform2f(lMouse, state.mx, state.my);
          gl.uniform1f(lWrap, 0.0);
          gl.drawArrays(gl.LINES, 0, 2);
          gl.disableVertexAttribArray(lPos);
          gl.disableVertexAttribArray(lColor);
          gl.disableVertexAttribArray(lAlpha);
        }
      }
    };

    const onMotionChange = () => {
      reducedMotion = quiet || motion.matches;
      if (reducedMotion) {
        state.targetCamZ = state.camZ;
        state.tmx = state.mx;
        state.tmy = state.my;
        state.warp = state.warpTarget = 0;
        meteor.active = false;
      }
      lastRenderAt = 0;
      requestRender();
    };

    const onVisibilityChange = () => {
      lastRenderAt = 0;
      if (document.hidden) cancelRender();
      requestRender();
    };

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    motion.addEventListener("change", onMotionChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    requestRender();

    return () => {
      warpCallbackRef.current = null;
      cancelRender();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      motion.removeEventListener("change", onMotionChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (starVbo) gl.deleteBuffer(starVbo);
      if (nebulaVbo) gl.deleteBuffer(nebulaVbo);
      if (lineVbo) gl.deleteBuffer(lineVbo);
      if (meteorVbo) gl.deleteBuffer(meteorVbo);
      if (starProg) gl.deleteProgram(starProg);
      if (nebulaProg) gl.deleteProgram(nebulaProg);
      if (lineProg) gl.deleteProgram(lineProg);
    };
  }, [quiet, sparse, eco, drift, light]);

  return (
    <div className="cw-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="cw-canvas" />
      <span className="cw-frame-corner is-tl" />
      <span className="cw-frame-corner is-tr" />
      <span className="cw-frame-corner is-bl" />
      <span className="cw-frame-corner is-br" />
      <div className="cw-depth-hud">
        <span className="cw-depth-dot" />
        <span>Z-DEPTH</span>
        <span ref={depthTextRef} className="cw-depth-val">12.4 MLy</span>
      </div>
    </div>
  );
});
