import { cn } from '@/lib/utils';

const IMG = import.meta.env.BASE_URL + 'images/table-at-dusk.png';

/**
 * Poster stills shown before 3D loads and as the permanent fallback.
 * The photo contains only objects (table, lanterns, arches), no people.
 * Lantern glows are CSS; they hold still under prefers-reduced-motion.
 */
export function TablePoster({ className, focus = 'wide', ignite = false }: { className?: string; focus?: 'wide' | 'seat'; ignite?: boolean }) {
  // The square photo is cover-fitted with container units, so the CSS glows
  // stay pinned to the photo's two lanterns at every aspect ratio.
  return (
    <div className={cn('cinema-poster absolute inset-0 overflow-hidden', className)}>
      <div className={cn('cinema-cover', focus === 'seat' && 'cinema-cover-seat')}>
        <img src={IMG} alt="" decoding="async" className="absolute inset-0 h-full w-full" />
        <span className={cn('cinema-lamp', ignite ? 'cinema-ignite' : 'cinema-flicker')} style={{ left: '51.5%', top: '65.5%' }} />
        <span className="cinema-lamp cinema-flicker cinema-lamp-sm" style={{ left: '81%', top: '71.5%' }} />
      </div>
    </div>
  );
}

export function GlobePoster({ className, fromLabel, toLabel }: { className?: string; fromLabel?: string; toLabel?: string }) {
  return (
    <div className={cn('absolute inset-0 overflow-hidden bg-[hsl(236_60%_5%)]', className)}>
      <div className="cinema-globe" />
      <div className="absolute inset-x-0 bottom-5 flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-[hsl(36_85%_70%)]">
        {fromLabel && <span>{fromLabel}</span>}
        {fromLabel && toLabel && <span className="h-px w-10 bg-[hsl(36_90%_62%/0.7)]" />}
        {toLabel && <span>{toLabel}</span>}
      </div>
    </div>
  );
}
