import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { SHOTS, type GeoPoint, type TableSceneProps } from '../shots';
import { starGeometry } from './geometry';
import { starMaterial } from './materials';
import { clamp01, easeInOutCubic, lerp, smooth, type Director } from './director';

/*
 * Scene 4: a dark globe with the real dusk terminator for "now", a thread of
 * light between two cities, then lanterns lighting one after another at the
 * destination. Land is a coarse, hand-placed outline rasterised at runtime
 * (no network assets) and drawn as a quiet dot matrix.
 */

// Coarse continent outlines [lng, lat]. Decorative, not cartographic.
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

function landTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  for (const poly of LAND) {
    g.beginPath();
    poly.forEach(([lng, lat], i) => {
      const x = ((lng + 180) / 360) * w;
      const y = ((90 - lat) / 180) * h;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function latLngToVec(lat: number, lng: number, r = 1, out = new THREE.Vector3()) {
  const la = THREE.MathUtils.degToRad(lat);
  const lo = THREE.MathUtils.degToRad(lng);
  return out.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)).multiplyScalar(r);
}

/** Approximate subsolar point for a date (good to a degree or so). */
function sunDirection(date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (date.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const utcH = date.getUTCHours() + date.getUTCMinutes() / 60;
  const lng = -15 * (utcH - 12);
  return latLngToVec(decl, lng);
}

const globeVert = /* glsl */ `
  varying vec3 vN;
  varying vec3 vWN;
  varying vec3 vV;
  void main() {
    vN = normalize(position);
    vWN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const globeFrag = /* glsl */ `
  uniform sampler2D uLand;
  uniform vec3 uSun;
  uniform float uReveal;
  varying vec3 vN;
  varying vec3 vWN;
  varying vec3 vV;
  const float PI = 3.14159265;
  void main() {
    vec3 n = normalize(vN);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lng = atan(-n.z, n.x);
    // dot matrix on a lat/lng grid (spacing ~1.6 degrees)
    float step = radians(1.6);
    float row = floor((lat + PI * 0.5) / step);
    float rowLat = row * step - PI * 0.5 + step * 0.5;
    float lngStep = step / max(cos(rowLat), 0.12);
    float col = floor((lng + PI) / lngStep);
    vec2 cellC = vec2(col * lngStep - PI + lngStep * 0.5, rowLat);
    vec2 uv = vec2((cellC.x + PI) / (2.0 * PI), (cellC.y + PI * 0.5) / PI);
    float land = texture2D(uLand, uv).r;
    vec2 local = vec2((lng - cellC.x) / lngStep, (lat - cellC.y) / step);
    float dotMask = smoothstep(0.34, 0.2, length(local));
    float d = dot(n, normalize(uSun));
    float day = smoothstep(-0.02, 0.25, d);
    vec3 ocean = vec3(0.004, 0.005, 0.016);
    vec3 dotCol = mix(vec3(0.018, 0.02, 0.055), vec3(0.06, 0.065, 0.15), day);
    vec3 c = ocean + dotCol * land * dotMask;
    c += vec3(0.008, 0.012, 0.035) * day;
    // thin dusk terminator
    float term = exp(-pow((d + 0.015) / 0.02, 2.0));
    c += vec3(1.0, 0.4, 0.18) * term * 0.4 * (0.5 + 0.5 * land);
    // atmosphere rim
    float rim = pow(1.0 - max(dot(normalize(vWN), vV), 0.0), 3.0);
    c += vec3(0.08, 0.1, 0.32) * rim * 0.6;
    gl_FragColor = vec4(c * uReveal, 1.0);
  }
`;

interface Props {
  scene: TableSceneProps;
  dir: Director;
}

const LONDON: GeoPoint = { lat: 51.5, lng: -0.12, label: 'London' };
const GAZA: GeoPoint = { lat: 31.5, lng: 34.45, label: 'Gaza' };

export function GlobeWorld({ scene, dir }: Props) {
  const { camera, scene: three3, size, gl } = useThree();
  const U = dir.U;
  const from = scene.from ?? LONDON;
  const to = scene.to ?? GAZA;
  const lanternCount = Math.max(1, Math.min(60, Math.round(scene.litCount)));

  const res = useMemo(() => {
    const land = landTexture();
    const globeMat = new THREE.ShaderMaterial({
      uniforms: { uLand: { value: land }, uSun: { value: sunDirection() }, uReveal: { value: 1 } },
      vertexShader: globeVert,
      fragmentShader: globeFrag,
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), globeMat);
    // soft halo
    const haloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV;
        void main() { vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV;
        void main() { float f = pow(clamp(-dot(vN, vV), 0.0, 1.0), 3.0); gl_FragColor = vec4(vec3(0.18, 0.22, 0.6) * f * 0.6, 1.0); }
      `,
    });
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 32), haloMat);

    // thread of light: a lifted great-circle arc
    const a = latLngToVec(from.lat, from.lng);
    const b = latLngToVec(to.lat, to.lng);
    const ang = a.angleTo(b);
    const pts: THREE.Vector3[] = [];
    const qa = new THREE.Quaternion();
    const axis = new THREE.Vector3().crossVectors(a, b).normalize();
    if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0);
    for (let i = 0; i <= 96; i++) {
      const s = i / 96;
      qa.setFromAxisAngle(axis, ang * s);
      const p = a.clone().applyQuaternion(qa);
      p.multiplyScalar(1.004 + Math.sin(Math.PI * s) * (0.05 + ang * 0.12));
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const threadMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uProgress: { value: 0 } },
      vertexShader: /* glsl */ `varying float vS; void main() { vS = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uProgress; varying float vS;
        void main() {
          if (vS > uProgress) discard;
          float head = exp(-(uProgress - vS) * 26.0);
          float body = 0.55 + 0.45 * smoothstep(0.0, 0.25, vS);
          vec3 c = vec3(1.0, 0.58, 0.24) * (body * 0.9 + head * 6.0);
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    const thread = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.0042, 6, false), threadMat);

    // city points + destination lanterns, one Points draw
    const n = lanternCount + 2;
    const pos = new Float32Array(n * 3);
    const order = new Float32Array(n);
    const kind = new Float32Array(n);
    a.clone().multiplyScalar(1.006).toArray(pos, 0);
    b.clone().multiplyScalar(1.006).toArray(pos, 3);
    order[0] = -2;
    order[1] = -1;
    kind[0] = 1;
    kind[1] = 2;
    // phyllotaxis cluster around the destination
    const up = Math.abs(b.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const t1 = new THREE.Vector3().crossVectors(b, up).normalize();
    const t2 = new THREE.Vector3().crossVectors(b, t1).normalize();
    for (let i = 0; i < lanternCount; i++) {
      const r = 0.024 * Math.sqrt(i + 1);
      const th = i * 2.39996;
      const p = b.clone().addScaledVector(t1, Math.cos(th) * r).addScaledVector(t2, Math.sin(th) * r).normalize().multiplyScalar(1.006);
      p.toArray(pos, (i + 2) * 3);
      order[i + 2] = i;
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('aOrder', new THREE.BufferAttribute(order, 1));
    pg.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    const pointsMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uLit: { value: 0 }, uArrive: { value: 0 }, uPx: { value: 1 }, uTime: U.uTime, uFlicker: U.uFlicker },
      vertexShader: /* glsl */ `
        uniform float uLit; uniform float uArrive; uniform float uPx; uniform float uTime; uniform float uFlicker;
        attribute float aOrder; attribute float aKind;
        varying float vI;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          // hide points on the far side of the globe
          vec3 nView = normalize(normalMatrix * normalize(position));
          float facing = smoothstep(-0.05, 0.15, dot(nView, normalize(-mv.xyz)));
          float lit = clamp(uLit - aOrder, 0.0, 1.0);
          float flick = 0.85 + 0.15 * sin(uTime * uFlicker * 7.0 + aOrder * 2.3);
          float i = aKind > 1.5 ? 0.35 + uArrive * 1.4 : aKind > 0.5 ? 1.6 : lit * (1.0 + sin(lit * 3.14159) * 0.8) * flick;
          vI = i * facing;
          float size = aKind > 0.5 ? 9.0 : 6.5;
          gl_PointSize = size * uPx * (2.6 / -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vI;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vec3(1.0, 0.56, 0.22) * core * core * vI * 3.0, 1.0);
        }
      `,
    });
    const points = new THREE.Points(pg, pointsMat);
    points.frustumCulled = false;
    const stars = new THREE.Points(starGeometry(900), starMaterial(U));
    stars.frustumCulled = false;
    return { land, globe, halo, thread, threadMat, points, pointsMat, stars, a, b };
  }, [from.lat, from.lng, to.lat, to.lng, lanternCount, U]);

  useEffect(
    () => () => {
      res.land.dispose();
      for (const o of [res.globe, res.halo, res.thread, res.points, res.stars]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    },
    [res],
  );

  useLayoutEffect(() => {
    three3.background = new THREE.Color('#041417');
    three3.fog = null;
    return () => {
      three3.background = null;
    };
  }, [three3]);

  const tmp = useMemo(() => ({ start: new THREE.Vector3(), end: new THREE.Vector3(), mid: new THREE.Vector3(), dir: new THREE.Vector3(), up: new THREE.Vector3() }), []);

  useFrame(() => {
    const c = SHOTS.globe;
    const rm = dir.reducedMotion;
    const t = rm || dir.skipped ? c.durationSec : dir.shotTime;
    U.uTime.value = dir.time;
    U.uFlicker.value = rm ? 0 : 1;
    U.uStarAlpha.value = 0.55;
    const threadP = smooth(c.threadStart, c.threadEnd, t);
    res.threadMat.uniforms.uProgress.value = easeInOutCubic(threadP) * 1.001;
    res.pointsMat.uniforms.uArrive.value = smooth(c.threadEnd - 0.15, c.threadEnd + 0.3, t);
    res.pointsMat.uniforms.uLit.value = lerp(0, lanternCount, clamp01((t - c.lanternsStart) / (c.lanternsEnd - c.lanternsStart)));
    res.pointsMat.uniforms.uPx.value = gl.getPixelRatio() * Math.min(1.4, size.height / 420);

    // camera: travel from looking at the source toward the destination
    tmp.mid.copy(res.a).add(res.b).normalize();
    tmp.start.copy(res.a).lerp(tmp.mid, 0.55).normalize();
    tmp.end.copy(tmp.mid).lerp(res.b, 0.75).normalize();
    const k = easeInOutCubic(clamp01(t / c.durationSec));
    tmp.dir.copy(tmp.start).lerp(tmp.end, k).normalize();
    // tilt slightly from above so the terminator reads as a curve
    tmp.dir.y += 0.25;
    tmp.dir.normalize();
    const dist = lerp(c.camera.startDistance, c.camera.endDistance, k);
    const portrait = size.width / Math.max(1, size.height) < 0.9;
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.copy(tmp.dir).multiplyScalar(dist * (portrait ? 1.25 : 1));
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
    const fov = portrait ? c.camera.fovPortrait : c.camera.fov;
    if (cam.fov !== fov || cam.near !== 0.05) {
      cam.fov = fov;
      cam.near = 0.05;
      cam.far = 600;
      cam.updateProjectionMatrix();
    }
    res.stars.position.copy(cam.position);
    (res.stars.material as THREE.ShaderMaterial).uniforms.uPx.value = gl.getPixelRatio();
  }, 2);

  return (
    <>
      <primitive object={res.stars} />
      <primitive object={res.globe} />
      <primitive object={res.halo} />
      <primitive object={res.thread} />
      <primitive object={res.points} />
    </>
  );
}
