import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './tables-map.css';
// MapLibre v6 resolves its worker relative to its own module, which Vite's pre-bundling moves.
// Let Vite bundle the worker and hand MapLibre the URL (works in dev and in the production build).
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import { listDirectoryMasjids, type MapMarker, type DirectoryMasjid } from '@workspace/api-client-react';
import { waveGeometry, type MaghribPhase } from '@/lib/sun';

/**
 * Tonight's tables on a dusk-indigo world map.
 *
 * Privacy (Rule 3): the server already snaps every home table to the centre of a ~1 km cell and never
 * sends coordinates or addresses; the map also caps zoom at 15. Masjid iftars use exact public pins.
 *
 * Layers, bottom to top: OpenFreeMap vector tiles (no key) → optional OpenStreetMap masjid directory
 * (zoomed in only, clearly "not vouched") → clustered lantern glows for tonight's seats.
 *
 * The Maghrib Wave: the map is a globe; the night side of the planet is shaded and the edge where
 * the sun is setting right now glows gold. Cities where iftar is happening pulse. All of it is
 * computed from the clock (lib/sun.ts), never from invented data.
 */

export const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: 'Open Seat Dusk',
  projection: { type: 'globe' },
  sky: {
    'sky-color': '#051a1d',
    'horizon-color': '#1f5a5f',
    'fog-color': '#0b2b30',
    'sky-horizon-blend': 0.7,
    'horizon-fog-blend': 0.7,
    'fog-ground-blend': 0.5,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 0.7, 7, 0],
  },
  sources: {
    omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#0b2b30' } },
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#071e22' } },
    { id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover', paint: { 'fill-color': '#0d2c30', 'fill-opacity': 0.6 } },
    { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': '#0f3035', 'fill-opacity': 0.55 } },
    {
      id: 'boundary-country', type: 'line', source: 'omt', 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': '#2a5a5f', 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 6, 1.2], 'line-opacity': 0.8 },
    },
    {
      id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary']]],
      paint: { 'line-color': '#173c41', 'line-width': 0.8 },
    },
    {
      id: 'roads-major', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 6,
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'trunk', 'motorway']]],
      paint: { 'line-color': '#22494e', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 14, 2.2] },
    },
    {
      id: 'buildings-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13,
      paint: {
        'fill-extrusion-color': '#163a3f',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 0.75],
      },
    },
    {
      id: 'country-labels', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 5,
      filter: ['==', ['get', 'class'], 'country'],
      layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-transform': 'uppercase', 'text-letter-spacing': 0.15 },
      paint: { 'text-color': '#5f8f93', 'text-halo-color': '#0b2b30', 'text-halo-width': 1 },
    },
    {
      id: 'place-labels', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4,
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'neighbourhood']]],
      layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 12, 12] },
      paint: { 'text-color': '#8db3b6', 'text-halo-color': '#0b2b30', 'text-halo-width': 1.2 },
    },
  ],
};

const AMBER = '#f4a940';

type PointGeom = { type: 'Point'; coordinates: [number, number] };
type PointFC = { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: PointGeom; properties: Record<string, unknown> }[] };

export function isWebGLSupported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

/** World shots (zoom ≤ 2) are sized to the container so the whole globe fits on a phone and fills a desktop. */
function worldZoom(width: number, zoom: number | undefined): number {
  const fit = width < 480 ? 1.1 : width < 800 ? 1.6 : 2.05;
  if (zoom === undefined) return fit;
  return zoom <= 2 ? fit : zoom;
}

function beaconsGeoJSON(beacons: { key: string; lat: number; lng: number; phase: string }[]): PointFC {
  return {
    type: 'FeatureCollection',
    features: beacons.map((b) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [b.lng, b.lat] }, properties: { key: b.key, phase: b.phase } })),
  };
}

function toGeoJSON(markers: MapMarker[]): PointFC {
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
      properties: { id: m.id, kind: m.kind, seats: m.seats_left, tables: m.table_count, full: m.seats_left <= 0 ? 1 : 0 },
    })),
  };
}

export interface MapFocus {
  lat: number;
  lng: number;
  zoom?: number;
  key?: string;
  /** Camera tilt (0 = straight down) and heading for cinematic shots. */
  pitch?: number;
  bearing?: number;
  /** After arriving, slowly turn this many degrees over `dwellMs`. */
  orbit?: number;
  dwellMs?: number;
  /** Flight speed (default 1.4); lower is slower and grander. */
  speed?: number;
  /** Fixed flight time, so a shot always lands on cue however far away it is. */
  durationMs?: number;
  /** Turn smoothly instead of flying up and over (used while scrubbing time). */
  ease?: boolean;
}

/** Lines of light linking places. Every thread is drawn from real data; none are decorative. */
export interface MapThreads {
  /** One path through every city in the order maghrib reaches it. */
  chain: [number, number][];
  /** Home-table area → the masjid that vouches for it. */
  vouch: [number, number][][];
  /** The signed-in person's paid virtual seats → the partner masjid. */
  giving: [number, number][][];
}

function linesFC(lines: [number, number][][]) {
  return {
    type: 'FeatureCollection' as const,
    features: lines.filter((l) => l.length > 1).map((l) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: l } })),
  };
}

/** A moving point of light along a line: transparent everywhere except just behind each head. */
function cometGradient(heads: number[], tail: number, color: string): maplibregl.ExpressionSpecification {
  const stops: [number, string][] = [[0, 'rgba(0,0,0,0)']];
  const clear = 'rgba(0,0,0,0)';
  let last = 0;
  const push = (at: number, c: string) => {
    const v = Math.min(0.9999, Math.max(last + 0.0002, at));
    if (v <= last) return;
    stops.push([v, c]);
    last = v;
  };
  for (const h of [...heads].sort((a, b) => a - b)) {
    push(h - tail, clear);
    push(h, color);
    push(h + 0.002, clear);
  }
  const expr: unknown[] = ['interpolate', ['linear'], ['line-progress']];
  for (const [at, c] of stops) expr.push(at, c);
  expr.push(1, clear);
  return expr as maplibregl.ExpressionSpecification;
}

const THREADS: { id: string; color: string; base: string; minzoom?: number; maxzoom?: number; width: number; tail: number; heads: number; period: number }[] = [
  { id: 'chain', color: '#fff1d0', base: '#6fd3c6', maxzoom: 7, width: 3, tail: 0.045, heads: 4, period: 30000 },
  { id: 'vouch', color: '#ffe3ad', base: AMBER, minzoom: 8, width: 2.2, tail: 0.45, heads: 1, period: 3600 },
  { id: 'giving', color: '#ffffff', base: '#f7b6c2', width: 3, tail: 0.3, heads: 1, period: 5200 },
];

export interface CityBeacon {
  key: string;
  lat: number;
  lng: number;
  phase: MaghribPhase;
}

export default function TablesMap({
  markers,
  focus,
  selectedId,
  onSelect,
  onViewportChange,
  showDirectory,
  onFallbackToList,
  onDirectoryStatus,
  waveTime = null,
  beacons,
  onUserInteract,
  threads,
  className,
}: {
  /** null hides the threads. */
  threads?: MapThreads | null;
  /** Time the Maghrib Wave is drawn for (ms). null = live, ticking every 30 s. */
  waveTime?: number | null;
  beacons?: CityBeacon[];
  /** The person grabbed the map themselves (used to stop the guided tour). */
  onUserInteract?: () => void;
  markers: MapMarker[];
  focus: MapFocus | null;
  selectedId: string | null;
  onSelect: (m: MapMarker | null) => void;
  onViewportChange?: (v: { lat: number; lng: number; zoom: number }) => void;
  showDirectory: boolean;
  onFallbackToList: () => void;
  onDirectoryStatus?: (s: { loading: boolean; count: number; note: string | null }) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const markersRef = useRef<MapMarker[]>(markers);
  const cb = useRef({ onSelect, onViewportChange, onDirectoryStatus, onFallbackToList, onUserInteract });
  cb.current = { onSelect, onViewportChange, onDirectoryStatus, onFallbackToList, onUserInteract };
  const waveRef = useRef<{ time: number | null; beacons: CityBeacon[] }>({ time: waveTime, beacons: beacons ?? [] });
  waveRef.current = { time: waveTime, beacons: beacons ?? [] };
  const threadsRef = useRef<MapThreads | null>(threads ?? null);
  threadsRef.current = threads ?? null;
  const directoryPopup = useRef<maplibregl.Popup | null>(null);
  const [mapError, setMapError] = useState(false);

  markersRef.current = markers;

  // Create map once
  useEffect(() => {
    if (!containerRef.current) return;
    if (!isWebGLSupported()) {
      cb.current.onFallbackToList();
      return;
    }
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: STYLE,
        center: focus ? [focus.lng, focus.lat] : [12, 22],
        zoom: worldZoom(containerRef.current.clientWidth, focus?.zoom),
        minZoom: 0.5,
        maxZoom: 15, // privacy cap: never closer than street-block level
        maxPitch: 62,
        attributionControl: false,
        renderWorldCopies: false,
        fadeDuration: reduceMotion ? 0 : 300,
      });
    } catch {
      cb.current.onFallbackToList();
      return;
    }
    map.addControl(
      new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap contributors · OpenFreeMap' }),
      'bottom-right',
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.on('error', (e) => {
      if (!map.loaded() && !readyRef.current) {
        setMapError(true);
        // tiles failing shouldn't kill the page; only a style/WebGL failure falls back
        if (String((e as unknown as { error?: { message?: string } }).error?.message ?? '').includes('WebGL')) cb.current.onFallbackToList();
      }
    });

    map.on('load', () => {
      readyRef.current = true;
      setMapError(false);

      // --- The Maghrib Wave: night side + the gold line where the sun is setting now ---
      const wave = waveGeometry(waveRef.current.time ?? Date.now());
      map.addSource('wave-night', { type: 'geojson', data: wave.night });
      map.addSource('wave-line', { type: 'geojson', data: wave.maghribLine });
      map.addLayer(
        {
          id: 'night-fill', type: 'fill', source: 'wave-night',
          paint: { 'fill-color': '#020c0e', 'fill-antialias': false, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.58, 6, 0.35, 9, 0] },
        },
        'country-labels',
      );
      map.addLayer(
        {
          id: 'maghrib-glow', type: 'line', source: 'wave-line', maxzoom: 9,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': AMBER, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 16, 6, 44], 'line-blur': ['interpolate', ['linear'], ['zoom'], 1, 14, 6, 40], 'line-opacity': 0.4 },
        },
        'country-labels',
      );
      map.addLayer(
        {
          id: 'maghrib-line', type: 'line', source: 'wave-line', maxzoom: 9,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#ffd98f', 'line-width': 1.4, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.95, 8, 0.5, 9, 0] },
        },
        'country-labels',
      );
      map.addSource('beacons', { type: 'geojson', data: beaconsGeoJSON(waveRef.current.beacons) });
      map.addLayer({
        id: 'beacon-soon', type: 'circle', source: 'beacons', maxzoom: 8, filter: ['==', ['get', 'phase'], 'soon'],
        paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': 26, 'circle-stroke-color': AMBER, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.35 },
      });
      map.addLayer({
        id: 'beacon-pulse', type: 'circle', source: 'beacons', maxzoom: 8, filter: ['==', ['get', 'phase'], 'iftar'],
        paint: { 'circle-color': AMBER, 'circle-radius': 30, 'circle-blur': 0.6, 'circle-opacity': 0.28 },
      });

      // --- Threads: lines of light linking places ---
      for (const t of THREADS) {
        const data = threadsRef.current ? linesFC(t.id === 'chain' ? [threadsRef.current.chain] : threadsRef.current[t.id as 'vouch' | 'giving']) : linesFC([]);
        map.addSource(`thread-${t.id}`, { type: 'geojson', lineMetrics: true, data });
        const zoomRange = { ...(t.minzoom !== undefined ? { minzoom: t.minzoom } : {}), ...(t.maxzoom !== undefined ? { maxzoom: t.maxzoom } : {}) };
        map.addLayer({
          id: `thread-${t.id}-base`, type: 'line', source: `thread-${t.id}`, ...zoomRange,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': t.base, 'line-width': t.id === 'chain' ? 1.3 : 1.4, 'line-opacity': t.id === 'chain' ? 0.6 : 0.85, ...(t.id === 'vouch' ? { 'line-dasharray': [1, 2.2] } : {}) },
        });
        map.addLayer({
          id: `thread-${t.id}-comet`, type: 'line', source: `thread-${t.id}`, ...zoomRange,
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: reduceMotion ? 'none' : 'visible' },
          paint: { 'line-width': t.width, 'line-blur': 1.2, 'line-gradient': cometGradient([0.5], t.tail, t.color) },
        });
        map.addLayer({
          id: `thread-${t.id}-halo`, type: 'line', source: `thread-${t.id}`, ...zoomRange,
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: reduceMotion ? 'none' : 'visible' },
          paint: { 'line-width': t.width * 4, 'line-blur': 8, 'line-opacity': 0.55, 'line-gradient': cometGradient([0.5], t.tail, AMBER) },
        });
      }

      map.addSource('directory', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'directory-dot', type: 'circle', source: 'directory', minzoom: 10,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 6],
          'circle-color': ['case', ['==', ['get', 'onOpenSeat'], 1], '#7fb2b6', '#c9bfa8'],
          'circle-stroke-color': '#0b2b30',
          'circle-stroke-width': 1.5,
          'circle-opacity': 0.9,
        },
      });

      map.addSource('tonight', {
        type: 'geojson',
        data: toGeoJSON(markersRef.current),
        cluster: true,
        promoteId: 'id',
        clusterRadius: 46,
        clusterMaxZoom: 11,
        clusterProperties: { seats: ['+', ['get', 'seats']], tables: ['+', ['get', 'tables']] },
      });

      // Cluster glow + core + count
      map.addLayer({
        id: 'cluster-glow', type: 'circle', source: 'tonight', filter: ['has', 'point_count'],
        paint: {
          'circle-color': AMBER,
          'circle-radius': ['interpolate', ['linear'], ['get', 'seats'], 1, 22, 50, 34, 400, 54],
          'circle-blur': 0.9,
          'circle-opacity': 0.55,
        },
      });
      map.addLayer({
        id: 'cluster-core', type: 'circle', source: 'tonight', filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#123b41',
          'circle-radius': ['interpolate', ['linear'], ['get', 'seats'], 1, 13, 50, 17, 400, 22],
          'circle-stroke-color': AMBER,
          'circle-stroke-width': 1.5,
        },
      });
      map.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'tonight', filter: ['has', 'point_count'],
        layout: { 'text-field': ['to-string', ['get', 'seats']], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true },
        paint: { 'text-color': '#f1f6f5' },
      });

      // Single places: home areas are soft ~1 km glows; masjids are crisp pins
      map.addLayer({
        id: 'home-glow', type: 'circle', source: 'tonight', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'kind'], 'home_area']],
        paint: {
          'circle-color': AMBER,
          'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 8, 6, 12, 22, 15, 120],
          'circle-blur': 0.85,
          'circle-opacity': ['case', ['==', ['get', 'full'], 1], 0.12, 0.42],
        },
      });
      map.addLayer({
        id: 'place-core', type: 'circle', source: 'tonight', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['==', ['get', 'kind'], 'masjid'], '#123b41', AMBER],
          'circle-radius': ['case', ['==', ['get', 'kind'], 'masjid'], 11, 9],
          'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'masjid'], AMBER, '#123b41'],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 4, 2],
          'circle-opacity': ['case', ['==', ['get', 'full'], 1], 0.5, 1],
        },
      });
      map.addLayer({
        id: 'place-count', type: 'symbol', source: 'tonight', filter: ['!', ['has', 'point_count']],
        layout: { 'text-field': ['to-string', ['get', 'seats']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
        paint: { 'text-color': ['case', ['==', ['get', 'kind'], 'masjid'], '#f1f6f5', '#0b2b30'] },
      });

      const pointer = (on: boolean) => () => (map.getCanvas().style.cursor = on ? 'pointer' : '');
      for (const id of ['cluster-core', 'place-core', 'directory-dot']) {
        map.on('mouseenter', id, pointer(true));
        map.on('mouseleave', id, pointer(false));
      }

      map.on('click', 'cluster-core', async (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = map.getSource('tonight') as maplibregl.GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(f.properties?.cluster_id as number);
        map.easeTo({ center: (f.geometry as unknown as PointGeom).coordinates, zoom: Math.min(zoom + 0.3, 14), duration: reduceMotion ? 0 : 700 });
      });
      map.on('click', 'place-core', (e) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        const m = markersRef.current.find((x) => x.id === id) ?? null;
        cb.current.onSelect(m);
      });
      map.on('click', 'directory-dot', (e) => {
        const p = e.features?.[0]?.properties as Record<string, string> | undefined;
        if (!p) return;
        directoryPopup.current?.remove();
        const div = document.createElement('div');
        div.className = 'os-popup';
        const title = document.createElement('p');
        title.className = 'os-popup-title';
        title.textContent = p['name'] ?? 'Masjid';
        const note = document.createElement('p');
        note.className = 'os-popup-note';
        note.textContent = p['onOpenSeat'] === '1'
          ? 'On Open Seat as a verified masjid.'
          : 'Listed in the OpenStreetMap directory. Not yet on Open Seat, so it has not vouched for any host.';
        const link = document.createElement('a');
        link.href = p['osmUrl'] ?? '#';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'os-popup-link';
        link.textContent = 'View on OpenStreetMap ↗';
        div.append(title, note, link);
        directoryPopup.current = new maplibregl.Popup({ closeButton: true, offset: 10, maxWidth: '260px' })
          .setLngLat((e.features![0]!.geometry as unknown as PointGeom).coordinates)
          .setDOMContent(div)
          .addTo(map);
      });
      map.on('click', (e) => {
        const hits = map.queryRenderedFeatures(e.point, { layers: ['cluster-core', 'place-core', 'directory-dot'] });
        if (!hits.length) cb.current.onSelect(null);
      });
      map.on('movestart', (e) => {
        if ((e as { originalEvent?: unknown }).originalEvent) cb.current.onUserInteract?.();
      });
      map.on('moveend', () => {
        const c = map.getCenter();
        cb.current.onViewportChange?.({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
      });
    });

    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __osMap?: maplibregl.Map }).__osMap = map;
    return () => {
      directoryPopup.current?.remove();
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    (map.getSource('tonight') as maplibregl.GeoJSONSource | undefined)?.setData(toGeoJSON(markers));
  }, [markers]);

  // Selection highlight
  const prevSel = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    if (prevSel.current) map.setFeatureState({ source: 'tonight', id: prevSel.current }, { selected: false });
    if (selectedId) map.setFeatureState({ source: 'tonight', id: selectedId }, { selected: true });
    prevSel.current = selectedId;
  }, [selectedId]);

  // Maghrib Wave: redraw for the chosen time, or keep it live
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const draw = () => {
      if (!readyRef.current) return;
      const g = waveGeometry(waveTime ?? Date.now());
      (map.getSource('wave-night') as maplibregl.GeoJSONSource | undefined)?.setData(g.night);
      (map.getSource('wave-line') as maplibregl.GeoJSONSource | undefined)?.setData(g.maghribLine);
    };
    if (readyRef.current) draw();
    else map.once('load', draw);
    if (waveTime !== null) return;
    const t = window.setInterval(draw, 30_000);
    return () => window.clearInterval(t);
  }, [waveTime]);

  // City beacons (iftar now / soon) + a slow pulse where iftar is happening
  const beaconKey = (beacons ?? []).map((b) => `${b.key}:${b.phase}`).join('|');
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => (map.getSource('beacons') as maplibregl.GeoJSONSource | undefined)?.setData(beaconsGeoJSON(waveRef.current.beacons));
    if (readyRef.current) apply();
    else map.once('load', apply);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduceMotion || !waveRef.current.beacons.some((b) => b.phase === 'iftar')) return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 66 || document.hidden || !readyRef.current || map.getZoom() >= 8) return; // ~15 fps, world view only
      last = now;
      const k = (now % 2600) / 2600; // 0 → 1 every 2.6 s
      if (!map.getLayer('beacon-pulse')) return;
      map.setPaintProperty('beacon-pulse', 'circle-radius', 20 + k * 30);
      map.setPaintProperty('beacon-pulse', 'circle-opacity', 0.34 * (1 - k));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [beaconKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Threads: data + travelling light
  const threadsKey = threads ? `${threads.chain.length}:${threads.chain[0]?.join()}:${threads.vouch.length}:${threads.giving.length}` : 'off';
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const th = threadsRef.current;
      for (const t of THREADS) {
        const lines = !th ? [] : t.id === 'chain' ? [th.chain] : th[t.id as 'vouch' | 'giving'];
        (map.getSource(`thread-${t.id}`) as maplibregl.GeoJSONSource | undefined)?.setData(linesFC(lines));
      }
    };
    if (readyRef.current) apply();
    else map.once('load', apply);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduceMotion || !threads) return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 50 || document.hidden || !readyRef.current) return; // ~20 fps
      last = now;
      const z = map.getZoom();
      for (const t of THREADS) {
        if ((t.maxzoom !== undefined && z >= t.maxzoom) || (t.minzoom !== undefined && z < t.minzoom)) continue;
        if (!map.getLayer(`thread-${t.id}-comet`)) continue;
        const k = (now % t.period) / t.period;
        const heads = Array.from({ length: t.heads }, (_, i) => (k + i / t.heads) % 1);
        map.setPaintProperty(`thread-${t.id}-comet`, 'line-gradient', cometGradient(heads, t.tail, t.color));
        map.setPaintProperty(`thread-${t.id}-halo`, 'line-gradient', cometGradient(heads, t.tail, t.id === 'giving' ? '#f7b6c2' : AMBER));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [threadsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fly to focus (with optional tilt, heading and a slow orbit on arrival)
  const flight = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const token = ++flight.current;
    const target = { center: [focus.lng, focus.lat] as [number, number], zoom: worldZoom(map.getContainer().clientWidth, focus.zoom ?? 11), pitch: focus.pitch ?? 0, bearing: focus.bearing ?? 0 };
    const go = () => {
      if (reduceMotion) {
        map.jumpTo(target);
        return;
      }
      if (focus.ease) {
        map.easeTo({ ...target, duration: focus.durationMs ?? 300, essential: true });
        return;
      }
      map.flyTo({ ...target, curve: 1.5, essential: true, ...(focus.durationMs ? { duration: focus.durationMs } : { speed: focus.speed ?? 1.4 }) });
      if (focus.orbit) {
        map.once('moveend', () => {
          if (flight.current !== token) return; // a newer shot (or the person) took over
          map.easeTo({ bearing: target.bearing + focus.orbit!, duration: focus.dwellMs ?? 6000, easing: (t) => t, essential: true });
        });
      }
    };
    if (readyRef.current) go();
    else map.once('load', go);
  }, [focus?.lat, focus?.lng, focus?.zoom, focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Directory layer: fetch for the viewport when zoomed in
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let timer: number | undefined;
    let cancelled = false;
    const setDir = (features: DirectoryMasjid[]) => {
      const src = map.getSource('directory') as maplibregl.GeoJSONSource | undefined;
      src?.setData({
        type: 'FeatureCollection',
        features: features.map((m) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
          properties: { name: m.name, osmUrl: m.osmUrl, onOpenSeat: m.onOpenSeat ? 1 : 0 },
        })),
      });
    };
    const load = () => {
      if (!showDirectory || !readyRef.current) {
        setDir([]);
        cb.current.onDirectoryStatus?.({ loading: false, count: 0, note: null });
        return;
      }
      if (map.getZoom() < 10) {
        setDir([]);
        cb.current.onDirectoryStatus?.({ loading: false, count: 0, note: 'Zoom in to a city to see the masjid directory.' });
        return;
      }
      const b = map.getBounds();
      cb.current.onDirectoryStatus?.({ loading: true, count: 0, note: null });
      listDirectoryMasjids({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() })
        .then((r) => {
          if (cancelled) return;
          setDir(r.masjids);
          cb.current.onDirectoryStatus?.({
            loading: false,
            count: r.masjids.length,
            note: r.tooWide ? 'Zoom in further for the directory.' : !r.live ? 'The OpenStreetMap directory is busy. Try again in a minute.' : null,
          });
        })
        .catch(() => !cancelled && cb.current.onDirectoryStatus?.({ loading: false, count: 0, note: 'Directory unavailable right now.' }));
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 700);
    };
    if (readyRef.current) schedule();
    else map.once('load', schedule);
    map.on('moveend', schedule);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      map.off('moveend', schedule);
    };
  }, [showDirectory]);

  return (
    <div className={className ?? 'relative h-full w-full'} data-testid="tables-map-container">
      <div className="os-stars absolute inset-0" aria-hidden />
      <div ref={containerRef} className="!absolute inset-0 h-full w-full" aria-label="Map of tonight's open seats" role="region" />
      {mapError && (
        <div className="pointer-events-none absolute inset-x-0 top-14 mx-auto w-fit rounded-full bg-[#0b2b30]/90 px-3 py-1 text-[11px] text-[#f1f6f5]">
          Map tiles are slow to load…
        </div>
      )}
    </div>
  );
}
