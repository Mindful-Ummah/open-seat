import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Clock, Landmark, ChevronRight, X } from 'lucide-react';
import type { MapMarker } from '@workspace/api-client-react';
import { Panel, TypeBadge, TYPE_LABEL } from '@/components/shell';

const DARK_INDIGO_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: 'Open Seat Dusk',
  sources: {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    },
  },
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#16162e' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: { 'fill-color': '#0f1024' },
    },
    {
      id: 'landuse-park',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      paint: { 'fill-color': '#191d36', 'fill-opacity': 0.5 },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'minor', 'service', 'tertiary'],
      paint: { 'line-color': '#232447', 'line-width': 0.8 },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'primary', 'secondary', 'trunk', 'motorway'],
      paint: { 'line-color': '#2e305c', 'line-width': 1.6 },
    },
    {
      id: 'place-labels',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: ['in', 'class', 'city', 'town', 'suburb', 'neighbourhood'],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
      },
      paint: {
        'text-color': '#8588b3',
        'text-halo-color': '#16162e',
        'text-halo-width': 1.2,
      },
    },
  ],
};

function isWebGLSupported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function markerAriaLabel(m: MapMarker): string {
  const types = m.table_types.map((t) => TYPE_LABEL[t] ?? t).join(', ');
  const place = m.kind === 'masjid' ? m.masjid_name || m.neighbourhood : `${m.neighbourhood} area`;
  return `${m.seats_left} seat${m.seats_left === 1 ? '' : 's'}, ${types}, ${place}`;
}

export default function TablesMap({
  markers,
  center,
  onFallbackToList,
}: {
  markers: MapMarker[];
  center: { lat: number; lng: number };
  onFallbackToList: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mlMarkersRef = useRef<maplibregl.Marker[]>([]);
  const [selected, setSelected] = useState<MapMarker | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!isWebGLSupported()) {
      onFallbackToList();
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: DARK_INDIGO_STYLE,
        center: [center.lng, center.lat],
        zoom: 12,
        minZoom: 9,
        maxZoom: 15, // Hard privacy cap: never zoom closer than street-block level on home markers
        attributionControl: false,
      });
    } catch {
      onFallbackToList();
      return;
    }

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: '© OpenStreetMap contributors',
      }),
      'bottom-right',
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    let errored = false;
    map.on('error', () => {
      if (!errored && !map.loaded()) {
        errored = true;
        onFallbackToList();
      }
    });

    mapRef.current = map;
    return () => {
      mlMarkersRef.current.forEach((mk) => mk.remove());
      mlMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [onFallbackToList]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ center: [center.lng, center.lat], duration: 500 });
  }, [center.lat, center.lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    mlMarkersRef.current.forEach((mk) => mk.remove());
    mlMarkersRef.current = [];

    for (const m of markers) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', markerAriaLabel(m));
      btn.setAttribute('data-testid', `map-marker-${m.kind}-${m.id}`);

      if (m.kind === 'masjid') {
        btn.className =
          'flex h-10 items-center gap-1 rounded-full border-2 border-[#f4a940] bg-[#1c1b3a] px-3 text-xs font-semibold text-[#fdf4e3] shadow-[0_0_18px_rgba(244,169,64,0.45)] transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[#f4a940]';
        btn.innerHTML = `<span style="color:#f4a940">◆</span><span>${m.seats_left}</span>`;
      } else {
        // Home area: soft radial lantern glow covering ~1 km cell; brightness scales with seats_left
        const isFull = m.seats_left <= 0;
        const intensity = Math.min(1, 0.35 + m.seats_left * 0.1);
        const size = Math.min(96, 62 + m.seats_left * 4);
        btn.style.width = `${size}px`;
        btn.style.height = `${size}px`;
        btn.style.borderRadius = '9999px';
        btn.style.display = 'flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.cursor = 'pointer';
        if (isFull) {
          btn.style.background = 'rgba(244, 169, 64, 0.08)';
          btn.style.border = '1.5px dashed rgba(244, 169, 64, 0.45)';
          btn.style.color = 'rgba(253, 244, 227, 0.65)';
        } else {
          btn.style.background = `radial-gradient(circle, rgba(244,169,64,${(intensity * 0.72).toFixed(2)}) 0%, rgba(244,169,64,${(intensity * 0.32).toFixed(2)}) 52%, rgba(244,169,64,0) 75%)`;
          btn.style.border = '1px solid rgba(244, 169, 64, 0.35)';
          btn.style.color = '#16162e';
        }
        btn.innerHTML = `<span style="font-weight:700;font-size:13px;background:${isFull ? 'rgba(22,22,46,0.75)' : '#f4a940'};color:${isFull ? '#fdf4e3' : '#16162e'};padding:2px 8px;border-radius:9999px;">${m.seats_left}</span>`;
      }

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setSelected(m);
      });

      const marker = new maplibregl.Marker({ element: btn, anchor: 'center' })
        .setLngLat([m.lng, m.lat])
        .addTo(map);
      mlMarkersRef.current.push(marker);
    }
  }, [markers]);

  const masjidBrothers = selected?.tables.filter((t) => t.type === 'brothers').reduce((s, t) => s + t.seatsLeft, 0) ?? 0;
  const masjidSisters = selected?.tables.filter((t) => t.type === 'sisters').reduce((s, t) => s + t.seatsLeft, 0) ?? 0;

  return (
    <div className="relative overflow-hidden rounded-3xl border border-border bg-[#16162e]" data-testid="tables-map-container">
      <div ref={containerRef} className="h-[62vh] min-h-[420px] w-full md:h-[600px]" />

      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2">
        <span className="rounded-full bg-[#16162e]/85 px-3 py-1 text-[11px] font-medium text-[#fdf4e3] backdrop-blur">
          Amber glows show ~1 km areas · exact addresses stay private
        </span>
      </div>

      {markers.length === 0 && (
        <div className="absolute inset-x-4 bottom-4 mx-auto max-w-sm">
          <Panel className="bg-card/95 p-4 text-center backdrop-blur">
            <p className="text-sm font-medium">No tables here yet. Set one?</p>
            <Link
              href="/host"
              className="mt-2.5 inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
            >
              Set a table
            </Link>
          </Panel>
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-x-0 bottom-16 z-50 px-3 pb-3 md:absolute md:inset-x-auto md:bottom-4 md:left-4 md:w-96 md:p-0"
          data-testid="map-bottom-sheet"
        >
          <Panel className="max-h-[55vh] overflow-y-auto p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
                  {selected.kind === 'masjid' ? 'Verified Masjid Iftar' : `${selected.neighbourhood} area (~1 km)`}
                </p>
                <h3 className="font-display text-xl">
                  {selected.kind === 'masjid' ? selected.masjid_name : `${selected.table_count} table${selected.table_count === 1 ? '' : 's'} · ${selected.seats_left} seats left`}
                </h3>
                {selected.kind === 'masjid' && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {masjidBrothers > 0 ? `Brothers: ${masjidBrothers} seats` : ''}
                    {masjidBrothers > 0 && masjidSisters > 0 ? ' · ' : ''}
                    {masjidSisters > 0 ? `Sisters: ${masjidSisters} seats` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close area details"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 divide-y divide-border">
              {selected.tables.map((t) => (
                <Link
                  key={t.id}
                  href={`/tables/${t.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:bg-secondary/40"
                  data-testid={`map-sheet-table-${t.id}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <TypeBadge type={t.type} />
                      <span className="truncate text-sm font-semibold">{t.neighbourhood}</span>
                    </div>
                    <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{t.iftarTime}</span>
                      <span className="inline-flex items-center gap-1 truncate"><Landmark className="h-3 w-3 shrink-0" />{t.vouchingMasjidName}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono-ui text-lg font-semibold text-primary">{t.seatsLeft}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </Link>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
