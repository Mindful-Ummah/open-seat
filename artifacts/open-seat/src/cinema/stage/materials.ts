import * as THREE from 'three';
import { FLAME_Y, LANTERN_LOCAL } from './geometry';

/**
 * Shared uniforms. One object, referenced by every material, so a single
 * write per frame drives all lanterns (no per-lantern JS).
 */
export function createUniforms() {
  return {
    uTime: { value: 0 },
    /** Lanterns with rank < uLit are lit; the fractional one is catching flame. */
    uLit: { value: 0 },
    /** The next uOpen unlit ranks glow faintly (open seats). */
    uOpen: { value: 0 },
    uEmber: { value: 0.2 },
    /** Maghrib "brighten once" pulse, 0..1. */
    uPulse: { value: 0 },
    /** Seats with index >= uGrowFrom slide in; uGrowT counts seats arrived. */
    uGrowFrom: { value: 1e5 },
    uGrowT: { value: 0 },
    uSlide: { value: 1.6 },
    /** 0 freezes flicker (reduced motion). */
    uFlicker: { value: 1 },
    uDusk: { value: 0.8 },
    uLanternColor: { value: new THREE.Color(1.0, 0.45, 0.13) },
    uLanternGain: { value: 1.4 },
    uLanternFalloff: { value: 16 },
    uHorizon: { value: new THREE.Color('#8a5a62') },
    uZenith: { value: new THREE.Color('#141a3d') },
    uStarAlpha: { value: 0 },
    uSunDir: { value: new THREE.Vector3(1, 0.02, -0.25).normalize() },
    uSkyLevel: { value: 0.5 },
  };
}
export type SceneUniforms = ReturnType<typeof createUniforms>;

/* ---------- GLSL shared by everything instanced ---------- */

export const OS_COMMON = /* glsl */ `
uniform float uTime;
uniform float uLit;
uniform float uOpen;
uniform float uEmber;
uniform float uPulse;
uniform float uGrowFrom;
uniform float uGrowT;
uniform float uSlide;
uniform float uFlicker;
float osHash(float n) { return fract(sin(n) * 43758.5453123); }
float osNoise(float x) { float i = floor(x); float f = fract(x); float u = f * f * (3.0 - 2.0 * f); return mix(osHash(i), osHash(i + 1.0), u); }
float osFlick(float seed) {
  float t = uTime * uFlicker + seed * 50.0;
  return 0.8 + 0.14 * osNoise(t * 6.1) + 0.08 * osNoise(t * 15.7 + 3.0) - 0.04 * step(0.93, osNoise(t * 2.3));
}
float osLitOf(float rank) { return clamp(uLit - rank, 0.0, 1.0); }
float osEmberOf(float rank) { return (1.0 - osLitOf(rank)) * step(rank, uLit + uOpen - 0.5); }
float osGrowOf(float idx) { return idx < uGrowFrom ? 1.0 : clamp(uGrowT - (idx - uGrowFrom), 0.0, 1.0); }
vec3 osSlideOf(float idx) { float g = osGrowOf(idx); float e = 1.0 - pow(1.0 - g, 3.0); return vec3((1.0 - e) * uSlide, 0.0, 0.0); }
float osVisOf(float idx) { return smoothstep(0.0, 0.25, osGrowOf(idx)); }
float osGlowOf(float rank, float seed) {
  float l = osLitOf(rank);
  float catching = sin(l * 3.14159) * 0.9 * step(l, 0.999); // brief flare while igniting
  return (l * (1.0 + uPulse * 1.2) + catching) * osFlick(seed) + osEmberOf(rank) * uEmber * (0.85 + 0.15 * osFlick(seed + 0.3));
}
`;

const vec3Lit = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

interface PatchOpts {
  /** Lantern positions (local to the instance) lighting this surface. */
  lanterns: THREE.Vector3[];
  /** Procedural wood grain. */
  grain?: boolean;
  /** Add a little emissive from the lantern (brass catching its own flame). */
  selfGlow?: number;
  /** Use aIndex to slide in; otherwise static. */
  grow?: boolean;
}

/**
 * Patch a MeshStandardMaterial so instanced place settings receive light from
 * their own lantern(s) — a cheap analytic point light per lantern instead of
 * real three.js lights — and slide in when the table grows.
 */
export function patchStandard(mat: THREE.MeshStandardMaterial, u: SceneUniforms, opts: PatchOpts) {
  const n = opts.lanterns.length;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    const attrDecl = Array.from({ length: n }, (_, i) => `attribute float aRank${i}; attribute float aSeed${i}; varying vec3 vOsL${i}; varying float vOsG${i};`).join('\n');
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${OS_COMMON}\nattribute float aIndex;\n${attrDecl}\n${opts.grain ? 'varying vec3 vOsWorld;' : ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `
        float osVis = ${opts.grow ? 'osVisOf(aIndex)' : '1.0'};
        vec3 osOff = ${opts.grow ? 'osSlideOf(aIndex)' : 'vec3(0.0)'};
        vec4 osP = vec4(transformed * osVis, 1.0);
        #ifdef USE_INSTANCING
          osP = instanceMatrix * osP;
        #endif
        osP.xyz += osOff;
        vec4 mvPosition = modelViewMatrix * osP;
        gl_Position = projectionMatrix * mvPosition;
        ${opts.grain ? 'vOsWorld = (modelMatrix * osP).xyz;' : ''}
        ${opts.lanterns
          .map(
            (l, i) => `{
          vec4 lp = vec4(${vec3Lit(l)}, 1.0);
          #ifdef USE_INSTANCING
            lp = instanceMatrix * lp;
          #endif
          lp.xyz += osOff;
          vOsL${i} = (modelViewMatrix * lp).xyz;
          vOsG${i} = osGlowOf(aRank${i}, aSeed${i}) * osVis;
        }`,
          )
          .join('\n')}
        `,
      );
    const fragDecl = Array.from({ length: n }, (_, i) => `varying vec3 vOsL${i}; varying float vOsG${i};`).join('\n');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLanternColor; uniform float uLanternGain; uniform float uLanternFalloff;
        ${fragDecl}
        ${opts.grain ? `varying vec3 vOsWorld;
        float osH2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float osN2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 w = f * f * (3.0 - 2.0 * f);
          return mix(mix(osH2(i), osH2(i + vec2(1, 0)), w.x), mix(osH2(i + vec2(0, 1)), osH2(i + vec2(1, 1)), w.x), w.y); }` : ''}
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${opts.grain ? `{
          float g = osN2(vOsWorld.xz * vec2(1.3, 26.0)) * 0.6 + osN2(vOsWorld.xz * vec2(4.0, 70.0)) * 0.4;
          float rings = 0.5 + 0.5 * sin(vOsWorld.z * 90.0 + g * 9.0);
          diffuseColor.rgb *= 0.78 + 0.22 * mix(g, rings, 0.45);
        }` : ''}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        ${opts.lanterns
          .map(
            (_, i) => `{
          vec3 lv = vOsL${i} + vViewPosition;
          float d2 = dot(lv, lv);
          float ndl = clamp(dot(normal, lv * inversesqrt(d2 + 1e-6)), 0.0, 1.0) * 0.82 + 0.18;
          reflectedLight.directDiffuse += uLanternColor * material.diffuseColor * (vOsG${i} * ndl * uLanternGain / (1.0 + d2 * uLanternFalloff));
          ${opts.selfGlow ? `totalEmissiveRadiance += uLanternColor * vOsG${i} * ${opts.selfGlow.toFixed(3)} * smoothstep(0.25, 0.0, sqrt(d2));` : ''}
        }`,
          )
          .join('\n')}`,
      );
  };
  mat.customProgramCacheKey = () => `os-${n}-${opts.grain ? 1 : 0}-${opts.selfGlow ?? 0}-${opts.grow ? 1 : 0}`;
  return mat;
}

/** Lantern lights for a place setting's own lantern (flame centre, local frame). */
export const SETTING_LANTERN = new THREE.Vector3(LANTERN_LOCAL.x, LANTERN_LOCAL.y + FLAME_Y, LANTERN_LOCAL.z);
/** A table segment is lit by the two lanterns of its pair. */
export const SEGMENT_LANTERNS = [
  SETTING_LANTERN.clone(),
  new THREE.Vector3(-SETTING_LANTERN.x, SETTING_LANTERN.y, -SETTING_LANTERN.z),
];

/* ---------- the glowing perforated lantern shell ---------- */

export function lanternShellMaterial(u: SceneUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u },
    fog: true,
    vertexShader: /* glsl */ `
      ${OS_COMMON}
      attribute float aIndex;
      attribute float aRank0;
      attribute float aSeed0;
      varying vec2 vUv;
      varying float vGlow;
      varying vec3 vN;
      varying vec3 vV;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        float vis = osVisOf(aIndex);
        vec4 p = instanceMatrix * vec4(position * vis, 1.0);
        p.xyz += osSlideOf(aIndex);
        vec4 mvPosition = modelViewMatrix * p;
        gl_Position = projectionMatrix * mvPosition;
        vGlow = osGlowOf(aRank0, aSeed0) * vis;
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mvPosition.xyz);
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLanternColor;
      uniform float uSkyLevel;
      varying vec2 vUv;
      varying float vGlow;
      varying vec3 vN;
      varying vec3 vV;
      #include <fog_pars_fragment>
      void main() {
        // pierced-brass pattern: staggered rows of small star-ish holes
        vec2 g = vec2(vUv.x * 30.0, vUv.y * 6.0);
        float row = floor(g.y);
        vec2 c = vec2(fract(g.x + 0.5 * mod(row, 2.0)) - 0.5, fract(g.y) - 0.5);
        float r = length(c * vec2(1.0, 1.35));
        float hole = smoothstep(0.3, 0.16, r);
        float band = smoothstep(0.04, 0.14, vUv.y) * smoothstep(0.98, 0.86, vUv.y);
        hole *= band;
        float facing = abs(dot(vN, vV));
        vec3 brass = vec3(0.52, 0.34, 0.12);
        vec3 base = brass * (0.04 + 0.22 * uSkyLevel * (0.4 + 0.6 * facing));
        // embers (open seats) read deeper and redder than a full flame
        vec3 inner = mix(vec3(1.0, 0.32, 0.08), uLanternColor, smoothstep(0.25, 0.9, vGlow)) * vGlow;
        vec3 col = base + inner * (hole * (2.6 + 1.2 * facing) + 0.3 * band) + brass * vGlow * 0.6;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
}

/* ---------- sky dome ---------- */

export function skyMaterial(u: SceneUniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDusk;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float dusk = uDusk;
        float night = smoothstep(1.0, 1.3, dusk);
        // palette: late afternoon -> blue hour -> night
        vec3 zen = mix(vec3(0.10, 0.16, 0.36), vec3(0.028, 0.035, 0.11), smoothstep(0.35, 1.0, dusk));
        zen = mix(zen, vec3(0.010, 0.012, 0.040), night);
        vec3 mid = mix(vec3(0.30, 0.32, 0.52), vec3(0.10, 0.09, 0.22), smoothstep(0.35, 1.0, dusk));
        mid = mix(mid, vec3(0.025, 0.026, 0.07), night);
        vec3 hor = mix(vec3(0.95, 0.62, 0.40), vec3(0.50, 0.27, 0.30), smoothstep(0.35, 1.0, dusk));
        hor = mix(hor, vec3(0.07, 0.055, 0.10), night);
        vec3 c = mix(hor, mid, smoothstep(-0.02, 0.2, h));
        c = mix(c, zen, smoothstep(0.12, 0.75, h));
        // afterglow toward the sun's azimuth
        vec2 az = normalize(d.xz + 1e-5);
        vec2 sz = normalize(uSunDir.xz);
        float s = max(dot(az, sz), 0.0);
        float glow = pow(s, 5.0) * (1.0 - smoothstep(0.0, 0.32, h)) * (1.0 - night) * (0.55 + 0.45 * (1.0 - smoothstep(0.6, 1.1, dusk)));
        c += vec3(1.0, 0.45, 0.18) * glow * 0.6;
        // thin new crescent
        vec3 md = normalize(vec3(0.82, 0.32, -0.48));
        float a = acos(clamp(dot(d, md), -1.0, 1.0));
        vec3 md2 = normalize(md + vec3(-0.004, 0.006, -0.003));
        float a2 = acos(clamp(dot(d, md2), -1.0, 1.0));
        float moon = smoothstep(0.0115, 0.0105, a) * smoothstep(0.0098, 0.0112, a2);
        c += vec3(1.0, 0.92, 0.75) * moon * 2.6 * smoothstep(0.55, 0.9, dusk);
        // below the horizon: dark haze
        c = mix(c, hor * 0.25, smoothstep(0.0, -0.08, h));
        // dither against banding
        c += (h21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
}

export function starMaterial(u: SceneUniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...u, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlicker;
      uniform float uPx;
      attribute float aSeed;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.75 + 0.25 * sin(uTime * uFlicker * (0.6 + aSeed * 1.8) + aSeed * 40.0);
        vA = (0.35 + 0.65 * aSeed * aSeed) * tw;
        gl_PointSize = (1.0 + aSeed * 1.6) * uPx;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStarAlpha;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float f = smoothstep(0.5, 0.0, length(c));
        gl_FragColor = vec4(vec3(0.85, 0.88, 1.0) * f * vA * uStarAlpha * 1.4, 1.0);
      }
    `,
  });
}

export function skylineMaterial(u: SceneUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      attribute float haze;
      varying float vH;
      varying float vY;
      void main() {
        vH = haze;
        vY = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      varying float vH;
      varying float vY;
      void main() {
        vec3 sil = mix(uZenith * 0.55, uHorizon * 0.3, 0.3);
        vec3 c = mix(sil, uHorizon * 0.55 + uZenith * 0.2, clamp(vH * 0.5, 0.0, 1.0));
        c *= 0.8 + 0.2 * smoothstep(0.0, 14.0, vY);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
}

/* ---------- procedural canvas textures (no network assets) ---------- */

export function tileTexture(): THREE.CanvasTexture {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#7d6247';
  g.fillRect(0, 0, s, s);
  const n = 4;
  const t = s / n;
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const l = 58 + rnd() * 10;
      g.fillStyle = `hsl(${28 + rnd() * 8} ${30 + rnd() * 10}% ${l}%)`;
      g.fillRect(x * t + 3, y * t + 3, t - 6, t - 6);
      // worn speckle
      for (let k = 0; k < 40; k++) {
        g.fillStyle = `hsla(30 25% ${40 + rnd() * 30}% / .25)`;
        g.fillRect(x * t + 3 + rnd() * (t - 8), y * t + 3 + rnd() * (t - 8), 2, 2);
      }
    }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Geometric kilim runner: stripes, diamonds, borders. No figures. */
export function kilimTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  const red = '#5c1c15';
  const deep = '#211c40';
  const sand = '#a38c68';
  const ochre = '#86591f';
  g.fillStyle = red;
  g.fillRect(0, 0, w, h);
  // borders along the long edges
  for (const y0 of [0, h - 34]) {
    g.fillStyle = deep;
    g.fillRect(0, y0, w, 34);
    g.fillStyle = sand;
    for (let x = 0; x < w; x += 32) {
      g.beginPath();
      g.moveTo(x, y0 + 17);
      g.lineTo(x + 8, y0 + 9);
      g.lineTo(x + 16, y0 + 17);
      g.lineTo(x + 8, y0 + 25);
      g.closePath();
      g.fill();
    }
  }
  g.fillStyle = ochre;
  g.fillRect(0, 38, w, 4);
  g.fillRect(0, h - 42, w, 4);
  // central diamonds
  for (let x = 0; x < w; x += 128) {
    const cx = x + 64;
    const cy = h / 2;
    const layers: [number, string][] = [[52, sand], [40, deep], [28, ochre], [14, red]];
    for (const [r, col] of layers) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r * 1.15, cy);
      g.lineTo(cx, cy + r);
      g.lineTo(cx - r * 1.15, cy);
      g.closePath();
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
