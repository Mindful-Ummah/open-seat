import { useEffect, useState, useSyncExternalStore } from 'react';

/* Light helpers shared by the non-lazy wrappers. No three.js here. */

let webglCache: boolean | null = null;
export function hasWebGL(): boolean {
  if (webglCache !== null) return webglCache;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    webglCache = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglCache = false;
  }
  return webglCache;
}

const LOW_FPS_KEY = 'open-seat:cinema-low-fps';
export function markLowPerformance() {
  try {
    sessionStorage.setItem(LOW_FPS_KEY, '1');
  } catch {
    /* private mode */
  }
}
export function isLowPerformance(): boolean {
  try {
    return sessionStorage.getItem(LOW_FPS_KEY) === '1';
  } catch {
    return false;
  }
}

/** True on phones / coarse pointers. Used for DPR caps and MSAA. */
export function isHandheld(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
}

const RM_QUERY = '(prefers-reduced-motion: reduce)';
function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia(RM_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(RM_QUERY).matches,
    () => false,
  );
}

/** Becomes true once the page has painted and the main thread is idle. */
export function useAfterFirstPaint(eager = false): boolean {
  const [ready, setReady] = useState(eager);
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    const go = () => !cancelled && setReady(true);
    const raf = requestAnimationFrame(() => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
      if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 900 });
      else setTimeout(go, 200);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [ready]);
  return ready;
}

let stagePromise: Promise<typeof import('./stage/Stage')> | null = null;
/** Start downloading the 3D chunk (safe to call many times). */
export function preloadCinema() {
  if (!stagePromise) {
    stagePromise = import('./stage/Stage');
    stagePromise.catch(() => {
      stagePromise = null;
    });
  }
  return stagePromise;
}
