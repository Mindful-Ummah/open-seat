import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MapPin, Building2, Loader2 } from 'lucide-react';
import { suggestPlaces, type PlaceSuggestion } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';

/**
 * A text field that suggests areas and cities while typing (never streets). Free text is still
 * allowed: suggestions only help. Arrow keys move, Enter picks, Escape closes.
 */
export function PlaceSuggest({
  value, onChange, onPick, forHost = false, near, className, inputClassName, placeholder, required, maxLength, leading, trailing, ariaLabel, testId,
}: {
  value: string;
  onChange: (text: string) => void;
  onPick: (place: PlaceSuggestion) => void;
  /** Rank and limit to places near the signed-in host's vouching masjid. */
  forHost?: boolean;
  near?: { lat: number; lng: number } | null;
  className?: string;
  inputClassName?: string;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  leading?: ReactNode;
  trailing?: ReactNode;
  ariaLabel?: string;
  testId?: string;
}) {
  const listId = useId();
  const [items, setItems] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const justPicked = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = value.trim();
    if (justPicked.current) { justPicked.current = false; return; }
    if (q.length < 2) { setItems([]); setOpen(false); return; }
    const mine = ++seq.current;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const list = await suggestPlaces({ q, ...(forHost ? { forHost: true } : near ? { lat: near.lat, lng: near.lng } : {}) });
        if (mine !== seq.current) return;
        setItems(list);
        setActive(-1);
        setOpen(document.activeElement?.getAttribute('aria-controls') === listId && list.length > 0);
      } catch {
        if (mine === seq.current) setItems([]);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (p: PlaceSuggestion) => {
    justPicked.current = true;
    seq.current++;
    setOpen(false);
    setItems([]);
    onPick(p);
  };

  return (
    <div className={cn('relative', className)}>
      {leading}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => items.length > 0 && setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % items.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a <= 0 ? items.length - 1 : a - 1)); }
          else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(items[active]!); }
          else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
        }}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        className={inputClassName}
        data-testid={testId}
      />
      {loading ? <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : trailing}
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-2xl border border-card-border bg-card py-1 shadow-xl" data-testid={testId ? `${testId}-suggestions` : undefined}>
          {items.map((p, i) => (
            <li key={`${p.name}-${p.lat}-${p.lng}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseEnter={() => setActive(i)}
                className={cn('flex w-full items-center gap-3 px-3.5 py-2.5 text-left', i === active && 'bg-secondary')}
              >
                {p.kind === 'city' ? <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" /> : <MapPin className="h-4 w-4 shrink-0 text-accent" />}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.name}</span>
                  {p.context && <span className="block truncate text-xs text-muted-foreground">{p.context}</span>}
                </span>
              </button>
            </li>
          ))}
          <li className="px-3.5 pb-1 pt-1.5 text-[10px] text-muted-foreground" aria-hidden>Areas and cities only · © OpenStreetMap contributors</li>
        </ul>
      )}
    </div>
  );
}
