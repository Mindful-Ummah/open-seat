import { cn } from '@/lib/utils';

const base = import.meta.env.BASE_URL;

/**
 * LaunchGood's wordmark (or just the heart mark), drawn in the surrounding text colour so it sits
 * on light and dark panels alike. Set the size with a height class, e.g. `h-4`.
 */
export function LaunchGoodLogo({ className, markOnly = false }: { className?: string; markOnly?: boolean }) {
  const url = `${base}images/${markOnly ? 'launchgood-mark' : 'launchgood-logo'}.png`;
  const mask = `url("${url}") center / contain no-repeat`;
  return (
    <span
      role="img"
      aria-label="LaunchGood"
      className={cn('inline-block shrink-0 bg-current align-middle', className)}
      style={{ aspectRatio: markOnly ? '52 / 44' : '450 / 44', WebkitMask: mask, mask }}
      data-testid="logo-launchgood"
    />
  );
}
