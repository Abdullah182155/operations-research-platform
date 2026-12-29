import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getRouteColor } from '../utils/format';
import { useI18n } from '../i18n';
import type { PlanRoute, UnassignedOrder } from '../api/types';

export interface MapDepotPoint {
  id: string;
  reference: string;
  name: string;
  latitude: number;
  longitude: number;
}

interface RouteMapProps {
  routes: PlanRoute[];
  unassigned: UnassignedOrder[];
  depots?: MapDepotPoint[];
  selectedRouteId?: string | null;
  selectedOrderId?: string | null;
  onSelectOrder?: (orderId: string) => void;
  onSelectRoute?: (routeId: string) => void;
  compact?: boolean;
}

/** Creates a pin DOM element strictly via textContent/DOM APIs (no HTML interpolation). */
export function createPinElement(
  className: string,
  text: string,
  options?: { title?: string; background?: string; opacity?: string }
): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.textContent = text;
  if (options?.title) el.title = options.title;
  if (options?.background) el.style.background = options.background;
  if (options?.opacity) el.style.opacity = options.opacity;
  return el;
}

/** Creates a tooltip DOM element strictly via textContent/createTextNode (XSS-safe). */
export function createTooltipElement(
  strongText: string | null,
  suffixText: string | null,
  secondLine?: string | null
): HTMLElement {
  const container = document.createElement('div');
  if (strongText !== null) {
    const strong = document.createElement('strong');
    strong.textContent = strongText;
    container.appendChild(strong);
  }
  if (suffixText) {
    container.appendChild(document.createTextNode(suffixText));
  }
  if (secondLine) {
    container.appendChild(document.createElement('br'));
    const sub = document.createElement('span');
    sub.textContent = secondLine;
    container.appendChild(sub);
  }
  return container;
}

export function RouteMap({
  routes,
  unassigned,
  depots = [],
  selectedRouteId = null,
  selectedOrderId = null,
  onSelectOrder,
  onSelectRoute,
  compact = false,
}: RouteMapProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [30.0444, 31.2357],
      zoom: 11,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const bounds: L.LatLngExpression[] = [];
    const depotSeen = new Set<string>();

    // Routes & stops
    routes.forEach((route, rIdx) => {
      const color = getRouteColor(rIdx);
      const dimmed = selectedRouteId !== null && selectedRouteId !== route.id;
      const latLngs: L.LatLngExpression[] = [[route.depot_latitude, route.depot_longitude]];
      route.stops.forEach((s) => latLngs.push([s.latitude, s.longitude]));
      latLngs.push([route.depot_latitude, route.depot_longitude]);

      const poly = L.polyline(latLngs, {
        color,
        weight: dimmed ? 2 : 3.5,
        opacity: dimmed ? 0.3 : 0.9,
      }).addTo(group);
      poly.on('click', () => onSelectRoute?.(route.id));

      if (!depotSeen.has(route.depot_id)) {
        depotSeen.add(route.depot_id);
        bounds.push([route.depot_latitude, route.depot_longitude]);
        L.marker([route.depot_latitude, route.depot_longitude], {
          icon: L.divIcon({
            className: '',
            html: createPinElement('map-pin-depot', 'D', { title: route.depot_reference }),
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
        })
          .bindTooltip(createTooltipElement(route.depot_reference, null), { direction: 'top' })
          .addTo(group);
      }

      route.stops.forEach((stop) => {
        bounds.push([stop.latitude, stop.longitude]);
        const isSelected = selectedOrderId === stop.order_id;
        const marker = L.marker([stop.latitude, stop.longitude], {
          icon: L.divIcon({
            className: '',
            html: createPinElement(
              `map-pin-stop ${isSelected ? 'selected' : ''}`,
              String(stop.stop_sequence),
              { background: color, opacity: dimmed ? '0.4' : '1' }
            ),
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          }),
        });
        marker.bindTooltip(
          createTooltipElement(
            stop.order_id,
            ` (${route.vehicle_reference} #${stop.stop_sequence})`,
            stop.location_label
          ),
          { direction: 'top' }
        );
        marker.on('click', () => {
          onSelectRoute?.(route.id);
          onSelectOrder?.(stop.order_id);
        });
        marker.addTo(group);
      });
    });

    // Extra depots
    depots.forEach((d) => {
      if (depotSeen.has(d.id)) return;
      bounds.push([d.latitude, d.longitude]);
      L.marker([d.latitude, d.longitude], {
        icon: L.divIcon({
          className: '',
          html: createPinElement('map-pin-depot', 'D', { title: d.reference }),
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .bindTooltip(createTooltipElement(d.reference, ` — ${d.name}`))
        .addTo(group);
    });

    // Unassigned pins
    unassigned.forEach((u) => {
      bounds.push([u.latitude, u.longitude]);
      const unassignedLabel = t('map.unassignedTooltip', { id: u.order_id });
      const marker = L.marker([u.latitude, u.longitude], {
        icon: L.divIcon({
          className: '',
          html: createPinElement('map-pin-unassigned', '!', {
            title: unassignedLabel,
          }),
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
      });
      marker.bindTooltip(createTooltipElement(unassignedLabel, null, u.reason_code));
      marker.on('click', () => onSelectOrder?.(u.order_id));
      marker.addTo(group);
    });

    if (bounds.length === 1 && bounds[0]) {
      map.setView(bounds[0], 13);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [32, 32], maxZoom: 13 });
    }
  }, [routes, unassigned, depots, selectedRouteId, selectedOrderId, onSelectOrder, onSelectRoute, t]);

  return (
    <div>
      <div className={`map-shell ${compact ? 'compact' : ''}`}>
        <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
      </div>
      <div className="map-legend">
        <span className="map-legend-item">
          <span className="map-pin-depot" style={{ width: 16, height: 16, fontSize: 9 }}>
            D
          </span>
          {t('map.depotLegend')}
        </span>
        {routes.map((r, i) => (
          <span key={r.id} className="map-legend-item">
            <span className="legend-swatch" style={{ background: getRouteColor(i) }} />
            <bdi dir="ltr" className="mono">
              {r.vehicle_reference}
            </bdi>{' '}
            ({r.stops.length})
          </span>
        ))}
        {unassigned.length > 0 && (
          <span className="map-legend-item">
            <span className="map-pin-unassigned" style={{ width: 16, height: 16, fontSize: 10 }}>
              !
            </span>
            {t('map.unassignedLegend')} ({unassigned.length})
          </span>
        )}
        <span className="fs-xs text-muted" style={{ marginInlineStart: 'auto' }}>
          {t('map.attributionNotice')}
        </span>
      </div>
    </div>
  );
}

/** Interactive coordinate-pin confirmation widget (NO silent geocoding or Nominatim calls). */
export function PinPickerMap({
  latitude,
  longitude,
  onChange,
}: {
  latitude: number;
  longitude: number;
  onChange: (lat: number, lon: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const valid = Number.isFinite(latitude) && Number.isFinite(longitude);
    const center: L.LatLngExpression = valid ? [latitude, longitude] : [30.0444, 31.2357];
    const map = L.map(containerRef.current, { center, zoom: 12, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    const marker = L.marker(center, {
      icon: L.divIcon({
        className: '',
        html: createPinElement('map-pin-stop selected', 'P', { background: '#0f6b6e' }),
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
    }).addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lon = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([lat, lon]);
      onChange(lat, lon);
    });
    mapRef.current = map;
    markerRef.current = marker;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      markerRef.current.setLatLng([latitude, longitude]);
      mapRef.current.setView([latitude, longitude]);
    }
  }, [latitude, longitude]);

  return (
    <div className="map-shell compact">
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
    </div>
  );
}
