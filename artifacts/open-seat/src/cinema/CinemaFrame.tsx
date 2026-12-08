import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { TableSceneProps } from './shots';
import { hasWebGL, isLowPerformance, markLowPerformance, preloadCinema, useAfterFirstPaint, usePrefersReducedMotion } from './support';

/*
 * The light wrapper every scene goes through. It never imports three.js:
 * the 3D stage is a separate lazy chunk that only loads after first paint,
 * when the frame is near the viewport, and when WebGL is available.
 *
 * Fallback ladder: poster still (always rendered first) → live canvas
 * cross-fades over it → on error / lost context / sustained < 20 fps the
 * canvas is removed and the poster stays.
 */

const Stage = lazy(() => preloadCinema());

class StageBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('[cinema] 3D scene unavailable, showing poster', error);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface CinemaFrameProps {
  scene: Omit<TableSceneProps, 'onDone'>;
  poster: (state: { failed: boolean; reducedMotion: boolean }) => ReactNode;
  className?: string;
  /** Finite, skippable shot (seatClose, globe, pullBack growth). */
  skippable?: boolean;
  onDone?: () => void;
  /** Start the chunk download immediately (scene was triggered by the user). */
  eager?: boolean;
  /** Jump straight to the end state (already played once). */
  startAtEnd?: boolean;
  /** How long a finite shot may wait for 3D before the poster plays instead (ms). */
  loadBudgetMs?: number;
  /** Visible overlay content (rendered above the canvas, not aria-hidden). */
  children?: ReactNode;
}

export function CinemaFrame({ scene, poster, className, skippable, onDone, eager, startAtEnd, loadBudgetMs = 1800, children }: CinemaFrameProps) {
  const reducedMotion = usePrefersReducedMotion();
  const painted = useAfterFirstPaint(eager);
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [seen, setSeen] = useState(false);
  const [docVisible, setDocVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  const [supported] = useState(() => typeof window !== 'undefined' && hasWebGL() && !isLowPerformance());
  const [failed, setFailed] = useState(!supported);
  const [live, setLive] = useState(false);
  const [skipSignal, setSkipSignal] = useState(startAtEnd ? 1 : 0);
  const [running, setRunning] = useState(!!skippable && !startAtEnd);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = useCallback(() => {
    setRunning(false);
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current?.();
  }, []);

  useEffect(() => {
    if (eager) preloadCinema().catch(() => undefined);
  }, [eager]);

  // offscreen → pause
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        setInView(e.isIntersecting);
        if (e.isIntersecting) setSeen(true);
      },
      { rootMargin: '120px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // hidden tab → pause
  useEffect(() => {
    const on = () => setDocVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // A finite shot never holds the user hostage: if 3D isn't up in time, the poster plays it.
  useEffect(() => {
    if (!skippable || startAtEnd || live || failed || !seen) return;
    const t = setTimeout(() => setFailed(true), loadBudgetMs);
    return () => clearTimeout(t);
  }, [skippable, startAtEnd, live, failed, loadBudgetMs, seen]);
  useEffect(() => {
    if (!failed || !running) return;
    const t = setTimeout(finish, reducedMotion ? 400 : 1400);
    return () => clearTimeout(t);
  }, [failed, running, finish, reducedMotion]);
  // hard cap: nothing between the user and information runs longer than 4 s once visible
  useEffect(() => {
    if (!running || !live) return;
    const t = setTimeout(finish, 4200);
    return () => clearTimeout(t);
  }, [running, live, finish]);
  // re-arm for repeatable shots (growing table)
  useEffect(() => {
    if (skippable && scene.shot === 'pullBack' && !reducedMotion && live) {
      doneRef.current = false;
      setRunning(true);
    }
  }, [scene.seatCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = useCallback(() => {
    if (!running) return;
    if (live && !failed) setSkipSignal((n) => n + 1);
    finish();
  }, [running, live, failed, finish]);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && skip();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, skip]);

  const mountStage = supported && !failed && painted && seen;

  return (
    <div ref={ref} className={cn('relative isolate overflow-hidden bg-[hsl(238_45%_10%)]', className)} onClick={running ? skip : undefined}>
      <div aria-hidden="true" className="absolute inset-0">
        <div className={cn('absolute inset-0 transition-opacity duration-700', live && !failed ? 'opacity-0' : 'opacity-100')}>
          {poster({ failed, reducedMotion })}
        </div>
        {mountStage && (
          <div className={cn('absolute inset-0 transition-opacity duration-700 ease-out', live ? 'opacity-100' : 'opacity-0')}>
            <StageBoundary onError={() => setFailed(true)}>
              <Suspense fallback={null}>
                <Stage
                  {...scene}
                  active={inView && docVisible}
                  reducedMotion={reducedMotion}
                  skipSignal={skipSignal}
                  onReady={() => setLive(true)}
                  onDone={finish}
                  onPerfFail={() => {
                    markLowPerformance();
                    setFailed(true);
                  }}
                  onFail={() => setFailed(true)}
                />
              </Suspense>
            </StageBoundary>
          </div>
        )}
      </div>
      {children}
      {running && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            skip();
          }}
          aria-label="Skip animation"
          className="absolute right-3 top-3 z-10 rounded-full bg-black/35 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/85 backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[hsl(36_90%_62%)]"
        >
          Skip
        </button>
      )}
    </div>
  );
}
