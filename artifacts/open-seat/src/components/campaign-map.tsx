import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { STYLE } from '@/components/tables-map';

export interface CampaignPin { id: string; lat: number; lng: number; title: string }

/**
 * A small dusk map of campaigns near a point. Pins come straight from each campaign's own
 * latitude and longitude on LaunchGood; campaigns that share a spot (many use a city centre)
 * are grouped into one numbered pin.
 */
export default function CampaignMap({ pins, centre, radiusKm, selectedId, onSelect }: {
  pins: CampaignPin[];
  centre: { lat: number; lng: number };
  radiusKm: number;
  selectedId: string | null;
  onSelect: (ids: string[]) => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const dataRef = useRef({ pins, centre, radiusKm });
  dataRef.current = { pins, centre, radiusKm };

  const apply = (map: maplibregl.Map, fit: boolean) => {
    const { pins: ps, centre: c, radiusKm: km } = dataRef.current;
    // Group pins that sit on the same spot
    const spots = new Map<string, { lat: number; lng: number; ids: string[]; title: string }>();
    for (const p of ps) {
      const k = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
      const s = spots.get(k) ?? { lat: p.lat, lng: p.lng, ids: [], title: p.title };
      s.ids.push(p.id);
      spots.set(k, s);
    }
    (map.getSource('campaigns') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: [...spots.values()].map((s) => ({
        type: 'Feature' as const,
        properties: { ids: s.ids.join(','), count: s.ids.length, label: s.ids.length > 1 ? String(s.ids.length) : '' },
        geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
      })),
    });
    (map.getSource('you') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } }],
    });
    if (fit) {
      const dLat = km / 111;
      const dLng = km / (111 * Math.max(0.2, Math.cos((c.lat * Math.PI) / 180)));
      map.fitBounds([[c.lng - dLng, c.lat - dLat], [c.lng + dLng, c.lat + dLat]], { padding: 24, duration: 900, maxZoom: 12 });
    }
  };

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: { ...STYLE, projection: { type: 'mercator' } },
      center: [centre.lng, centre.lat],
      zoom: 8,
      maxZoom: 14,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.on('load', () => {
      const empty = { type: 'FeatureCollection' as const, features: [] };
      map.addSource('you', { type: 'geojson', data: empty });
      map.addSource('campaigns', { type: 'geojson', data: empty });
      map.addLayer({ id: 'you-ring', type: 'circle', source: 'you', paint: { 'circle-radius': 9, 'circle-color': 'rgba(255,255,255,0.12)', 'circle-stroke-color': '#fdf4e3', 'circle-stroke-width': 1.5 } });
      map.addLayer({ id: 'you-dot', type: 'circle', source: 'you', paint: { 'circle-radius': 3.5, 'circle-color': '#fdf4e3' } });
      map.addLayer({ id: 'c-glow', type: 'circle', source: 'campaigns', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'count'], 1, 14, 30, 30], 'circle-color': '#f4a940', 'circle-opacity': 0.22, 'circle-blur': 0.7 } });
      map.addLayer({ id: 'c-core', type: 'circle', source: 'campaigns', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'count'], 1, 6, 30, 15], 'circle-color': '#1d1c3c', 'circle-stroke-color': '#f4a940', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'c-count', type: 'symbol', source: 'campaigns', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-allow-overlap': true }, paint: { 'text-color': '#fdf4e3' } });
      map.on('click', 'c-core', (e) => {
        const ids = String(e.features?.[0]?.properties?.['ids'] ?? '').split(',').filter(Boolean);
        if (ids.length) onSelectRef.current(ids);
      });
      map.on('mouseenter', 'c-core', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'c-core', () => { map.getCanvas().style.cursor = ''; });
      apply(map, true);
    });
    return () => { map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const key = `${centre.lat.toFixed(3)},${centre.lng.toFixed(3)},${radiusKm}`;
  useEffect(() => {
    const map = mapRef.current;
    if (map?.isStyleLoaded() && map.getSource('campaigns')) apply(map, true);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const map = mapRef.current;
    if (map?.isStyleLoaded() && map.getSource('campaigns')) apply(map, false);
  }, [pins]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    const p = pins.find((x) => x.id === selectedId);
    if (map && p) map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 10.5), duration: 700 });
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="!absolute inset-0 h-full w-full" role="img" aria-label={`Map of ${pins.length} campaigns near the chosen place`} />;
}
