import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  type FrameInfo,
  type SharedValue,
  useAnimatedProps,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";

/*
 * Mobile counterpart of the website's globe scene (cinema/stage/GlobeWorld).
 * A dark globe with the real dusk terminator for "now", land drawn as a quiet
 * dot matrix, a gold band along the sunset line, lanterns lighting one after
 * another and an optional thread of light between two cities.
 *
 * Land dots are rasterised once at module load. Every frame a UI-thread
 * worklet rotates them (orthographic), culls the far side and writes a handful
 * of SVG path strings (one per brightness bucket), so React never re-renders
 * while the globe turns.
 */

export type GlobePoint = { lat: number; lng: number; label?: string };

export type GlobeProps = {
  /** Square size in px. */
  size: number;
  /** Cities to light up, in order. */
  lanterns?: GlobePoint[];
  /** Thread of light drawn progressively along the great circle. */
  arc?: { from: GlobePoint; to: GlobePoint } | null;
  /** Several threads (e.g. from you to tonight's busiest cities), drawn one after another. */
  arcs?: { from: GlobePoint; to: GlobePoint }[];
  /** Point to centre on initially (default Toronto). */
  focus?: GlobePoint;
  /** Slow auto-rotation, about one revolution a minute. Default true. */
  autoRotate?: boolean;
  /** Pan to spin with inertia. Default true. */
  interactive?: boolean;
  /** Stop all per-frame work (off screen, while the page scrolls, behind another screen). */
  paused?: boolean;
};

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const DEG = Math.PI / 180;
const INK = "#091e26";
const DEEP = "#0f3842";
const GOLD = "#f3ab3f";
const GOLD_PALE = "#ffd893";
const DAY_DOT = "#a3d2d3";
const NIGHT_DOT = "#3e6f78";
const RIM = "#6cbfcb";
const STAR = "#e8f2f1";

/** One revolution per 60 s. */
const SPIN = (2 * Math.PI) / 60;
const LAND_SPACING_DEG = 2.9;

const ARC_START = 0.5;
const ARC_DURATION = 2.6;
/** Delay between successive threads when several are drawn. */
const ARC_STAGGER = 0.75;
const MAX_ARCS = 6;
const LANTERN_START = 1.2;
const LANTERN_STEP = 0.55;
const LANTERN_RAMP = 0.9;
/** Clock value used under reduced motion: everything already lit. */
const SETTLED_TIME = 10_000;

const ACCESSIBILITY_LABEL =
  "A globe at dusk with lanterns lit in cities where iftar tables are open";

const TORONTO: GlobePoint = { lat: 43.65, lng: -79.38, label: "Toronto" };

const DEFAULT_LANTERNS: GlobePoint[] = [
  TORONTO,
  { lat: 51.51, lng: -0.13, label: "London" },
  { lat: 41.01, lng: 28.98, label: "Istanbul" },
  { lat: 30.04, lng: 31.24, label: "Cairo" },
  { lat: 3.14, lng: 101.69, label: "Kuala Lumpur" },
  { lat: -6.21, lng: 106.85, label: "Jakarta" },
  { lat: 6.52, lng: 3.38, label: "Lagos" },
  { lat: 24.86, lng: 67.01, label: "Karachi" },
  { lat: 25.2, lng: 55.27, label: "Dubai" },
];

// Coarse continent outlines [lng, lat]. Decorative, not cartographic.
// Copied verbatim from the website's GlobeWorld scene.
const LAND: [number, number][][] = [
  // North & Central America
  [[-168, 66], [-162, 70], [-140, 70], [-125, 70], [-95, 72], [-80, 73], [-62, 66], [-55, 52], [-66, 45], [-70, 42], [-76, 35], [-81, 31], [-80, 25], [-82, 29], [-90, 30], [-97, 27], [-97, 21], [-92, 18], [-87, 21], [-88, 16], [-83, 10], [-79, 9], [-80, 7], [-85, 11], [-92, 14], [-105, 20], [-110, 24], [-112, 30], [-117, 32], [-122, 37], [-124, 42], [-124, 48], [-130, 55], [-140, 60], [-152, 58], [-158, 56], [-165, 60]],
  [[-73, 78], [-60, 82], [-30, 83], [-20, 80], [-20, 72], [-30, 68], [-42, 60], [-50, 64], [-55, 70], [-68, 76]],
  [[-85, 22], [-74, 20], [-77, 20], [-84, 21.5]],
  // South America
  [[-80, 9], [-72, 12], [-62, 11], [-52, 5], [-35, -5], [-38, -13], [-40, -22], [-48, -26], [-53, -34], [-58, -38], [-65, -42], [-68, -50], [-70, -55], [-75, -50], [-73, -40], [-71, -30], [-70, -18], [-76, -14], [-81, -6], [-80, 0], [-78, 3]],
  // Africa
  [[-17, 15], [-17, 21], [-13, 28], [-6, 35], [10, 37], [11, 33], [20, 31], [32, 31], [34, 28], [43, 12], [51, 12], [42, -1], [40, -10], [35, -24], [27, -34], [20, -35], [15, -27], [12, -18], [13, -8], [9, -1], [9, 4], [0, 5], [-8, 4], [-13, 8]],
  [[44, -25], [47, -25], [50, -15], [49, -12], [44, -17]],
  // Eurasia
  [[-10, 36], [-9, 43], [-2, 44], [-5, 48], [2, 51], [8, 54], [10, 58], [5, 62], [14, 67], [22, 71], [30, 70], [42, 68], [60, 70], [70, 73], [80, 73], [100, 78], [112, 74], [130, 72], [140, 72], [160, 70], [180, 68], [180, 62], [163, 60], [155, 58], [142, 59], [136, 54], [141, 48], [135, 43], [128, 39], [126, 35], [121, 31], [121, 25], [110, 20], [106, 18], [109, 12], [105, 9], [100, 13], [101, 4], [104, 1], [98, 8], [98, 16], [94, 17], [90, 22], [87, 21], [80, 15], [77, 8], [73, 17], [72, 21], [67, 25], [58, 25], [59, 22], [55, 17], [45, 13], [43, 14], [39, 21], [35, 28], [34, 31], [36, 36], [30, 37], [26, 40], [23, 40], [22, 37], [20, 40], [19, 42], [14, 45], [16, 41], [18, 40], [16, 38], [12, 42], [9, 44], [3, 43], [0, 40], [-2, 37], [-6, 36]],
  [[-5, 50], [1, 51], [2, 53], [-2, 56], [-2, 58], [-5, 58.5], [-6, 56], [-5, 54], [-3, 53], [-5, 52]],
  [[-10, 52], [-6, 52], [-6, 55], [-8, 55], [-10, 54]],
  [[-24, 64], [-14, 64], [-14, 66], [-22, 66.5]],
  [[130, 31], [132, 34], [135, 34], [140, 35], [141, 38], [142, 42], [145, 44], [141, 45], [140, 41], [139, 38], [136, 36], [132, 35.5]],
  [[95, 5], [98, 4], [106, -6], [104, -6], [99, 0]],
  [[105, -6], [114, -7], [114, -8.5], [105, -7]],
  [[109, 2], [117, 7], [119, 5], [116, -4], [110, -3]],
  [[131, -1], [141, -3], [150, -10], [143, -9], [138, -8], [132, -4]],
  [[120, 18], [122, 18], [126, 7], [122, 7]],
  [[80, 9.5], [82, 7], [80, 6]],
  // Australia & NZ
  [[114, -22], [122, -18], [130, -12], [137, -12], [136, -15], [141, -11], [146, -19], [153, -25], [151, -34], [146, -39], [140, -38], [135, -35], [130, -32], [115, -34], [115, -30]],
  [[172, -34], [178, -38], [175, -41], [170, -46], [167, -46], [172, -41]],
  // Antarctica
  [[-180, -70], [180, -70], [180, -90], [-180, -90]],
];

// ---------------------------------------------------------------------------
// Module-load precomputation (JS thread, once)
// ---------------------------------------------------------------------------

/** Unit vector: x east at lng 90, y north, z toward the viewer at lng 0. */
function toUnit(lat: number, lng: number): [number, number, number] {
  const la = lat * DEG;
  const lo = lng * DEG;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
}

function insidePolygon(lng: number, lat: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Rasterise LAND on an equal-area-ish lat/lng grid (cos(lat)-adjusted columns). */
function rasteriseLand(spacing: number): Float32Array {
  const boxes = LAND.map((poly) => {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of poly) {
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    return { poly, minLng, maxLng, minLat, maxLat };
  });
  const out: number[] = [];
  for (let lat = -90 + spacing / 2; lat < 90; lat += spacing) {
    const cols = Math.max(1, Math.round((360 * Math.cos(lat * DEG)) / spacing));
    for (let j = 0; j < cols; j++) {
      const lng = -180 + ((j + 0.5) * 360) / cols;
      const onLand = boxes.some(
        (b) =>
          lng >= b.minLng &&
          lng <= b.maxLng &&
          lat >= b.minLat &&
          lat <= b.maxLat &&
          insidePolygon(lng, lat, b.poly),
      );
      if (onLand) out.push(...toUnit(lat, lng));
    }
  }
  return Float32Array.from(out);
}

const LAND_DOTS = rasteriseLand(LAND_SPACING_DEG);
/** Plain array copy for worklet closures (cheap, safe to serialise). */
const LAND_DOT_LIST: number[] = Array.from(LAND_DOTS);
/** Number of land dots on the whole sphere (~1.5k; about half are drawn). */
export const GLOBE_LAND_DOT_COUNT = LAND_DOTS.length / 3;

/**
 * Subsolar point for a date, as an orthonormal basis:
 * [sun(3), east-at-subsolar(3), sun x east(3)]. Good to a degree or so.
 */
function sunBasis(date: Date): number[] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (date.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const b = (2 * Math.PI * (day - 81)) / 364;
  const eotMinutes = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const utcH =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const lng = -15 * (utcH - 12 + eotMinutes / 60);
  const [sx, sy, sz] = toUnit(decl, lng);
  // east = normalize(northPole x sun)
  const el = Math.hypot(sz, sx) || 1;
  const ex = sz / el;
  const ey = 0;
  const ez = -sx / el;
  // n = sun x east
  const nx = sy * ez - sz * ey;
  const ny = sz * ex - sx * ez;
  const nz = sx * ey - sy * ex;
  return [sx, sy, sz, ex, ey, ez, nx, ny, nz];
}

// ---------------------------------------------------------------------------
// Worklets (UI thread)
// ---------------------------------------------------------------------------

type GlobePaths = {
  day: string;
  dayLimb: string;
  night: string;
  nightLimb: string;
  gold: string;
  goldSoft: string;
  dusk: string;
};

type ArcFrame = {
  d: string;
  hx: number;
  hy: number;
  head: number;
  ax: number;
  ay: number;
  av: number;
  bx: number;
  by: number;
  bv: number;
};

function clamp01(v: number): number {
  "worklet";
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a: number, b: number, v: number): number {
  "worklet";
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  "worklet";
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function r1(v: number): number {
  "worklet";
  return Math.round(v * 10) / 10;
}

/** Rotate a world vector into view space: [right, up, toward viewer]. */
function rotate(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
): [number, number, number] {
  "worklet";
  const cY = Math.cos(yaw);
  const sY = Math.sin(yaw);
  const cP = Math.cos(pitch);
  const sP = Math.sin(pitch);
  const z1 = z * cY + x * sY;
  return [x * cY - z * sY, y * cP - z1 * sP, y * sP + z1 * cP];
}

/** Bucket visible land dots by light and build one path string per bucket. */
function buildPaths(
  dots: number[],
  yaw: number,
  pitch: number,
  sun: number[],
  radius: number,
  centre: number,
): GlobePaths {
  "worklet";
  const cY = Math.cos(yaw);
  const sY = Math.sin(yaw);
  const cP = Math.cos(pitch);
  const sP = Math.sin(pitch);
  const sx = sun[0];
  const sy = sun[1];
  const sz = sun[2];
  const ex = sun[3];
  const ey = sun[4];
  const ez = sun[5];
  const nx = sun[6];
  const ny = sun[7];
  const nz = sun[8];
  let day = "";
  let dayLimb = "";
  let night = "";
  let nightLimb = "";
  let gold = "";
  let goldSoft = "";
  for (let i = 0; i < dots.length; i += 3) {
    const x = dots[i];
    const y = dots[i + 1];
    const z = dots[i + 2];
    const z1 = z * cY + x * sY;
    const zr = y * sP + z1 * cP;
    if (zr < 0.03) continue;
    const xr = x * cY - z * sY;
    const yr = y * cP - z1 * sP;
    // a near-zero stroke with round caps renders as a dot
    const seg = "M" + r1(centre + radius * xr) + " " + r1(centre - radius * yr) + "h0.01";
    const lit = x * sx + y * sy + z * sz;
    const dusk = x * ex + y * ey + z * ez;
    if (dusk > 0.08 && lit > -0.15 && lit < 0.04) {
      if (lit > -0.09 && lit < 0.01) gold += seg;
      else goldSoft += seg;
    } else if (lit > 0.02) {
      if (zr < 0.3) dayLimb += seg;
      else day += seg;
    } else if (zr < 0.3) {
      nightLimb += seg;
    } else {
      night += seg;
    }
  }

  // The sunset half of the terminator, pushed ~2 degrees into the night.
  const cd = Math.cos(2 * DEG);
  const sd = Math.sin(2 * DEG);
  let dusk = "";
  let pen = false;
  for (let k = -84; k <= 84; k += 3) {
    const ct = Math.cos(k * DEG);
    const st = Math.sin(k * DEG);
    const px = (ct * ex + st * nx) * cd - sx * sd;
    const py = (ct * ey + st * ny) * cd - sy * sd;
    const pz = (ct * ez + st * nz) * cd - sz * sd;
    const z1 = pz * cY + px * sY;
    const zr = py * sP + z1 * cP;
    if (zr > 0) {
      const xr = px * cY - pz * sY;
      const yr = py * cP - z1 * sP;
      dusk += (pen ? "L" : "M") + r1(centre + radius * xr) + " " + r1(centre - radius * yr);
      pen = true;
    } else {
      pen = false;
    }
  }
  return { day, dayLimb, night, nightLimb, gold, goldSoft, dusk };
}

const EMPTY_ARC: ArcFrame = { d: "", hx: 0, hy: 0, head: 0, ax: 0, ay: 0, av: 0, bx: 0, by: 0, bv: 0 };

/** Project the lifted arc samples up to `progress` (0..1). */
function buildArc(
  pts: number[],
  progress: number,
  yaw: number,
  pitch: number,
  radius: number,
  centre: number,
): ArcFrame {
  "worklet";
  const count = pts.length / 3;
  if (count < 2) return EMPTY_ARC;
  const last = count - 1;
  const pos = progress * last;
  const whole = Math.floor(pos);
  let d = "";
  let pen = false;
  let hx = 0;
  let hy = 0;
  let headVisible = 0;
  for (let i = 0; i <= Math.min(whole + 1, last); i++) {
    let x = pts[i * 3];
    let y = pts[i * 3 + 1];
    let z = pts[i * 3 + 2];
    const isHead = i > pos;
    if (isHead) {
      // interpolate the leading point
      const f = pos - whole;
      const j = i - 1;
      x = pts[j * 3] + (x - pts[j * 3]) * f;
      y = pts[j * 3 + 1] + (y - pts[j * 3 + 1]) * f;
      z = pts[j * 3 + 2] + (z - pts[j * 3 + 2]) * f;
    }
    const [xr, yr, zr] = rotate(x, y, z, yaw, pitch);
    const visible = zr > 0 || xr * xr + yr * yr > 1;
    const sxp = centre + radius * xr;
    const syp = centre - radius * yr;
    if (visible) {
      d += (pen ? "L" : "M") + r1(sxp) + " " + r1(syp);
      pen = true;
    } else {
      pen = false;
    }
    if (isHead || i === whole) {
      hx = sxp;
      hy = syp;
      headVisible = visible ? 1 : 0;
    }
  }
  const [axr, ayr, azr] = rotate(pts[0], pts[1], pts[2], yaw, pitch);
  const [bxr, byr, bzr] = rotate(pts[last * 3], pts[last * 3 + 1], pts[last * 3 + 2], yaw, pitch);
  return {
    d: progress > 0.001 ? d : "",
    hx,
    hy,
    head: headVisible,
    ax: centre + radius * axr,
    ay: centre - radius * ayr,
    av: smoothstep(-0.02, 0.15, azr),
    bx: centre + radius * bxr,
    by: centre - radius * byr,
    bv: smoothstep(-0.02, 0.15, bzr),
  };
}

/** Lifted great-circle samples (world space, |p| = lift) or null if degenerate. */
function arcSamples(from: GlobePoint, to: GlobePoint, steps = 72): number[] | null {
  const a = toUnit(from.lat, from.lng);
  const b = toUnit(to.lat, to.lng);
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const ang = Math.acos(dot);
  const sinAng = Math.sin(ang);
  if (ang < 1e-3 || sinAng < 1e-3) return null;
  const lift = Math.min(0.16, 0.04 + ang * 0.1);
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const wa = Math.sin((1 - s) * ang) / sinAng;
    const wb = Math.sin(s * ang) / sinAng;
    const h = 1.004 + Math.sin(Math.PI * s) * lift;
    out.push((a[0] * wa + b[0] * wb) * h, (a[1] * wa + b[1] * wb) * h, (a[2] * wa + b[2] * wb) * h);
  }
  return out;
}

/** Deterministic faint stars outside the globe, split into two twinkle groups. */
function starPaths(size: number, radius: number): [string, string] {
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const c = size / 2;
  const groups: [string, string] = ["", ""];
  let placed = 0;
  for (let tries = 0; tries < 400 && placed < 34; tries++) {
    const x = rand() * size;
    const y = rand() * size;
    if (Math.hypot(x - c, y - c) < radius * 1.16) continue;
    groups[placed % 2] += `M${x.toFixed(1)} ${y.toFixed(1)}h0.01`;
    placed++;
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

type LanternProps = {
  point: [number, number, number];
  index: number;
  yaw: SharedValue<number>;
  pitch: SharedValue<number>;
  clock: SharedValue<number>;
  radius: number;
  centre: number;
  glowId: string;
  still: boolean;
};

function Lantern({ point, index, yaw, pitch, clock, radius, centre, glowId, still }: LanternProps) {
  const [px, py, pz] = point;
  const start = LANTERN_START + index * LANTERN_STEP;

  const halo = useAnimatedProps(() => {
    const t = clock.value;
    const [xr, yr, zr] = rotate(px, py, pz, yaw.value, pitch.value);
    const facing = smoothstep(-0.02, 0.15, zr);
    const lit = clamp01((t - start) / LANTERN_RAMP);
    const flare = lit * (1 + Math.sin(lit * Math.PI) * 0.8);
    const pulse = still ? 1 : 1 + 0.16 * Math.sin(t * 2.1 + index * 1.7);
    return {
      cx: centre + radius * xr,
      cy: centre - radius * yr,
      r: radius * 0.075 * pulse * (0.55 + 0.45 * flare),
      opacity: facing * Math.min(1, flare) * (still ? 0.8 : 0.7 + 0.15 * pulse),
    };
  });

  const core = useAnimatedProps(() => {
    const t = clock.value;
    const [xr, yr, zr] = rotate(px, py, pz, yaw.value, pitch.value);
    const facing = smoothstep(-0.02, 0.15, zr);
    const lit = clamp01((t - start) / LANTERN_RAMP);
    return {
      cx: centre + radius * xr,
      cy: centre - radius * yr,
      r: Math.max(1.4, radius * 0.017) * (0.6 + 0.4 * lit),
      opacity: facing * lit,
    };
  });

  return (
    <>
      <AnimatedCircle animatedProps={halo} fill={`url(#${glowId})`} />
      <AnimatedCircle animatedProps={core} fill={GOLD_PALE} />
    </>
  );
}

type ArcProps = {
  samples: number[];
  yaw: SharedValue<number>;
  pitch: SharedValue<number>;
  clock: SharedValue<number>;
  radius: number;
  centre: number;
  glowId: string;
  /** Seconds after mount this thread starts drawing. */
  start?: number;
};

function ArcOfLight({ samples, yaw, pitch, clock, radius, centre, glowId, start = ARC_START }: ArcProps) {
  const frame = useDerivedValue(() => {
    const p = easeInOutCubic(clamp01((clock.value - start) / ARC_DURATION));
    return buildArc(samples, p, yaw.value, pitch.value, radius, centre);
  });
  const glow = useAnimatedProps(() => ({ d: frame.value.d }));
  const core = useAnimatedProps(() => ({ d: frame.value.d }));
  const head = useAnimatedProps(() => {
    const done = clock.value - (start + ARC_DURATION);
    const fade = done < 0 ? 1 : clamp01(1 - done / 0.8);
    const f = frame.value;
    return { cx: f.hx, cy: f.hy, opacity: f.head * fade * (clock.value > start ? 1 : 0) };
  });
  const from = useAnimatedProps(() => {
    const f = frame.value;
    return { cx: f.ax, cy: f.ay, opacity: f.av * 0.95 };
  });
  const to = useAnimatedProps(() => {
    const f = frame.value;
    const arrive = smoothstep(start + ARC_DURATION - 0.15, start + ARC_DURATION + 0.3, clock.value);
    return { cx: f.bx, cy: f.by, opacity: f.bv * (0.35 + 0.65 * arrive) };
  });
  const dotR = Math.max(1.6, radius * 0.02);
  return (
    <>
      <AnimatedPath
        animatedProps={glow}
        stroke={GOLD}
        strokeOpacity={0.22}
        strokeWidth={Math.max(3, radius * 0.035)}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <AnimatedPath
        animatedProps={core}
        stroke={GOLD_PALE}
        strokeOpacity={0.95}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <AnimatedCircle animatedProps={from} r={dotR} fill={GOLD_PALE} />
      <AnimatedCircle animatedProps={to} r={dotR} fill={GOLD_PALE} />
      <AnimatedCircle animatedProps={head} r={radius * 0.07} fill={`url(#${glowId})`} />
    </>
  );
}

export function Globe({
  size,
  lanterns = DEFAULT_LANTERNS,
  arc = null,
  arcs,
  focus = TORONTO,
  autoRotate = true,
  interactive = true,
  paused = false,
}: GlobeProps): React.JSX.Element {
  const reduced = useReducedMotion();
  const radius = size * 0.4;
  const centre = size / 2;
  const dotWidth = Math.max(1.4, radius * 0.017);
  const basePitch = Math.max(-50, Math.min(50, focus.lat)) * DEG;
  const baseYaw = focus.lng * DEG;

  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9]/g, "");
  const ids = {
    body: `globeBody${uid}`,
    atmos: `globeAtmos${uid}`,
    rim: `globeRim${uid}`,
    dayGlow: `globeDay${uid}`,
    lantern: `globeLantern${uid}`,
    clip: `globeClip${uid}`,
  };

  // First frame only (built on the JS thread); the frame callback keeps it current.
  const [initialSun] = useState(() => sunBasis(new Date()));
  const [initialPaths] = useState(() =>
    buildPaths(LAND_DOT_LIST, baseYaw, basePitch, initialSun, radius, centre),
  );

  const yaw = useSharedValue(baseYaw);
  const pitch = useSharedValue(basePitch);
  const velocity = useSharedValue(0);
  const dragging = useSharedValue(0);
  const clock = useSharedValue(reduced ? SETTLED_TIME : 0);
  const sun = useSharedValue<number[]>(initialSun);
  const sunVersion = useSharedValue(0);
  const paths = useSharedValue<GlobePaths>(initialPaths);
  /** [yaw, pitch, sunVersion, radius] the current paths were built for. */
  const drawn = useSharedValue<number[]>([baseYaw, basePitch, 0, radius]);

  // Re-aim the sun every minute (JS thread, no re-render).
  useEffect(() => {
    const id = setInterval(() => {
      sun.set(sunBasis(new Date()));
      sunVersion.set(sunVersion.get() + 1);
    }, 60_000);
    return () => clearInterval(id);
  }, [sun, sunVersion]);

  const lanternPoints = useMemo(
    () => lanterns.slice(0, 24).map((p) => toUnit(p.lat, p.lng)),
    [lanterns],
  );
  const arcList = useMemo(() => {
    const list = arcs && arcs.length > 0 ? arcs.slice(0, MAX_ARCS) : arc ? [arc] : [];
    return list.map((a) => arcSamples(a.from, a.to)).filter((pts): pts is number[] => pts !== null);
  }, [arc, arcs]);

  const spins = autoRotate && !reduced;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      "worklet";
      const dt = Math.min(0.05, (info.timeSincePreviousFrame ?? 16) / 1000);
      if (reduced) {
        if (clock.value < SETTLED_TIME) clock.value = SETTLED_TIME;
      } else {
        clock.value += dt;
      }
      if (dragging.value === 0) {
        let y = yaw.value;
        const v = velocity.value;
        if (Math.abs(v) > 1e-4) {
          y += v * dt;
          velocity.value = v * Math.exp(-dt * 2.2);
        }
        if (spins) y -= SPIN * dt;
        if (y > Math.PI) y -= 2 * Math.PI;
        else if (y < -Math.PI) y += 2 * Math.PI;
        if (y !== yaw.value) yaw.value = y;
        const p = pitch.value;
        if (Math.abs(p - basePitch) > 1e-4) {
          pitch.value = p + (basePitch - p) * (1 - Math.exp(-dt * 1.6));
        }
      }
      const last = drawn.value;
      const y = yaw.value;
      const p = pitch.value;
      const version = sunVersion.value;
      if (
        Math.abs(y - last[0]) * radius > 0.3 ||
        Math.abs(p - last[1]) * radius > 0.3 ||
        version !== last[2] ||
        radius !== last[3]
      ) {
        paths.value = buildPaths(LAND_DOT_LIST, y, p, sun.value, radius, centre);
        drawn.value = [y, p, version, radius];
      }
    },
    [reduced, spins, basePitch, radius, centre, clock, dragging, yaw, velocity, pitch, drawn, sunVersion, paths, sun],
  );
  const frameLoop = useFrameCallback(onFrame, !paused);
  useEffect(() => {
    frameLoop.setActive(!paused);
  }, [paused, frameLoop]);

  const pan = usePanGesture({
    enabled: interactive,
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      "worklet";
      dragging.value = 1;
      velocity.value = 0;
    },
    onUpdate: (e) => {
      "worklet";
      yaw.value -= e.changeX / radius;
      const next = pitch.value + (e.changeY / radius) * 0.6;
      pitch.value = Math.max(-60 * DEG, Math.min(60 * DEG, next));
    },
    onDeactivate: (e) => {
      "worklet";
      const v = -e.velocityX / radius;
      velocity.value = Math.max(-6, Math.min(6, v));
    },
    onFinalize: () => {
      "worklet";
      dragging.value = 0;
    },
  });

  const dayProps = useAnimatedProps(() => ({ d: paths.value.day }));
  const dayLimbProps = useAnimatedProps(() => ({ d: paths.value.dayLimb }));
  const nightProps = useAnimatedProps(() => ({ d: paths.value.night }));
  const nightLimbProps = useAnimatedProps(() => ({ d: paths.value.nightLimb }));
  const goldProps = useAnimatedProps(() => ({ d: paths.value.gold }));
  const goldSoftProps = useAnimatedProps(() => ({ d: paths.value.goldSoft }));
  const duskWide = useAnimatedProps(() => ({ d: paths.value.dusk }));
  const duskMid = useAnimatedProps(() => ({ d: paths.value.dusk }));
  const duskLine = useAnimatedProps(() => ({ d: paths.value.dusk }));

  // Soft sunlit hemisphere: a glow centred on the projected subsolar point.
  const dayGlow = useAnimatedProps(() => {
    const s = sun.value;
    const [xr, yr, zr] = rotate(s[0], s[1], s[2], yaw.value, pitch.value);
    return {
      cx: centre + radius * xr * 0.9,
      cy: centre - radius * yr * 0.9,
      opacity: smoothstep(-0.35, 0.5, zr),
    };
  });

  const [starsA, starsB] = useMemo(() => starPaths(size, radius), [size, radius]);
  const twinkleA = useAnimatedProps(() => ({
    opacity: reduced ? 0.5 : 0.42 + 0.2 * Math.sin(clock.value * 0.9),
  }));
  const twinkleB = useAnimatedProps(() => ({
    opacity: reduced ? 0.4 : 0.36 + 0.2 * Math.sin(clock.value * 0.7 + 2.1),
  }));

  const atmosR = radius * 1.14;
  const svg = (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <RadialGradient
          id={ids.body}
          cx={centre - radius * 0.25}
          cy={centre - radius * 0.3}
          r={radius * 1.35}
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset="0" stopColor={DEEP} />
          <Stop offset="1" stopColor={INK} />
        </RadialGradient>
        <RadialGradient id={ids.atmos} cx={centre} cy={centre} r={atmosR} gradientUnits="userSpaceOnUse">
          <Stop offset="0.8" stopColor={RIM} stopOpacity={0} />
          <Stop offset={String(1 / 1.14)} stopColor={RIM} stopOpacity={0.42} />
          <Stop offset="0.93" stopColor={RIM} stopOpacity={0.12} />
          <Stop offset="1" stopColor={RIM} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id={ids.rim} cx={centre} cy={centre} r={radius} gradientUnits="userSpaceOnUse">
          <Stop offset="0.7" stopColor={RIM} stopOpacity={0} />
          <Stop offset="0.93" stopColor={RIM} stopOpacity={0.08} />
          <Stop offset="1" stopColor={RIM} stopOpacity={0.36} />
        </RadialGradient>
        <RadialGradient id={ids.dayGlow} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#5fa8b2" stopOpacity={0.2} />
          <Stop offset="0.6" stopColor="#5fa8b2" stopOpacity={0.07} />
          <Stop offset="1" stopColor="#5fa8b2" stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id={ids.lantern} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={GOLD_PALE} stopOpacity={0.95} />
          <Stop offset="0.25" stopColor={GOLD} stopOpacity={0.55} />
          <Stop offset="1" stopColor={GOLD} stopOpacity={0} />
        </RadialGradient>
        <ClipPath id={ids.clip}>
          <Circle cx={centre} cy={centre} r={radius} />
        </ClipPath>
      </Defs>

      <AnimatedPath animatedProps={twinkleA} d={starsA} stroke={STAR} strokeWidth={1.3} strokeLinecap="round" fill="none" />
      <AnimatedPath animatedProps={twinkleB} d={starsB} stroke={STAR} strokeWidth={1} strokeLinecap="round" fill="none" />

      <Circle cx={centre} cy={centre} r={atmosR} fill={`url(#${ids.atmos})`} />
      <Circle cx={centre} cy={centre} r={radius} fill={`url(#${ids.body})`} />

      <G clipPath={`url(#${ids.clip})`}>
        <AnimatedCircle animatedProps={dayGlow} r={radius * 1.15} fill={`url(#${ids.dayGlow})`} />
        <AnimatedPath animatedProps={nightLimbProps} stroke={NIGHT_DOT} strokeOpacity={0.32} strokeWidth={dotWidth} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={nightProps} stroke={NIGHT_DOT} strokeOpacity={0.7} strokeWidth={dotWidth} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={dayLimbProps} stroke={DAY_DOT} strokeOpacity={0.26} strokeWidth={dotWidth} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={dayProps} stroke={DAY_DOT} strokeOpacity={0.55} strokeWidth={dotWidth} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={duskWide} stroke={GOLD} strokeOpacity={0.09} strokeWidth={radius * 0.1} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <AnimatedPath animatedProps={duskMid} stroke={GOLD} strokeOpacity={0.18} strokeWidth={radius * 0.04} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <AnimatedPath animatedProps={goldSoftProps} stroke={GOLD} strokeOpacity={0.5} strokeWidth={dotWidth} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={goldProps} stroke={GOLD} strokeOpacity={1} strokeWidth={dotWidth * 1.25} strokeLinecap="round" fill="none" />
        <AnimatedPath animatedProps={duskLine} stroke={GOLD_PALE} strokeOpacity={0.45} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </G>

      <Circle cx={centre} cy={centre} r={radius} fill={`url(#${ids.rim})`} />

      {arcList.map((samples, i) => (
        <ArcOfLight
          key={i}
          samples={samples}
          yaw={yaw}
          pitch={pitch}
          clock={clock}
          radius={radius}
          centre={centre}
          glowId={ids.lantern}
          start={ARC_START + i * ARC_STAGGER}
        />
      ))}

      {lanternPoints.map((point, i) => (
        <Lantern
          key={i}
          point={point}
          index={i}
          yaw={yaw}
          pitch={pitch}
          clock={clock}
          radius={radius}
          centre={centre}
          glowId={ids.lantern}
          still={reduced}
        />
      ))}
    </Svg>
  );

  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={ACCESSIBILITY_LABEL}
    >
      {interactive ? (
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill}>{svg}</View>
        </GestureDetector>
      ) : (
        svg
      )}
    </View>
  );
}

export default Globe;
