import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { SHOTS, type TableSceneProps } from '../shots';
import {
  ARCADE_BAY,
  PARAPET_RUN,
  SPACING,
  TOP,
  FLAME_Y,
  LANTERN_LOCAL,
  arcadeBayGeometry,
  lanternBrassGeometry,
  lanternShellGeometry,
  mulberry32,
  parapetGeometry,
  placeSettingGeometry,
  skylineGeometry,
  starGeometry,
  tableSegmentGeometry,
} from './geometry';
import {
  SEGMENT_LANTERNS,
  SETTING_LANTERN,
  kilimTexture,
  lanternShellMaterial,
  patchStandard,
  skyMaterial,
  skylineMaterial,
  starMaterial,
  tileTexture,
} from './materials';
import { clamp01, damp, easeInOutCubic, lerp, smooth, type Director } from './director';

export const MAX_SEATS = 400;
const MAX_SEGMENTS = MAX_SEATS / 2;
const NO_RANK = 1e5;

interface Props {
  scene: TableSceneProps;
  dir: Director;
  /** World-space point the DOF effect focuses on (seatClose). */
  focus: THREE.Vector3;
  onDofStrength?: (s: number) => void;
}

/* Seat layout: pair k at x = k * SPACING; even index faces +z (camera side), odd faces -z. */
function seatMatrix(i: number, m: THREE.Matrix4) {
  const side = i % 2 === 0 ? 1 : -1;
  m.makeRotationY(side > 0 ? 0 : Math.PI);
  m.setPosition((i >> 1) * SPACING, 0, 0);
  return m;
}
function lanternWorld(i: number, out: THREE.Vector3) {
  const side = i % 2 === 0 ? 1 : -1;
  return out.set((i >> 1) * SPACING + LANTERN_LOCAL.x * side, TOP + FLAME_Y + 0.01, LANTERN_LOCAL.z * side);
}
const tableLength = (seats: number) => Math.max(0, Math.ceil(seats / 2) - 1) * SPACING;

/** Which seats catch flame in seatClose: a run on the far (-z) side, facing the camera. */
export function highlightSeats(seatCount: number, highlight: number | undefined, n: number): number[] {
  const pairs = Math.ceil(seatCount / 2);
  let h = highlight ?? 2 * Math.floor((pairs - 1) / 2) + 1;
  if (h >= seatCount) h = seatCount - 1;
  const out: number[] = [];
  for (let k = 0; out.length < n && k < seatCount; k++) {
    const a = h + 2 * k;
    const b = h - 2 * k;
    if (a < seatCount && !out.includes(a)) out.push(a);
    if (out.length < n && k > 0 && b >= 0 && !out.includes(b)) out.push(b);
  }
  return out.sort((x, y) => x - y);
}

/** rank[i] = order in which seat i lights. */
function computeRanks(scene: TableSceneProps, seatCount: number, lit: number): Float32Array {
  const ranks = new Float32Array(MAX_SEATS).fill(NO_RANK);
  if (scene.shot === 'pullBack') {
    for (let i = 0; i < seatCount; i++) ranks[i] = i;
    return ranks;
  }
  const rnd = mulberry32(19 + seatCount);
  const order = Array.from({ length: seatCount }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (scene.shot === 'seatClose') {
    const hs = highlightSeats(seatCount, scene.highlightSeat, Math.max(1, scene.igniteCount ?? 1));
    const rest = order.filter((i) => !hs.includes(i));
    const before = rest.slice(0, Math.max(0, lit - hs.length));
    const after = rest.slice(before.length);
    [...before, ...hs, ...after].forEach((seat, r) => (ranks[seat] = r));
    return ranks;
  }
  order.forEach((seat, r) => (ranks[seat] = r));
  return ranks;
}

export function TableWorld({ scene, dir, focus, onDofStrength }: Props) {
  const { scene: three3, camera, gl, size } = useThree();
  const U = dir.U;
  const seatCount = Math.max(1, Math.min(MAX_SEATS, Math.round(scene.seatCount)));
  const igniteN = scene.shot === 'seatClose' ? Math.max(1, Math.min(seatCount, scene.igniteCount ?? 1)) : 0;
  const litCount = Math.max(igniteN, Math.min(seatCount, Math.round(scene.litCount)));

  /* ---------- static resources ---------- */
  const res = useMemo(() => {
    const geo = {
      setting: placeSettingGeometry(),
      segment: tableSegmentGeometry(),
      brass: lanternBrassGeometry(),
      shell: lanternShellGeometry(),
      bay: arcadeBayGeometry(),
      parapet: parapetGeometry(),
      skyline: skylineGeometry(),
      stars: starGeometry(),
    };
    const seatAttr = {
      aIndex: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEATS).map((_, i) => i), 1),
      aRank0: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEATS).fill(NO_RANK), 1),
      aSeed0: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEATS).map((_, i) => (Math.sin(i * 91.7) * 0.5 + 0.5)), 1),
    };
    const segAttr = {
      aIndex: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS).map((_, k) => 2 * k), 1),
      aRank0: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS).fill(NO_RANK), 1),
      aSeed0: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS).map((_, k) => seatAttr.aSeed0.array[2 * k]), 1),
      aRank1: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS).fill(NO_RANK), 1),
      aSeed1: new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS).map((_, k) => seatAttr.aSeed0.array[2 * k + 1]), 1),
    };
    for (const g of [geo.setting, geo.brass, geo.shell]) for (const [k, a] of Object.entries(seatAttr)) g.setAttribute(k, a);
    for (const [k, a] of Object.entries(segAttr)) geo.segment.setAttribute(k, a);

    const mat = {
      setting: patchStandard(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 }), U, { lanterns: [SETTING_LANTERN], grow: true }),
      wood: patchStandard(new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.5, metalness: 0 }), U, { lanterns: SEGMENT_LANTERNS, grain: true, grow: true }),
      brass: patchStandard(new THREE.MeshStandardMaterial({ color: '#b07a30', roughness: 0.34, metalness: 0.9 }), U, {
        lanterns: [new THREE.Vector3(0, FLAME_Y + 0.01, 0)],
        selfGlow: 0.18,
        grow: true,
      }),
      shell: lanternShellMaterial(U),
      plaster: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
      floor: new THREE.MeshStandardMaterial({ map: tileTexture(), roughness: 0.92, color: '#b9a58c' }),
      rug: new THREE.MeshStandardMaterial({ map: kilimTexture(), roughness: 1 }),
      sky: skyMaterial(U),
      stars: starMaterial(U),
      skyline: skylineMaterial(U),
    };
    (mat.floor.map as THREE.Texture).repeat.set(170, 7);

    const mk = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(g, m, n);
      im.frustumCulled = false;
      im.count = 0;
      return im;
    };
    const meshes = {
      settings: mk(geo.setting, mat.setting, MAX_SEATS),
      brass: mk(geo.brass, mat.brass, MAX_SEATS),
      shell: mk(geo.shell, mat.shell, MAX_SEATS),
      segments: mk(geo.segment, mat.wood, MAX_SEGMENTS),
    };

    // static architecture: arcade on -z, parapets both sides, running into the haze
    const x0 = -40;
    const x1 = 300;
    const bays = Math.ceil((x1 - x0) / ARCADE_BAY);
    const arcade = new THREE.InstancedMesh(geo.bay, mat.plaster, bays);
    const m = new THREE.Matrix4();
    for (let i = 0; i < bays; i++) arcade.setMatrixAt(i, m.makeTranslation(x0 + i * ARCADE_BAY, 0, -3.9));
    const runs = Math.ceil((x1 - x0) / PARAPET_RUN);
    const parapets = new THREE.InstancedMesh(geo.parapet, mat.plaster, runs * 2);
    for (let i = 0; i < runs; i++) {
      parapets.setMatrixAt(i, m.makeTranslation(x0 + i * PARAPET_RUN, 0, 3.4));
      parapets.setMatrixAt(runs + i, m.makeTranslation(x0 + i * PARAPET_RUN, 0, -8.2));
    }
    arcade.computeBoundingSphere();
    parapets.computeBoundingSphere();

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 14).rotateX(-Math.PI / 2), mat.floor);
    floor.position.set((x0 + x1) / 2, 0, -2);
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(1, 2.35).rotateX(-Math.PI / 2), mat.rug);
    rug.position.y = 0.004;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat.sky);
    sky.renderOrder = -2;
    sky.frustumCulled = false;
    const stars = new THREE.Points(geo.stars, mat.stars);
    stars.renderOrder = -1;
    stars.frustumCulled = false;
    const skyline = new THREE.Mesh(geo.skyline, mat.skyline);
    skyline.frustumCulled = false;

    return { geo, seatAttr, segAttr, mat, meshes, arcade, parapets, floor, rug, sky, stars, skyline };
  }, [U]);

  useEffect(
    () => () => {
      Object.values(res.geo).forEach((g) => g.dispose());
      Object.values(res.mat).forEach((m) => {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
    },
    [res],
  );

  /* ---------- environment (sky-lit IBL so brass reads as brass) ---------- */
  const envDusk = useRef(-1);
  const pmrem = useMemo(() => new THREE.PMREMGenerator(gl), [gl]);
  const envScene = useMemo(() => {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), res.mat.sky));
    const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.55, 0.15) });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), warm);
      b.position.set(Math.cos(a) * 6, -0.6, Math.sin(a) * 6);
      s.add(b);
    }
    return s;
  }, [res]);
  const envRT = useRef<THREE.WebGLRenderTarget | null>(null);
  const refreshEnv = () => {
    envRT.current?.dispose();
    envRT.current = pmrem.fromScene(envScene, 0.03);
    three3.environment = envRT.current.texture;
    envDusk.current = U.uDusk.value;
  };
  // build the environment before the first compile so programs include the env map
  useLayoutEffect(() => {
    const f = scene.maghribFraction ?? 0.12;
    U.uDusk.value = f <= 0 ? (dir.reducedMotion ? 1.24 : 0.98) : 0.35 + 0.65 * (1 - clamp01(f));
    refreshEnv();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      envRT.current?.dispose();
      pmrem.dispose();
      three3.environment = null;
    },
    [pmrem, three3],
  );

  /* ---------- fog ---------- */
  const fog = useMemo(() => new THREE.Fog('#1b3236', 14, 120), []);
  useLayoutEffect(() => {
    three3.fog = fog;
    three3.background = null;
    return () => {
      three3.fog = null;
    };
  }, [three3, fog]);

  /* ---------- layout: write instance matrices + ranks when the table changes ---------- */
  const ranks = useMemo(() => computeRanks(scene, seatCount, litCount), [scene.shot, scene.highlightSeat, scene.igniteCount, seatCount, litCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevSeats = useRef<number | null>(null);
  const grow = useRef({ from: 1e5, target: 0, t: 0, rate: 1 });
  useLayoutEffect(() => {
    const { settings, brass, shell, segments } = res.meshes;
    const m = new THREE.Matrix4();
    const lm = new THREE.Matrix4();
    const lt = new THREE.Matrix4().makeTranslation(LANTERN_LOCAL.x, LANTERN_LOCAL.y, LANTERN_LOCAL.z);
    for (let i = 0; i < seatCount; i++) {
      seatMatrix(i, m);
      settings.setMatrixAt(i, m);
      lm.multiplyMatrices(m, lt);
      brass.setMatrixAt(i, lm);
      shell.setMatrixAt(i, lm);
    }
    res.seatAttr.aRank0.array.set(ranks);
    res.seatAttr.aRank0.needsUpdate = true;
    const pairs = Math.ceil(seatCount / 2);
    for (let k = 0; k < pairs; k++) {
      segments.setMatrixAt(k, m.makeTranslation(k * SPACING, 0, 0));
      (res.segAttr.aRank0.array as Float32Array)[k] = ranks[2 * k];
      (res.segAttr.aRank1.array as Float32Array)[k] = 2 * k + 1 < seatCount ? ranks[2 * k + 1] : NO_RANK;
    }
    res.segAttr.aRank0.needsUpdate = true;
    res.segAttr.aRank1.needsUpdate = true;
    for (const im of [settings, brass, shell]) {
      im.count = seatCount;
      im.instanceMatrix.needsUpdate = true;
    }
    segments.count = pairs;
    segments.instanceMatrix.needsUpdate = true;

    // growth: new seats slide in from beyond the far end
    const prev = prevSeats.current;
    if (scene.shot === 'pullBack' && prev !== null && seatCount > prev && !dir.reducedMotion) {
      const added = seatCount - prev;
      const total = Math.min(SHOTS.pullBack.maxSec, SHOTS.pullBack.perSeatSec * added);
      const g = grow.current;
      // if a previous growth is still running, continue from where it is
      const from = g.t < g.target ? Math.min(g.from + g.t, prev) : prev;
      grow.current = { from: Math.floor(from), target: seatCount - Math.floor(from), t: from - Math.floor(from), rate: (seatCount - from) / total };
      dir.shotTime = 0;
      dir.duration = total;
      dir.skipped = false;
    } else if (prev === null || seatCount < (prev ?? 0) || dir.reducedMotion) {
      grow.current = { from: 1e5, target: 0, t: 0, rate: 1 };
    }
    prevSeats.current = seatCount;
  }, [res, ranks, seatCount, scene.shot, dir]);

  /* ---------- lights ---------- */
  const key = useMemo(() => {
    const l = new THREE.DirectionalLight('#a9d4d6', 0.8);
    l.position.set(-4, 9, 7);
    return l;
  }, []);
  const warm = useMemo(() => new THREE.PointLight('#ffa34d', 0, 0, 2), []);

  /* ---------- per-frame: uniforms, camera, lights (one pass, no per-lantern JS) ---------- */
  const tmp = useMemo(
    () => ({ pos: new THREE.Vector3(), tgt: new THREE.Vector3(), lan: new THREE.Vector3(), camPos: new THREE.Vector3(), camTgt: new THREE.Vector3(), first: true, lit: -1, length: 0, fov: 0 }),
    [],
  );
  const highlights = useMemo(() => highlightSeats(seatCount, scene.highlightSeat, igniteN || 1), [seatCount, scene.highlightSeat, igniteN]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 15);
    const rm = dir.reducedMotion;
    const shot = scene.shot;
    const aspect = size.width / Math.max(1, size.height);
    const portrait = aspect < 0.9;

    /* sky / dusk */
    const f = scene.maghribFraction ?? 0.12;
    let dusk = 0.35 + 0.65 * (1 - clamp01(f));
    let pulse = 0;
    if (f <= 0) {
      if (rm) dusk = 1.24;
      else {
        if (dir.maghribTime < 0) dir.maghribTime = 0;
        const mt = (dir.maghribTime += dt);
        const p = clamp01(mt / SHOTS.maghrib.durationSec);
        dusk = lerp(0.98, 1.24, easeInOutCubic(p));
        pulse = Math.sin(clamp01((mt - 1.4) / 1.6) * Math.PI) * 0.9;
      }
    }
    U.uDusk.value = dusk;
    U.uPulse.value = pulse;
    U.uStarAlpha.value = smooth(0.78, 1.15, dusk);
    U.uSkyLevel.value = 1.15 - dusk * 0.75;
    U.uHorizon.value.setRGB(lerp(0.95, 0.5, smooth(0.35, 1, dusk)), lerp(0.62, 0.27, smooth(0.35, 1, dusk)), lerp(0.4, 0.3, smooth(0.35, 1, dusk)));
    U.uHorizon.value.lerp(new THREE.Color(0.03, 0.075, 0.08), smooth(1, 1.3, dusk));
    U.uZenith.value.setRGB(lerp(0.06, 0.012, smooth(0.35, 1, dusk)), lerp(0.2, 0.06, smooth(0.35, 1, dusk)), lerp(0.24, 0.07, smooth(0.35, 1, dusk)));
    fog.color.copy(U.uHorizon.value).multiplyScalar(0.42).lerp(U.uZenith.value, 0.45);
    key.intensity = lerp(1.5, 0.32, smooth(0.35, 1.25, dusk));
    three3.environmentIntensity = lerp(0.9, 0.42, smooth(0.35, 1.25, dusk));
    U.uLanternGain.value = lerp(1.1, 1.7, smooth(0.6, 1.25, dusk));
    const animating = dir.maghribTime >= 0 && dir.maghribTime < SHOTS.maghrib.durationSec;
    if (!animating && Math.abs(envDusk.current - dusk) > 0.08) refreshEnv();

    /* growth */
    const g = grow.current;
    if (g.target > 0) {
      g.t = dir.skipped || rm ? g.target : Math.min(g.target, g.t + dt * g.rate);
      U.uGrowFrom.value = g.from;
      U.uGrowT.value = g.t;
      U.uSlide.value = SHOTS.pullBack.slideMetres;
    } else {
      U.uGrowFrom.value = 1e5;
    }
    const shownSeats = g.target > 0 ? Math.min(seatCount, g.from + g.t + 0.6) : seatCount;
    const L = tableLength(Math.ceil(shownSeats));

    /* lantern state */
    const st = dir.shotTime;
    if (shot === 'seatClose') {
      const c = SHOTS.seatClose;
      const ig = rm || dir.skipped ? 1 : clamp01((st - c.igniteAt) / c.igniteSec);
      U.uLit.value = litCount - igniteN + ig * igniteN;
    } else {
      if (tmp.lit < 0 || rm) tmp.lit = litCount;
      tmp.lit = damp(tmp.lit, litCount, 3, dt);
      U.uLit.value = tmp.lit;
    }
    U.uOpen.value = scene.openCount ?? seatCount;
    U.uFlicker.value = rm ? 0 : 1;
    U.uTime.value = dir.time;

    /* rug follows the table */
    tmp.length = tmp.length === 0 || rm ? L : damp(tmp.length, L, 6, dt);
    const rugLen = tmp.length + SPACING + 1.2;
    res.rug.scale.set(rugLen, 1, 1);
    res.rug.position.x = tmp.length / 2;
    (res.mat.rug.map as THREE.Texture).repeat.set(rugLen / 1.6, 1);

    /* camera */
    const cam = camera as THREE.PerspectiveCamera;
    let fov: number = SHOTS.drift.camera.fov;
    if (shot === 'drift') {
      const c = SHOTS.drift.camera;
      fov = portrait ? c.fovPortrait : c.fov;
      const t = rm ? c.periodSec * 0.18 : dir.time;
      const u = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / c.periodSec);
      const travel = Math.min(c.travel, Math.max(0.6, L * 0.6));
      const x = -1.5 + u * travel;
      const pr = portrait ? c.portrait : c;
      tmp.pos.set(x, pr.height + Math.sin(t * 0.23) * 0.015, pr.side);
      tmp.tgt.set(x + pr.lookAhead, pr.lookHeight, c.lookSide);
    } else if (shot === 'seatClose') {
      const c = SHOTS.seatClose.camera;
      fov = portrait ? c.fovPortrait : c.fov;
      const s = highlights[0] ?? 0;
      lanternWorld(s, tmp.lan);
      const sx = (s >> 1) * SPACING;
      const side = s % 2 === 0 ? 1 : -1;
      const k = rm || dir.skipped ? 1 : easeInOutCubic(clamp01(st / SHOTS.seatClose.approachSec));
      // camera sits on the opposite side looking across at the setting
      const camSide = -side;
      tmp.pos.set(sx - lerp(c.start.back, c.end.back, k), lerp(c.start.height, c.end.height, k), camSide * lerp(c.start.side, c.end.side, k));
      tmp.tgt.set(sx + 0.02, TOP + 0.05, side * 0.16);
      focus.copy(tmp.lan);
      onDofStrength?.(smooth(0.3, 1, k));
    } else if (shot === 'pullBack') {
      const c = SHOTS.pullBack.camera;
      fov = portrait ? c.fovPortrait : c.fov;
      const E = tmp.length + SPACING;
      const d = 1.0 + E * 0.5;
      tmp.pos.set(-0.9 - d * 0.42, 0.52 + d * 0.2, 0.9 + d * 0.62);
      tmp.tgt.set(E * 0.38, TOP + 0.08, -0.15);
    }
    if (tmp.first || rm || shot !== 'pullBack') {
      tmp.camPos.copy(tmp.pos);
      tmp.camTgt.copy(tmp.tgt);
    } else {
      const lam = SHOTS.pullBack.camera.damping;
      tmp.camPos.set(damp(tmp.camPos.x, tmp.pos.x, lam, dt), damp(tmp.camPos.y, tmp.pos.y, lam, dt), damp(tmp.camPos.z, tmp.pos.z, lam, dt));
      tmp.camTgt.set(damp(tmp.camTgt.x, tmp.tgt.x, lam, dt), damp(tmp.camTgt.y, tmp.tgt.y, lam, dt), damp(tmp.camTgt.z, tmp.tgt.z, lam, dt));
    }
    tmp.first = false;
    cam.position.copy(tmp.camPos);
    cam.lookAt(tmp.camTgt);
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.near = 0.05;
      cam.far = 600;
      cam.updateProjectionMatrix();
    }

    /* the one warm light: sits on the newest flame */
    let li = -1;
    if (shot === 'seatClose') li = highlights[0] ?? -1;
    else {
      // newest lit lantern (highest lit rank), else the open lantern nearest the camera's gaze
      let best = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < seatCount; i++) {
        const r = ranks[i];
        const isLit = r < litCount;
        const score = shot === 'pullBack' ? (isLit ? r : -1e9) : (isLit ? 100 : 0) - Math.abs((i >> 1) * SPACING - (tmp.camPos.x + 2.2));
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      li = best;
    }
    if (li >= 0) {
      lanternWorld(li, tmp.lan);
      warm.position.set(tmp.lan.x, tmp.lan.y + 0.04, tmp.lan.z);
      const r = ranks[li];
      const litAmt = clamp01(U.uLit.value - r);
      const flick = rm ? 1 : 0.86 + 0.14 * Math.sin(dir.time * 9.1) * Math.sin(dir.time * 3.7 + 1.3);
      warm.intensity = (0.08 + litAmt * 0.9 * (1 + pulse)) * flick;
    }

    /* sky dome & skyline follow the camera (infinitely distant) */
    res.sky.position.copy(cam.position);
    res.stars.position.copy(cam.position);
    res.skyline.position.set(cam.position.x, 0, 0);
    (res.mat.stars.uniforms.uPx as { value: number }).value = gl.getPixelRatio();
  }, 2);

  return (
    <>
      <primitive object={res.sky} />
      <primitive object={res.stars} />
      <primitive object={res.skyline} />
      <primitive object={res.floor} />
      <primitive object={res.rug} />
      <primitive object={res.arcade} />
      <primitive object={res.parapets} />
      <primitive object={res.meshes.segments} />
      <primitive object={res.meshes.settings} />
      <primitive object={res.meshes.brass} />
      <primitive object={res.meshes.shell} />
      <primitive object={key} />
      <primitive object={warm} />
    </>
  );
}
