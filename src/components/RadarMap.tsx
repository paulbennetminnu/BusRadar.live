import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { DATA_SOURCE_META } from '../data/corridors';
import type { BusState, CityClusterSummary, FilterSource, LatLng, ModeFilter } from '../types/bus';
import {
  COMPUTED_CITY_ROUTES,
  COMPUTED_CORRIDORS,
  advanceBusPosition,
  computeCityClusters,
  filterBuses,
  getCityRouteBadge,
} from '../utils/simulation';

export interface MapCameraTarget {
  lat: number;
  lng: number;
  zoom: number;
  /** Increment to re-trigger flyTo even for the same coordinates */
  seq: number;
}

const CITY_ZOOM_THRESHOLD = 10;

interface RadarMapProps {
  busesRef: React.MutableRefObject<BusState[]>;
  busesSnapshot: BusState[];
  selectedBusId: string | null;
  filterSource: FilterSource;
  modeFilter: ModeFilter;
  searchQuery: string;
  isPlaying: boolean;
  simSpeed: number;
  nearbyLocation: LatLng | null;
  nearbyRadiusKm: number;
  nearbyLabel: string | null;
  cameraTarget: MapCameraTarget | null;
  liveCityCounts?: Record<string, number>;
  onSelectBus: (busId: string) => void;
  onSelectCluster: (cluster: CityClusterSummary) => void;
  onViewportChange?: (bbox: { south: number; west: number; north: number; east: number; zoom: number }) => void;
  onMapReady?: (api: { zoomIn: () => void; zoomOut: () => void }) => void;
}

const CITY_ROUTE_PILL_ZOOM = 11.25;

function buildBusMarkerHtml(
  bus: BusState,
  isSelected: boolean,
  animateLivery: boolean,
  showRoutePill = false
): string {
  const sourceColor = DATA_SOURCE_META[bus.dataSource].color;
  const isCity = bus.serviceKind === 'city';
  const defaultFill = isCity
    ? bus.busClass.toLowerCase().includes('ac') || bus.busClass.toLowerCase().includes('electric') || bus.busClass.toLowerCase().includes('e-bus')
      ? '#22d3ee'
      : '#10b981'
    : sourceColor;
  const fillColor = bus.sponsor ? bus.sponsor.color : defaultFill;
  const strokeColor = isSelected ? '#f8fafc' : '#070b12';
  const strokeWidth = isSelected ? '2.2' : '1.4';
  const sponsorRing = bus.sponsor
    ? `<span class="bus-sponsor-ring" style="--sponsor-color:${bus.sponsor.color}"></span>`
    : '';
  const selectedRing = isSelected ? `<span class="bus-selected-ring"></span>` : '';
  const swapClass = animateLivery ? ' bus-livery-swap' : '';

  if (isCity) {
    const routeBadge = showRoutePill ? getCityRouteBadge(bus) : null;
    const pillHtml = routeBadge
      ? `<span class="city-route-pill${bus.sponsor ? ' is-sponsored' : ''}"${bus.sponsor ? ` style="--sponsor-color:${bus.sponsor.color}"` : ''}>${escapeTooltipHtml(routeBadge)}</span>`
      : '';
    // Compact top-down city bus silhouette with optional crisp route number badge (e.g. 222, 500D, 20A)
    return `
      <span
        class="bus-marker-btn is-city${isSelected ? ' is-selected' : ''}${swapClass}"
        data-bus-id="${bus.id}"
        aria-hidden="true"
      >
        ${selectedRing}
        ${sponsorRing}
        ${pillHtml}
        <span class="bus-marker-rotor" style="transform: rotate(${bus.headingDeg.toFixed(1)}deg);">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <!-- Side mirrors -->
            <rect x="5.2" y="5.5" width="1.6" height="1.1" rx="0.5" fill="${strokeColor}" />
            <rect x="17.2" y="5.5" width="1.6" height="1.1" rx="0.5" fill="${strokeColor}" />
            <!-- City bus body -->
            <rect
              x="6.8"
              y="3.2"
              width="10.4"
              height="17.6"
              rx="3"
              fill="${fillColor}"
              stroke="${strokeColor}"
              stroke-width="${strokeWidth}"
            />
            <!-- Front windshield -->
            <rect x="8.1" y="5.1" width="7.8" height="3.1" rx="1.1" fill="#0b1120" fill-opacity="0.9" />
            <!-- Headlights -->
            <rect x="8.1" y="3.8" width="2" height="0.9" rx="0.4" fill="#fef08a" />
            <rect x="13.9" y="3.8" width="2" height="0.9" rx="0.4" fill="#fef08a" />
            <!-- Roof AC / battery unit + confidence dot -->
            <rect x="9.1" y="10" width="5.8" height="6.8" rx="1.2" fill="#0f172a" fill-opacity="0.28" />
            <circle cx="12" cy="13.4" r="2.1" fill="${sourceColor}" stroke="#070b12" stroke-width="1" />
            <!-- Rear taillights -->
            <rect x="8.3" y="19.3" width="2.1" height="0.9" rx="0.4" fill="#fb7185" />
            <rect x="13.6" y="19.3" width="2.1" height="0.9" rx="0.4" fill="#fb7185" />
          </svg>
        </span>
      </span>
    `;
  }

  // Larger top-down highway coach silhouette for intercity buses
  return `
    <span
      class="bus-marker-btn${isSelected ? ' is-selected' : ''}${swapClass}"
      data-bus-id="${bus.id}"
      aria-hidden="true"
    >
      ${selectedRing}
      ${sponsorRing}
      <span class="bus-marker-rotor" style="transform: rotate(${bus.headingDeg.toFixed(1)}deg);">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <!-- Side mirrors -->
          <rect x="4.4" y="4.8" width="1.9" height="1.2" rx="0.5" fill="${strokeColor}" />
          <rect x="17.7" y="4.8" width="1.9" height="1.2" rx="0.5" fill="${strokeColor}" />
          <!-- Coach body -->
          <rect
            x="6"
            y="2.1"
            width="12"
            height="19.8"
            rx="3.2"
            fill="${fillColor}"
            stroke="${strokeColor}"
            stroke-width="${strokeWidth}"
          />
          <!-- Panoramic front windshield -->
          <path
            d="M7.6 5.2C7.8 4.1 8.8 3.6 12 3.6C15.2 3.6 16.2 4.1 16.4 5.2L16.1 7.8H7.9L7.6 5.2Z"
            fill="#0b1120"
            fill-opacity="0.9"
          />
          <!-- Dual headlights -->
          <rect x="7.6" y="2.6" width="2.3" height="1" rx="0.4" fill="#fef08a" />
          <rect x="14.1" y="2.6" width="2.3" height="1" rx="0.4" fill="#fef08a" />
          <!-- Roof AC pods -->
          <rect x="8.8" y="9.4" width="6.4" height="3.8" rx="1" fill="#f8fafc" fill-opacity="0.32" />
          <rect x="9.4" y="14.6" width="5.2" height="3.2" rx="0.9" fill="#0f172a" fill-opacity="0.28" />
          <!-- Rear window & taillights -->
          <rect x="8.3" y="19.1" width="7.4" height="1.2" rx="0.4" fill="#0b1120" fill-opacity="0.72" />
          <rect x="7.6" y="20.7" width="2.4" height="0.9" rx="0.4" fill="#fb7185" />
          <rect x="14" y="20.7" width="2.4" height="0.9" rx="0.4" fill="#fb7185" />
        </svg>
      </span>
    </span>
  `;
}

function getBusAccessibleLabel(bus: BusState): string {
  const kind = bus.serviceKind === 'city' ? 'City bus' : 'Intercity bus';
  return `${kind} ${bus.serviceNumber} ${bus.operatorName} ${bus.busClass}, ${DATA_SOURCE_META[bus.dataSource].label}, ${bus.corridorLabel}`;
}

function escapeTooltipHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildBusTooltipHtml(bus: BusState): string {
  const sourceLabel = DATA_SOURCE_META[bus.dataSource].label;
  const sourceColor = DATA_SOURCE_META[bus.dataSource].color;
  const kindTag = bus.serviceKind === 'city' ? ` · ${bus.cityName} City` : ` · ${bus.highway}`;
  const routeBadge = bus.serviceKind === 'city' ? getCityRouteBadge(bus) : null;
  const headline = routeBadge
    ? `<span style="display:inline-flex;align-items:center;gap:5px;"><span style="background:rgba(34,211,238,0.18);border:1px solid rgba(34,211,238,0.45);color:#67e8f9;font-family:'IBM Plex Mono',monospace;font-weight:700;font-size:10.5px;padding:0.5px 4px;border-radius:4px;">${escapeTooltipHtml(routeBadge)}</span><span style="font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:10.5px;color:#e2e8f0;">${escapeTooltipHtml(bus.vehicleLabel || bus.operatorCode)}</span></span>`
    : `<span style="font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:11px;color:#f8fafc;">${escapeTooltipHtml(bus.serviceNumber)}</span>`;
  const sponsorLine = bus.sponsor
    ? `<div style="font-size:10px;color:${bus.sponsor.color};margin-top:2px;font-weight:600;">AD · ${escapeTooltipHtml(bus.sponsor.brandName)}${bus.sponsor.tagline ? ` — ${escapeTooltipHtml(bus.sponsor.tagline)}` : ''}${bus.sponsor.bidAmount ? ` (₹${bus.sponsor.bidAmount.toLocaleString('en-IN')})` : ''}</div>`
    : '';
  return `
    <div style="min-width:152px;line-height:1.3;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        ${headline}
        <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:#94a3b8;">${bus.speedKmh} km/h</span>
      </div>
      <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">${escapeTooltipHtml(bus.operatorName)}${escapeTooltipHtml(kindTag)}</div>
      <div style="font-size:10px;color:${sourceColor};margin-top:2px;font-weight:500;">${sourceLabel}</div>
      ${sponsorLine}
    </div>
  `;
}

const PRIMARY_HUB_CODES = new Set([
  'IXJ', 'DEL', 'LKO', 'GAU', 'CCU', 'BBI', 'BZA', 'MAA', 'BLR', 'COK', 'BOM', 'AMD', 'HYD', 'NAG',
]);

const HUB_TOOLTIP_DIRECTION: Record<string, { dir: L.Direction; offset: [number, number] }> = {
  IXJ: { dir: 'top', offset: [0, -6] },
  ATQ: { dir: 'left', offset: [-6, 0] },
  LDH: { dir: 'left', offset: [-6, 0] },
  IXC: { dir: 'right', offset: [6, 0] },
  SML: { dir: 'right', offset: [6, 0] },
  MNL: { dir: 'top', offset: [0, -6] },
  DEL: { dir: 'right', offset: [6, -2] },
  GGN: { dir: 'left', offset: [-6, 0] },
  JAI: { dir: 'left', offset: [-6, 0] },
  AGR: { dir: 'bottom', offset: [0, 6] },
  GWL: { dir: 'left', offset: [-6, 0] },
  LKO: { dir: 'top', offset: [0, -6] },
  CNB: { dir: 'bottom', offset: [0, 6] },
  VNS: { dir: 'bottom', offset: [0, 6] },
  PAT: { dir: 'top', offset: [0, -6] },
  IXB: { dir: 'top', offset: [0, -6] },
  GAU: { dir: 'right', offset: [6, 0] },
  DHN: { dir: 'bottom', offset: [0, 6] },
  CCU: { dir: 'right', offset: [6, 0] },
  BBI: { dir: 'right', offset: [6, 0] },
  RPR: { dir: 'bottom', offset: [0, 6] },
  NAG: { dir: 'top', offset: [0, -6] },
  ISK: { dir: 'top', offset: [0, -6] },
  UDR: { dir: 'left', offset: [-6, 0] },
  AMD: { dir: 'left', offset: [-6, 0] },
  BDQ: { dir: 'right', offset: [6, 0] },
  STV: { dir: 'left', offset: [-6, 0] },
  BOM: { dir: 'left', offset: [-6, 0] },
  PNQ: { dir: 'bottom', offset: [0, 6] },
  GOA: { dir: 'left', offset: [-6, 0] },
  IXE: { dir: 'left', offset: [-6, 0] },
  COK: { dir: 'left', offset: [-6, 0] },
  TRV: { dir: 'left', offset: [-6, 0] },
  CAPE: { dir: 'bottom', offset: [0, 6] },
  IXM: { dir: 'right', offset: [6, 0] },
  SLM: { dir: 'right', offset: [6, 0] },
  BLR: { dir: 'left', offset: [-6, 0] },
  MAA: { dir: 'right', offset: [6, 0] },
  HYD: { dir: 'top', offset: [0, -6] },
  BZA: { dir: 'right', offset: [7, 2] },
  VSKP: { dir: 'right', offset: [6, -2] },
  ELR: { dir: 'top', offset: [0, -6] },
  GNT: { dir: 'bottom', offset: [0, 6] },
  NLR: { dir: 'right', offset: [6, 0] },
  RJY: { dir: 'top', offset: [0, -6] },
  LNV: { dir: 'top', offset: [0, -6] },
  SRPT: { dir: 'top', offset: [0, -6] },
  VLR: { dir: 'top', offset: [0, -6] },
  KGI: { dir: 'bottom', offset: [0, 6] },
  KRN: { dir: 'left', offset: [-6, 0] },
  ATP: { dir: 'left', offset: [-6, 0] },
  SLP: { dir: 'top', offset: [0, -6] },
};

// Offset cluster badges cleanly apart across all 6 regions at nationwide zoom
const CLUSTER_BADGE_OFFSET: Record<string, [number, number]> = {
  // North
  chandigarh: [0.65, -0.55],
  delhi: [0.25, -0.35],
  jaipur: [-0.35, -1.35],
  lucknow: [0.35, 0.85],
  // West
  ahmedabad: [0.35, -2.15],
  surat: [-0.25, -1.85],
  mumbai: [-0.05, -2.25],
  pune: [-1.35, -0.95],
  // Central
  indore: [0.15, 0.55],
  nagpur: [0.25, 0.65],
  // East
  kolkata: [0.35, 0.65],
  bhubaneswar: [-0.45, 0.75],
  // Northeast
  guwahati: [0.3, 0.15],
  // South
  hyderabad: [0.25, 0.65],
  vijayawada: [-0.45, 1.55],
  bengaluru: [0.15, -1.95],
  chennai: [-0.25, 1.95],
  kochi: [-0.55, -0.95],
};

const CLUSTER_SHORT_CODES: Record<string, string> = {
  chandigarh: 'CHD',
  delhi: 'DEL',
  jaipur: 'JAI',
  lucknow: 'LKO',
  ahmedabad: 'AMD',
  surat: 'STV',
  mumbai: 'BOM',
  pune: 'PNQ',
  indore: 'IDR',
  nagpur: 'NAG',
  kolkata: 'CCU',
  bhubaneswar: 'BBI',
  guwahati: 'GAU',
  hyderabad: 'HYD',
  vijayawada: 'BZA',
  bengaluru: 'BLR',
  chennai: 'MAA',
  kochi: 'COK',
};

const CLUSTER_HUB_CODES = new Set([
  'IXC', 'DEL', 'JAI', 'LKO',
  'AMD', 'STV', 'BOM', 'PNQ',
  'IDR', 'NAG',
  'CCU', 'BBI',
  'GAU',
  'HYD', 'BZA', 'BLR', 'MAA', 'COK',
]);

export function RadarMap({
  busesRef,
  busesSnapshot,
  selectedBusId,
  filterSource,
  modeFilter,
  searchQuery,
  isPlaying,
  simSpeed,
  nearbyLocation,
  nearbyRadiusKm,
  nearbyLabel,
  cameraTarget,
  liveCityCounts,
  onSelectBus,
  onSelectCluster,
  onViewportChange,
  onMapReady,
}: RadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const markerMetaRef = useRef<Map<string, string>>(new Map());
  const activeBusIdsRef = useRef<Set<string>>(new Set());
  const corridorLinesRef = useRef<Map<string, L.Polyline>>(new Map());
  const highwayLayerRef = useRef<L.LayerGroup | null>(null);
  const cityRoutesLayerRef = useRef<L.LayerGroup | null>(null);
  const primaryHubLayerRef = useRef<L.LayerGroup | null>(null);
  const clusterHubLabelsLayerRef = useRef<L.LayerGroup | null>(null);
  const secondaryHubLayerRef = useRef<L.LayerGroup | null>(null);
  const clusterLayerRef = useRef<L.LayerGroup | null>(null);
  const nearbyLayerRef = useRef<L.LayerGroup | null>(null);

  const initialZoom = typeof window !== 'undefined' && window.innerWidth < 640 ? 3.75 : 4.75;

  const [viewState, setViewState] = useState<{ zoom: number; tick: number }>({
    zoom: initialZoom,
    tick: 0,
  });

  const onSelectBusRef = useRef(onSelectBus);
  const onSelectClusterRef = useRef(onSelectCluster);
  const onViewportChangeRef = useRef(onViewportChange);
  const isPlayingRef = useRef(isPlaying);
  const simSpeedRef = useRef(simSpeed);

  onSelectBusRef.current = onSelectBus;
  onSelectClusterRef.current = onSelectCluster;
  onViewportChangeRef.current = onViewportChange;
  isPlayingRef.current = isPlaying;
  simSpeedRef.current = simSpeed;

  // Mount Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [22.3, 80.2],
      zoom: initialZoom,
      zoomSnap: 0.25,
      minZoom: 3.5,
      maxZoom: 15,
      zoomControl: false,
      preferCanvas: true,
    });

    // Free Esri Dark Gray Canvas basemap (no API key required)
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        opacity: 1,
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
      }
    ).addTo(map);

    // Subtle highway & border reference overlay
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        opacity: 0.32,
      }
    ).addTo(map);

    // Intercity highway corridor lines (hidden in City Buses mode so urban routes stay crisp)
    const highwayLayer = L.layerGroup().addTo(map);
    const lines = new Map<string, L.Polyline>();
    for (const corridor of COMPUTED_CORRIDORS) {
      L.polyline(corridor.points, {
        color: '#05080f',
        weight: 5.5,
        opacity: 0.72,
        interactive: false,
      }).addTo(highwayLayer);

      const line = L.polyline(corridor.points, {
        color: corridor.color,
        weight: 2.2,
        opacity: 0.56,
        smoothFactor: 1.2,
        interactive: false,
      }).addTo(highwayLayer);
      lines.set(corridor.id, line);
    }
    highwayLayerRef.current = highwayLayer;
    corridorLinesRef.current = lines;

    // Local arterial city routes layer (added only when zoomed into a city)
    const cityRoutesLayer = L.layerGroup();
    for (const route of COMPUTED_CITY_ROUTES) {
      L.polyline(route.points, {
        color: route.color,
        weight: 2,
        opacity: 0.52,
        dashArray: '4 4',
        interactive: false,
      }).addTo(cityRoutesLayer);
    }
    cityRoutesLayerRef.current = cityRoutesLayer;

    // Zoom-aware major hub labels (cluster hub tooltips are suppressed when cluster badges are shown)
    const primaryLayer = L.layerGroup().addTo(map);
    const clusterHubLabelsLayer = L.layerGroup();
    const secondaryLayer = L.layerGroup();
    const seenCities = new Set<string>();
    for (const corridor of COMPUTED_CORRIDORS) {
      for (const stop of corridor.stops) {
        if (!stop.isMajorHub) continue;
        const key = `${stop.shortCode}`;
        if (seenCities.has(key)) continue;
        seenCities.add(key);

        const isPrimary = PRIMARY_HUB_CODES.has(stop.shortCode);
        const isClusterHub = CLUSTER_HUB_CODES.has(stop.shortCode);
        const dot = L.circleMarker([stop.lat, stop.lng], {
          radius: isPrimary ? 3.8 : 2.8,
          color: '#070b12',
          weight: 1.5,
          fillColor: isPrimary ? '#e2e8f0' : '#94a3b8',
          fillOpacity: 0.92,
          interactive: false,
        });

        const shortName = stop.name.split(' ')[0];
        const placement = HUB_TOOLTIP_DIRECTION[stop.shortCode] ?? {
          dir: 'top' as L.Direction,
          offset: [0, -6] as [number, number],
        };
        dot.bindTooltip(shortName, {
          permanent: true,
          direction: placement.dir,
          offset: placement.offset,
          className: 'city-label-tooltip',
        });
        if (isClusterHub) {
          dot.addTo(clusterHubLabelsLayer);
        } else {
          dot.addTo(isPrimary ? primaryLayer : secondaryLayer);
        }
      }
    }
    primaryHubLayerRef.current = primaryLayer;
    clusterHubLabelsLayerRef.current = clusterHubLabelsLayer;
    secondaryHubLayerRef.current = secondaryLayer;

    const syncLabelAndRouteLayers = () => {
      const z = map.getZoom();
      setViewState((prev) => ({ zoom: z, tick: prev.tick + 1 }));
      const b = map.getBounds();
      onViewportChangeRef.current?.({
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
        zoom: z,
      });
    };

    map.on('zoomend', syncLabelAndRouteLayers);
    map.on('moveend', syncLabelAndRouteLayers);
    syncLabelAndRouteLayers();

    clusterLayerRef.current = L.layerGroup().addTo(map);
    nearbyLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    onMapReady?.({
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
    });

    // Smooth 60 FPS requestAnimationFrame bus movement
    // Performance optimization: only advance & mutate DOM markers for currently mounted/visible buses
    // (city buses are culled when zoomed out or outside the viewport bounds).
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dtSec = Math.min(0.12, (now - lastTime) / 1000);
      lastTime = now;

      if (isPlayingRef.current && dtSec > 0) {
        const list = busesRef.current;
        const activeIds = activeBusIdsRef.current;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          // Keep real GTFS-RT GPS vehicles anchored to live coordinates from the server feed
          if (b.id.startsWith('live-')) {
            continue;
          }
          // Skip animating offscreen / zoomed-out city buses for silky 60fps on mobile
          if (b.serviceKind === 'city' && !activeIds.has(b.id)) {
            continue;
          }
          const updated = advanceBusPosition(b, dtSec, simSpeedRef.current);
          list[i] = updated;
          const marker = markersRef.current.get(updated.id);
          if (marker) {
            marker.setLatLng([updated.position.lat, updated.position.lng]);
            const el = marker.getElement();
            const rotor = el?.querySelector('.bus-marker-rotor') as HTMLElement | null;
            if (rotor) {
              rotor.style.transform = `rotate(${updated.headingDeg.toFixed(1)}deg)`;
            }
          }
        }
      }

      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
      markerMetaRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle highway lines, local city arterial routes, and hub labels cleanly by zoom + mode
  useEffect(() => {
    const map = mapRef.current;
    const highwayLayer = highwayLayerRef.current;
    const cityRoutes = cityRoutesLayerRef.current;
    const primaryLayer = primaryHubLayerRef.current;
    const clusterHubLabels = clusterHubLabelsLayerRef.current;
    const secondaryLayer = secondaryHubLayerRef.current;
    if (!map || !cityRoutes || !highwayLayer || !primaryLayer || !clusterHubLabels || !secondaryLayer) {
      return;
    }

    const z = viewState.zoom;
    const showHighways = modeFilter !== 'city';
    const showCityDetail = z >= CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';
    const showClusters = z < CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';

    if (showHighways) {
      if (!map.hasLayer(highwayLayer)) map.addLayer(highwayLayer);
    } else {
      if (map.hasLayer(highwayLayer)) map.removeLayer(highwayLayer);
    }

    if (showCityDetail) {
      if (!map.hasLayer(cityRoutes)) map.addLayer(cityRoutes);
    } else {
      if (map.hasLayer(cityRoutes)) map.removeLayer(cityRoutes);
    }

    if (z < CITY_ZOOM_THRESHOLD) {
      if (!map.hasLayer(primaryLayer)) map.addLayer(primaryLayer);
    } else {
      if (map.hasLayer(primaryLayer)) map.removeLayer(primaryLayer);
    }

    if (z >= 6.25 && z < CITY_ZOOM_THRESHOLD) {
      if (!map.hasLayer(secondaryLayer)) map.addLayer(secondaryLayer);
    } else {
      if (map.hasLayer(secondaryLayer)) map.removeLayer(secondaryLayer);
    }

    // Only show static city labels for the 7 cluster cities when cluster badges are hidden
    if (z < CITY_ZOOM_THRESHOLD && !showClusters) {
      if (!map.hasLayer(clusterHubLabels)) map.addLayer(clusterHubLabels);
    } else {
      if (map.hasLayer(clusterHubLabels)) map.removeLayer(clusterHubLabels);
    }
  }, [viewState.zoom, modeFilter]);

  // Render glowing city cluster badges when zoomed out & city buses are enabled
  useEffect(() => {
    const layer = clusterLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const showClusters = viewState.zoom < CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';
    if (!showClusters) return;

    const matchingCityBuses = filterBuses(busesRef.current, filterSource, searchQuery, 'city');
    const useStableTotals =
      (filterSource === 'all' || filterSource === 'operator_gps') && !searchQuery.trim();
    const clusters = computeCityClusters(
      matchingCityBuses,
      useStableTotals ? liveCityCounts : undefined
    ).filter((c) => c.count > 0);

    for (const cluster of clusters) {
      const offset = CLUSTER_BADGE_OFFSET[cluster.id] ?? [0, 0];
      const lat = viewState.zoom <= 6.5 ? cluster.center[0] + offset[0] : cluster.center[0];
      const lng = viewState.zoom <= 6.5 ? cluster.center[1] + offset[1] : cluster.center[1];

      const shortCode = CLUSTER_SHORT_CODES[cluster.id] ?? cluster.name.slice(0, 3).toUpperCase();
      const countText = cluster.count.toLocaleString('en-IN');
      const html = `
        <span
          class="city-cluster-badge"
          style="--cluster-color:${cluster.color}"
          aria-hidden="true"
        >
          <span class="city-cluster-dot"></span>
          <span class="city-cluster-name-full">${cluster.name}</span>
          <span class="city-cluster-name-short">${shortCode}</span>
          <span aria-hidden="true">•</span>
          <span class="city-cluster-count">${countText}</span>
        </span>
      `;
      const icon = L.divIcon({
        className: 'city-cluster-wrap',
        html,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const unit = cluster.count === 1 ? 'city bus' : 'city buses';
      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset: 650,
        alt: `${cluster.name} city buses cluster, ${countText} ${unit}. Click to zoom in.`,
        title: `${cluster.name} • ${countText} ${unit}`,
      });
      marker.on('click', () => onSelectClusterRef.current(cluster));
      marker.addTo(layer);
      marker
        .getElement()
        ?.setAttribute(
          'aria-label',
          `${cluster.name} • ${countText} ${unit} (${cluster.operatorName})`
        );
    }
  }, [busesSnapshot, filterSource, modeFilter, searchQuery, viewState.zoom, busesRef, liveCityCounts]);

  // Sync visible bus markers (viewport-culling city buses for 60fps performance)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const filtered = filterBuses(busesRef.current, filterSource, searchQuery, modeFilter);
    const bounds = map.getBounds().pad(0.18);
    const showIndividualCity = viewState.zoom >= CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';

    const visible = filtered.filter((bus) => {
      if (bus.serviceKind === 'intercity') return true;
      if (!showIndividualCity) return false;
      return bounds.contains([bus.position.lat, bus.position.lng]);
    });

    const visibleIds = new Set(visible.map((b) => b.id));
    activeBusIdsRef.current = visibleIds;
    const now = Date.now();

    for (const [id, marker] of markersRef.current.entries()) {
      if (!visibleIds.has(id)) {
        map.removeLayer(marker);
        markersRef.current.delete(id);
        markerMetaRef.current.delete(id);
      }
    }

    const showRoutePill = viewState.zoom >= CITY_ROUTE_PILL_ZOOM;

    for (const bus of visible) {
      const isSelected = bus.id === selectedBusId;
      const isCity = bus.serviceKind === 'city';
      const recentlySwapped = Boolean(bus.liveryUpdatedAt && now - bus.liveryUpdatedAt < 900);
      const pillFlag = showRoutePill && isCity ? 'p1' : 'p0';
      const signature = `${bus.serviceKind}|${bus.dataSource}|${bus.routeNumber ?? ''}|${pillFlag}|${bus.sponsor?.color ?? ''}|${bus.sponsor?.brandName ?? ''}|${bus.sponsor?.tagline ?? ''}|${bus.sponsor?.bidAmount ?? ''}|${isSelected ? '1' : '0'}|${bus.liveryUpdatedAt ?? 0}`;
      const existing = markersRef.current.get(bus.id);
      const iconDim = isCity ? 26 : 34;

      if (!existing) {
        const icon = L.divIcon({
          className: 'bus-marker-wrap',
          html: buildBusMarkerHtml(bus, isSelected, recentlySwapped, showRoutePill),
          iconSize: [iconDim, iconDim],
          iconAnchor: [iconDim / 2, iconDim / 2],
        });
        const marker = L.marker([bus.position.lat, bus.position.lng], {
          icon,
          alt: getBusAccessibleLabel(bus),
          title: bus.serviceNumber,
          zIndexOffset: isSelected ? 1000 : bus.sponsor ? 320 : isCity ? 200 : 120,
        });
        marker.bindTooltip(buildBusTooltipHtml(bus), {
          direction: 'top',
          offset: [0, isCity ? -14 : -14],
          className: 'bus-hover-tooltip',
          opacity: 0.98,
        });
        marker.on('click', () => onSelectBusRef.current(bus.id));
        marker.addTo(map);
        marker.getElement()?.setAttribute('aria-label', getBusAccessibleLabel(bus));
        markersRef.current.set(bus.id, marker);
        markerMetaRef.current.set(bus.id, signature);
      } else {
        existing.setLatLng([bus.position.lat, bus.position.lng]);
        existing.setTooltipContent(buildBusTooltipHtml(bus));
        existing.setZIndexOffset(isSelected ? 1000 : bus.sponsor ? 320 : isCity ? 200 : 120);

        if (markerMetaRef.current.get(bus.id) !== signature) {
          const icon = L.divIcon({
            className: 'bus-marker-wrap',
            html: buildBusMarkerHtml(bus, isSelected, recentlySwapped, showRoutePill),
            iconSize: [iconDim, iconDim],
            iconAnchor: [iconDim / 2, iconDim / 2],
          });
          existing.setIcon(icon);
          existing.getElement()?.setAttribute('aria-label', getBusAccessibleLabel(bus));
          markerMetaRef.current.set(bus.id, signature);
        }
      }
    }
  }, [busesSnapshot, selectedBusId, filterSource, modeFilter, searchQuery, viewState, busesRef]);

  // Highlight selected bus corridor / dim others gently
  useEffect(() => {
    const selectedBus = busesRef.current.find((b) => b.id === selectedBusId) ?? null;
    for (const [corridorId, line] of corridorLinesRef.current.entries()) {
      if (modeFilter === 'city') {
        line.setStyle({ opacity: 0.14, weight: 1.4 });
      } else if (!selectedBus) {
        line.setStyle({ opacity: 0.56, weight: 2.2 });
      } else if (selectedBus.serviceKind === 'intercity' && corridorId === selectedBus.corridorId) {
        line.setStyle({ opacity: 0.94, weight: 3.6 });
      } else {
        line.setStyle({ opacity: 0.18, weight: 1.5 });
      }
    }
  }, [selectedBusId, modeFilter, busesRef]);

  // Draw Nearby Radar range ring & user pin
  useEffect(() => {
    const layer = nearbyLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!nearbyLocation) return;

    L.circle([nearbyLocation.lat, nearbyLocation.lng], {
      radius: nearbyRadiusKm * 1000,
      color: '#38bdf8',
      weight: 1.5,
      dashArray: '6 6',
      fillColor: '#38bdf8',
      fillOpacity: 0.06,
      interactive: false,
    }).addTo(layer);

    L.circle([nearbyLocation.lat, nearbyLocation.lng], {
      radius: (nearbyRadiusKm / 2) * 1000,
      color: '#38bdf8',
      weight: 1,
      dashArray: '3 5',
      fillOpacity: 0,
      opacity: 0.45,
      interactive: false,
    }).addTo(layer);

    const pin = L.circleMarker([nearbyLocation.lat, nearbyLocation.lng], {
      radius: 7,
      color: '#f8fafc',
      weight: 2.5,
      fillColor: '#38bdf8',
      fillOpacity: 1,
      interactive: false,
    });
    if (nearbyLabel) {
      pin.bindTooltip(`Radar: ${nearbyLabel}`, {
        permanent: true,
        direction: 'bottom',
        offset: [0, 8],
        className: 'city-label-tooltip',
      });
    }
    pin.addTo(layer);
  }, [nearbyLocation, nearbyRadiusKm, nearbyLabel]);

  // Smooth camera transitions when requested
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget) return;
    map.flyTo([cameraTarget.lat, cameraTarget.lng], cameraTarget.zoom, {
      duration: 0.85,
      easeLinearity: 0.25,
    });
  }, [cameraTarget]);

  return (
    <div
      ref={containerRef}
      data-testid="radar-map"
      className="w-full h-full z-0"
      role="region"
      aria-label="Live Indian intercity and city bus radar map"
    />
  );
}
