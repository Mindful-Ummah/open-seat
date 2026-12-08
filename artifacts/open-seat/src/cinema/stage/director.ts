import type { SceneUniforms } from './materials';

/** Mutable timeline shared by the worlds. Advanced once per rendered frame. */
export interface Director {
  /** Scene clock (s). Frozen under reduced motion. */
  time: number;
  /** Seconds since the current finite run started. */
  shotTime: number;
  /** Length of the current run (0 = none / loop). */
  duration: number;
  /** Set by skip(); worlds jump to the end state. */
  skipped: boolean;
  reducedMotion: boolean;
  /** Seconds since the maghrib moment started (-1 = not playing). */
  maghribTime: number;
  U: SceneUniforms;
}

export function createDirector(U: SceneUniforms, reducedMotion: boolean): Director {
  return { time: 0, shotTime: 0, duration: 0, skipped: false, reducedMotion, maghribTime: -1, U };
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent exponential approach. */
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
