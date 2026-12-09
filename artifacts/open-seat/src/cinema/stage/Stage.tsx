import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  BloomEffect,
  BlendFunction,
  DepthOfFieldEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { SHOTS, shotDuration, type TableSceneProps } from '../shots';
import { isHandheld } from '../support';
import { createUniforms } from './materials';
import { createDirector, type Director } from './director';
import { TableWorld } from './TableWorld';
import { GlobeWorld } from './GlobeWorld';

export interface StageProps extends TableSceneProps {
  /** Render loop allowed: on screen and tab visible. */
  active: boolean;
  reducedMotion: boolean;
  /** Increment to skip the current finite shot to its end. */
  skipSignal: number;
  onReady?: () => void;
  onPerfFail?: () => void;
  onFail?: () => void;
}

declare global {
  interface Window {
    __openSeatCinema?: { calls: number; triangles: number; fps: number; shot: string; dpr: number; cpuMs: number; target: number };
  }
}

/* Render-on-demand at a chosen frame rate. 0 = only when invalidated. */
function FrameDriver({ fps, active }: { fps: number; active: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!active) return;
    invalidate();
    if (fps <= 0) return;
    const interval = 1000 / fps;
    let last = performance.now();
    let raf = 0;
    // Accumulating scheduler: renders on the vsync closest to each slot, so a
    // 30 fps target stays ~30 fps on 40, 60 or 120 Hz rAF (no aliasing to 20).
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last >= interval * 0.75) {
        last += interval;
        if (now - last > interval) last = now;
        invalidate();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fps, active, invalidate]);
  return null;
}

function usePost(dofOn: boolean, handheld: boolean, focus: THREE.Vector3) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const post = useMemo(() => {
    const composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: handheld ? 0 : 2 });
    composer.addPass(new RenderPass(scene, camera));
    let dof: DepthOfFieldEffect | null = null;
    if (dofOn) {
      dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 0.7, worldFocusRange: 0.32, bokehScale: 0, resolutionScale: 0.5 });
      dof.target = focus;
      composer.addPass(new EffectPass(camera, dof));
    }
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.25, intensity: 1.15, radius: 0.72 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.5 });
    const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    noise.blendMode.opacity.value = 0.06;
    composer.addPass(new EffectPass(camera, bloom, tone, vignette, noise));
    return { composer, dof, bloom };
  }, [gl, scene, camera, dofOn, handheld, focus]);
  useEffect(() => {
    post.composer.setSize(size.width, size.height, false);
  }, [post, size.width, size.height, dpr]);
  useEffect(() => () => post.composer.dispose(), [post]);
  return post;
}

function World(props: StageProps & { handheld: boolean }) {
  const { shot, reducedMotion, active, skipSignal, onDone, onReady, onPerfFail } = props;
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const U = useMemo(createUniforms, []);
  const dir = useMemo<Director>(() => createDirector(U, reducedMotion), [U]); // eslint-disable-line react-hooks/exhaustive-deps
  dir.reducedMotion = reducedMotion;
  const focus = useMemo(() => new THREE.Vector3(), []);
  const post = usePost(SHOTS[shot].dof, props.handheld, focus);
  const [settled, setSettled] = useState(false);
  const done = useRef(false);
  const ready = useRef(false);
  const cb = useRef({ onDone, onReady, onPerfFail });
  cb.current = { onDone, onReady, onPerfFail };

  // start a finite run on mount / shot change
  useEffect(() => {
    dir.shotTime = 0;
    dir.duration = shot === 'pullBack' ? 0 : shotDuration(shot);
    dir.skipped = false;
    done.current = false;
    setSettled(shot === 'pullBack');
  }, [shot, dir]);

  // skip → jump to end
  useEffect(() => {
    if (skipSignal > 0) {
      dir.skipped = true;
      invalidate();
    }
  }, [skipSignal, dir, invalidate]);

  // reduced motion / prop changes: render a fresh still
  useEffect(() => {
    invalidate();
  }, [invalidate, props.seatCount, props.litCount, props.maghribFraction, props.openCount, reducedMotion]);

  // pullBack runs re-arm themselves when seats are added (TableWorld sets dir.duration)
  const lastSeats = useRef(props.seatCount);
  useEffect(() => {
    if (lastSeats.current === props.seatCount) return;
    lastSeats.current = props.seatCount;
    if (shot === 'pullBack' && !reducedMotion) {
      done.current = false;
      setSettled(false);
    }
  }, [shot, props.seatCount, reducedMotion]);

  // the maghrib moment runs at full rate for its few seconds, then drops back
  const atMaghrib = shot === 'drift' && (props.maghribFraction ?? 1) <= 0 && !reducedMotion;
  const [maghribPlaying, setMaghribPlaying] = useState(false);
  useEffect(() => {
    if (!atMaghrib) return;
    setMaghribPlaying(true);
    const t = setTimeout(() => setMaghribPlaying(false), SHOTS.maghrib.durationSec * 1000 + 400);
    return () => clearTimeout(t);
  }, [atMaghrib]);
  const targetFps = reducedMotion
    ? 0
    : shot === 'drift'
      ? maghribPlaying
        ? 60
        : SHOTS.drift.fps
      : settled
        ? SHOTS.settledFps
        : SHOTS[shot].fps;

  // Compile every program off the main thread (KHR_parallel_shader_compile) and warm
  // the post chain before the canvas is shown, so start-up never janks.
  const scene3 = useThree((s) => s.scene);
  const camera3 = useThree((s) => s.camera);
  const [compiled, setCompiled] = useState(false);
  const compiledRef = useRef(false);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      gl.compileAsync(scene3, camera3)
        .catch(() => undefined)
        .then(() => {
          if (!alive) return;
          compiledRef.current = true;
          setCompiled(true);
          invalidate();
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [gl, scene3, camera3, invalidate]);

  // perf watchdog: median frame interval over a 3 s window, after a 2 s settle
  const perf = useRef({ start: 0, last: 0, intervals: [] as number[], strikes: 0 });
  useEffect(() => {
    perf.current = { start: 0, last: 0, intervals: [], strikes: 0 };
  }, [active, settled, shot, compiled]);

  // tick the director first
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 15);
    if (!reducedMotion) dir.time += dt;
    else dir.time = 7.3;
    if (dir.duration > 0) {
      dir.shotTime = dir.skipped || reducedMotion ? dir.duration : dir.shotTime + dt;
      if (dir.shotTime >= dir.duration && !done.current) {
        done.current = true;
        dir.skipped = false;
        setTimeout(() => {
          cb.current.onDone?.();
          setSettled(true);
        }, 0);
      }
    }
  }, 1);

  // render
  useFrame((_, dt) => {
    if (!compiledRef.current) return;
    gl.info.autoReset = false;
    gl.info.reset();
    const r0 = performance.now();
    post.composer.render(dt);
    const cpuMs = performance.now() - r0;
    const now = performance.now();
    const p = perf.current;
    if (import.meta.env.DEV || (window as unknown as { __cinemaStats?: boolean }).__cinemaStats) {
      const iv = p.intervals;
      const avg = iv.length ? iv.reduce((x, y) => x + y, 0) / iv.length : 0;
      window.__openSeatCinema = {
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        fps: avg ? Math.round(1000 / avg) : 0,
        shot,
        dpr: gl.getPixelRatio(),
        cpuMs: Math.round(cpuMs * 10) / 10,
        target: targetFps,
      };
    }
    if (import.meta.env.DEV) (window as unknown as { __cinemaDebug?: unknown }).__cinemaDebug = { gl, composer: post.composer, scene: scene3, camera: camera3 };
    if (!ready.current) {
      ready.current = true;
      setTimeout(() => cb.current.onReady?.(), 0);
    }
    // sustained < 20 fps while we want >= 30 → give up and keep the poster
    if (targetFps >= 30 && active && !(window as unknown as { __cinemaNoWatchdog?: boolean }).__cinemaNoWatchdog) {
      if (p.start === 0) p.start = now;
      if (now - p.start > 2000) {
        if (p.last && now - p.last < 400) p.intervals.push(now - p.last);
        if (p.intervals.length >= 45) {
          const sorted = [...p.intervals].sort((x, y) => x - y);
          const median = sorted[sorted.length >> 1];
          p.strikes = median > 50 ? p.strikes + 1 : 0;
          if (p.strikes >= 2) {
            console.warn(`[cinema] sustained ${(1000 / median).toFixed(1)} fps, falling back to poster`);
            setTimeout(() => cb.current.onPerfFail?.(), 0);
          }
          p.intervals = [];
        }
      }
      p.last = now;
    }
  }, 3);

  return (
    <>
      <FrameDriver fps={targetFps} active={active && compiled} />
      {shot === 'globe' ? (
        <GlobeWorld scene={props} dir={dir} />
      ) : (
        <TableWorld
          scene={props}
          dir={dir}
          focus={focus}
          onDofStrength={(s) => {
            if (post.dof) post.dof.bokehScale = s * 2.4;
          }}
        />
      )}
    </>
  );
}

export default function Stage(props: StageProps) {
  const handheld = useMemo(isHandheld, []);
  const onFail = useRef(props.onFail);
  onFail.current = props.onFail;
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, handheld || props.shot === 'drift' ? 1.5 : 2]}
      flat
      gl={{ antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: true }}
      camera={{ fov: 34, near: 0.05, far: 600, position: [0, 0.8, 1.6] }}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      onCreated={({ gl }) => {
        gl.setClearColor('#071a1e');
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          onFail.current?.();
        });
      }}
    >
      <World {...props} handheld={handheld} />
    </Canvas>
  );
}
