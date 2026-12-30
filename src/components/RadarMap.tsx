import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { DATA_SOURCE_META } from '../data/corridors';
import type {
  BusState,
  CityClusterSummary,
  FilterSource,
  LatLng,
  ModeFilter,
} from '../types/bus';
import {
  computeCityClusters,
  filterBuses,
  getCityRouteBadge,
  hashStableId,
  projectDeadReckoningPosition,
} from '../utils/simulation';

export interface MapCameraTarget {
  lat: number;
  lng: number;
  zoom: number;
  /** Increment to re-trigger flyTo even for the same coordinates */
  seq: number;
}

const CITY_ZOOM_THRESHOLD = 9.75;
const CITY_ROUTE_PILL_ZOOM = 11.25;
const COMPACT_MARKER_ZOOM = 0;

interface RadarMapProps {
  busesRef: React.MutableRefObject<BusState[]>;
  busesSnapshot: BusState[];
  selectedBusId: string | null;
  selectedRouteShape?: [number, number][] | null;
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

function getMinSpacingPx(zoom: number): number {
  if (zoom < 4.75) return 15;
  if (zoom < 6.0) return 13;
  if (zoom < 7.5) return 10;
  if (zoom < 9.0) return 7;
  return 0;
}

function buildBusMarkerHtml(
  bus: BusState,
  isSelected: boolean,
  animateLivery: boolean,
  showRoutePill = false,
  isCompact = false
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
  const strokeWidth = isSelected ? '2.2' : '1.3';
  const sponsorRing = bus.sponsor
    ? `<span class="bus-sponsor-ring" style="--sponsor-color:${bus.sponsor.color}"></span>`
    : '';
  const selectedRing = isSelected ? `<span class="bus-selected-ring"></span>` : '';
  const swapClass = animateLivery ? ' bus-livery-swap' : '';

  // Sleek, unobtrusive directional radar blip when zoomed out over all of India
  if (isCompact && !isSelected && !bus.sponsor) {
    return `
      <span
        class="bus-marker-btn is-compact${swapClass}"
        data-bus-id="${bus.id}"
        aria-hidden="true"
      >
        <span class="bus-marker-rotor" style="transform: rotate(${bus.headingDeg.toFixed(1)}deg);">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 2.5L18.2 19.2L12 15.6L5.8 19.2L12 2.5Z"
              fill="${fillColor}"
              stroke="#070b12"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </span>
    `;
  }

  if (isCity) {
    const routeBadge = showRoutePill ? getCityRouteBadge(bus) : null;
    const pillHtml = routeBadge
      ? `<span class="city-route-pill${bus.sponsor ? ' is-sponsored' : ''}"${bus.sponsor ? ` style="--sponsor-color:${bus.sponsor.color}"` : ''}>${escapeTooltipHtml(routeBadge)}</span>`
      : '';
    return `
      <span class="bus-marker-btn is-city${isSelected ? ' is-selected' : ''}${swapClass}" data-bus-id="${bus.id}" aria-hidden="true">
        ${selectedRing}${sponsorRing}${pillHtml}
        <span class="bus-marker-rotor" style="transform: rotate(${bus.headingDeg.toFixed(0)}deg);">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="6.5" y="3" width="11" height="18" rx="3" fill="${fillColor}" stroke="${strokeColor}" stroke-width="${strokeWidth}" />
            <rect x="8.2" y="5" width="7.6" height="3.2" rx="1" fill="#0b1120" fill-opacity="0.9" />
            <circle cx="12" cy="13.5" r="2.1" fill="${sourceColor}" stroke="#070b12" stroke-width="1" />
            <rect x="8.2" y="19.3" width="7.6" height="1" rx="0.4" fill="#fb7185" />
          </svg>
        </span>
      </span>
    `;
  }

  return `
    <span class="bus-marker-btn${isSelected ? ' is-selected' : ''}${swapClass}" data-bus-id="${bus.id}" aria-hidden="true">
      ${selectedRing}${sponsorRing}
      <span class="bus-marker-rotor" style="transform: rotate(${bus.headingDeg.toFixed(0)}deg);">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
          <rect x="6" y="2.2" width="12" height="19.6" rx="3.2" fill="${fillColor}" stroke="${strokeColor}" stroke-width="${strokeWidth}" />
          <path d="M7.6 5.2C7.8 4.1 8.8 3.6 12 3.6C15.2 3.6 16.2 4.1 16.4 5.2L16.1 7.8H7.9L7.6 5.2Z" fill="#0b1120" fill-opacity="0.9" />
          <rect x="8.6" y="9.6" width="6.8" height="6.8" rx="1" fill="#0f172a" fill-opacity="0.26" />
          <rect x="8.2" y="19.2" width="7.6" height="1.1" rx="0.4" fill="#fb7185" />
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
  const speedText = bus.speedKmh > 0 ? `${bus.speedKmh} km/h` : 'Live GPS';
  const sponsorLine = bus.sponsor
    ? `<div style="font-size:10px;color:${bus.sponsor.color};margin-top:2px;font-weight:600;">AD · ${escapeTooltipHtml(bus.sponsor.brandName)}${bus.sponsor.tagline ? ` — ${escapeTooltipHtml(bus.sponsor.tagline)}` : ''}${bus.sponsor.bidAmount ? ` (₹${bus.sponsor.bidAmount.toLocaleString('en-IN')})` : ''}</div>`
    : '';
  return `
    <div style="min-width:152px;line-height:1.3;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        ${headline}
        <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:#94a3b8;">${speedText}</span>
      </div>
      <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">${escapeTooltipHtml(bus.operatorName)}${escapeTooltipHtml(kindTag)}</div>
      <div style="font-size:10px;color:${sourceColor};margin-top:2px;font-weight:500;">${sourceLabel}</div>
      ${sponsorLine}
    </div>
  `;
}

// Offset cluster badges cleanly apart across all 6 regions without colliding
const CLUSTER_BADGE_OFFSET: Record<string, [number, number]> = {
  srinagar: [0.35, -0.15],
  chandigarh: [0.4, -0.55],
  delhi: [-0.05, -0.85],
  jaipur: [-0.3, -1.75],
  lucknow: [1.1, 1.05],
  varanasi: [-0.45, -0.35],
  patna: [0.45, 1.3],
  ahmedabad: [0.75, -2.85],
  surat: [-0.25, -1.55],
  mumbai: [-0.15, -1.65],
  pune: [-1.15, -0.95],
  indore: [-0.25, -0.55],
  bhopal: [0.55, 1.15],
  nagpur: [-0.35, 1.2],
  kolkata: [0.35, 0.65],
  bhubaneswar: [0.35, 1.25],
  guwahati: [0.35, 0.35],
  hyderabad: [0.45, -0.25],
  vijayawada: [-0.15, 1.9],
  bengaluru: [-0.25, -2.65],
  chennai: [-0.25, 2.7],
  kochi: [-0.65, -1.1],
};

const CLUSTER_SHORT_CODES: Record<string, string> = {
  srinagar: 'SXR',
  chandigarh: 'CHD',
  delhi: 'DEL',
  jaipur: 'JAI',
  lucknow: 'LKO',
  varanasi: 'VNS',
  patna: 'PAT',
  ahmedabad: 'AMD',
  surat: 'STV',
  mumbai: 'BOM',
  pune: 'PNQ',
  indore: 'IDR',
  bhopal: 'BPL',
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

interface DeadReckonState {
  baseLat: number;
  baseLng: number;
  syncedAtMs: number;
  headingDeg: number;
  speedKmh: number;
}

export function RadarMap({
  busesRef,
  busesSnapshot,
  selectedBusId,
  selectedRouteShape,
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
  const markerTooltipSigRef = useRef<Map<string, string>>(new Map());
  const deadReckonRef = useRef<Map<string, DeadReckonState>>(new Map());
  const clusterPointsRef = useRef<L.Point[]>([]);
  const clusterSigRef = useRef<string>('');
  const selectedRouteLayerRef = useRef<L.LayerGroup | null>(null);
  const clusterLayerRef = useRef<L.LayerGroup | null>(null);
  const nearbyLayerRef = useRef<L.LayerGroup | null>(null);
  const isInteractingRef = useRef(false);

  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
  const initialZoom = isMobileViewport ? 4 : 5;
  const initialCenter: [number, number] = isMobileViewport ? [22.0, 80.5] : [22.2, 79.8];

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
      center: initialCenter,
      zoom: initialZoom,
      zoomSnap: 1,
      zoomDelta: 1,
      minZoom: 4,
      maxZoom: 15,
      zoomControl: false,
      preferCanvas: true,
      fadeAnimation: true,
      markerZoomAnimation: false,
    });

    // Dedicated panes so real national highways sit crisply between dark base & labels
    const highwayPane = map.createPane('highwayPane');
    highwayPane.style.zIndex = '240';
    highwayPane.style.pointerEvents = 'none';
    highwayPane.className = 'leaflet-pane leaflet-highway-pane';

    const refPane = map.createPane('referencePane');
    refPane.style.zIndex = '260';
    refPane.style.pointerEvents = 'none';

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        opacity: 1,
        updateWhenZooming: false,
        updateWhenIdle: true,
        keepBuffer: 3,
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
      }
    ).addTo(map);

    // Real, pixel-aligned pan-India National Highway road network (zero dummy/misaligned lines)
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      {
        pane: 'highwayPane',
        maxZoom: 16,
        opacity: 0.72,
        updateWhenZooming: false,
        updateWhenIdle: true,
        keepBuffer: 2,
      }
    ).addTo(map);

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      {
        pane: 'referencePane',
        maxZoom: 16,
        opacity: 0.42,
        updateWhenZooming: false,
        updateWhenIdle: true,
        keepBuffer: 2,
      }
    ).addTo(map);

    selectedRouteLayerRef.current = L.layerGroup().addTo(map);
    clusterLayerRef.current = L.layerGroup().addTo(map);
    nearbyLayerRef.current = L.layerGroup().addTo(map);

    const onStartMove = () => {
      isInteractingRef.current = true;
    };

    const syncViewportState = () => {
      isInteractingRef.current = false;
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

    map.on('zoomstart', onStartMove);
    map.on('movestart', onStartMove);
    map.on('zoomend', syncViewportState);
    map.on('moveend', syncViewportState);
    syncViewportState();

    mapRef.current = map;
    onMapReady?.({
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
    });

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
      markerMetaRef.current.clear();
      markerTooltipSigRef.current.clear();
      deadReckonRef.current.clear();
      clusterSigRef.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw real GTFS road shape polyline when a bus is selected
  useEffect(() => {
    const layer = selectedRouteLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedRouteShape || selectedRouteShape.length < 2) return;

    L.polyline(selectedRouteShape, {
      color: '#05080f',
      weight: 6.5,
      opacity: 0.82,
      interactive: false,
    }).addTo(layer);

    L.polyline(selectedRouteShape, {
      color: '#38bdf8',
      weight: 3.2,
      opacity: 0.96,
      smoothFactor: 1.0,
      interactive: false,
    }).addTo(layer);
  }, [selectedRouteShape]);

  // Render glowing city cluster badges when zoomed out & city buses are enabled
  useEffect(() => {
    const map = mapRef.current;
    const layer = clusterLayerRef.current;
    if (!layer || !map) return;
    const showClusters = viewState.zoom < CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';
    if (!showClusters) {
      if (clusterSigRef.current !== 'hidden') {
        layer.clearLayers();
        clusterPointsRef.current = [];
        clusterSigRef.current = 'hidden';
      }
      return;
    }

    const matchingCityBuses = filterBuses(busesRef.current, filterSource, searchQuery, 'city');
    const useStableTotals =
      (filterSource === 'all' || filterSource === 'operator_gps') && !searchQuery.trim();
    const clusters = computeCityClusters(
      matchingCityBuses,
      useStableTotals ? liveCityCounts : undefined
    ).filter((c) => c.count > 0);

    const nextSig = `${viewState.zoom <= 6 ? 'o1' : 'o0'}|${clusters.map((c) => `${c.id}:${c.count}`).join(',')}`;
    // Always refresh screen-space cluster collision points without churning DOM when unchanged
    clusterPointsRef.current = clusters.map((cluster) => {
      const offset = CLUSTER_BADGE_OFFSET[cluster.id] ?? [0, 0];
      const lat = viewState.zoom <= 6 ? cluster.center[0] + offset[0] : cluster.center[0];
      const lng = viewState.zoom <= 6 ? cluster.center[1] + offset[1] : cluster.center[1];
      return map.latLngToContainerPoint([lat, lng]);
    });
    if (nextSig === clusterSigRef.current) return;
    clusterSigRef.current = nextSig;
    layer.clearLayers();

    for (const cluster of clusters) {
      const offset = CLUSTER_BADGE_OFFSET[cluster.id] ?? [0, 0];
      const lat = viewState.zoom <= 6 ? cluster.center[0] + offset[0] : cluster.center[0];
      const lng = viewState.zoom <= 6 ? cluster.center[1] + offset[1] : cluster.center[1];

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
        zIndexOffset: 720,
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
  }, [busesSnapshot, filterSource, modeFilter, searchQuery, viewState.zoom, viewState.tick, busesRef, liveCityCounts]);

  // Sync visible bus markers with deterministic screen-space decluttering so icons never pile up clumsily
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const filtered = filterBuses(busesRef.current, filterSource, searchQuery, modeFilter);
    const bounds = map.getBounds().pad(0.2);
    const showIndividualCity = viewState.zoom >= CITY_ZOOM_THRESHOLD && modeFilter !== 'intercity';
    const isCompact = viewState.zoom < COMPACT_MARKER_ZOOM;
    const minSpacingPx = getMinSpacingPx(viewState.zoom);
    const minSpacing2 = minSpacingPx * minSpacingPx;
    const showRoutePill = viewState.zoom >= CITY_ROUTE_PILL_ZOOM;
    const now = Date.now();

    // Candidate buses inside viewport
    const candidates = filtered.filter((bus) => {
      if (bus.id === selectedBusId) return true;
      if (bus.serviceKind === 'city' && !showIndividualCity) return false;
      return bounds.contains([bus.position.lat, bus.position.lng]);
    });

    // Stable priority order: selected > sponsored > live_gps > deterministic ID hash
    candidates.sort((a, b) => {
      if (a.id === selectedBusId) return -1;
      if (b.id === selectedBusId) return 1;
      const aSp = a.sponsor ? 1 : 0;
      const bSp = b.sponsor ? 1 : 0;
      if (aSp !== bSp) return bSp - aSp;
      const aLive = a.tier === 'live_gps' ? 1 : 0;
      const bLive = b.tier === 'live_gps' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return hashStableId(a.id) - hashStableId(b.id);
    });

    const visible: BusState[] = [];
    const placedPoints: L.Point[] = [];
    const dodgeClusters = viewState.zoom < 7 && clusterPointsRef.current.length > 0;
    const maxMarkers = typeof window !== 'undefined' && window.innerWidth < 640 ? 155 : 280;

    for (const bus of candidates) {
      const isHighPriority = bus.id === selectedBusId || Boolean(bus.sponsor);
      if (!isHighPriority && visible.length >= maxMarkers) continue;
      const pt = map.latLngToContainerPoint([bus.position.lat, bus.position.lng]);

      if (!isHighPriority && minSpacingPx > 0) {
        let tooClose = false;
        if (dodgeClusters) {
          for (let i = 0; i < clusterPointsRef.current.length; i++) {
            const cp = clusterPointsRef.current[i];
            const dx = pt.x - cp.x;
            const dy = pt.y - cp.y;
            if (Math.abs(dx) < 32 && Math.abs(dy) < 14) {
              tooClose = true;
              break;
            }
          }
        }
        if (!tooClose) {
          for (let i = 0; i < placedPoints.length; i++) {
            const p = placedPoints[i];
            const dx = pt.x - p.x;
            const dy = pt.y - p.y;
            if (dx * dx + dy * dy < minSpacing2) {
              tooClose = true;
              break;
            }
          }
        }
        if (tooClose) continue;
      }

      visible.push(bus);
      placedPoints.push(pt);
    }

    const visibleIds = new Set(visible.map((b) => b.id));

    for (const [id, marker] of markersRef.current.entries()) {
      if (!visibleIds.has(id)) {
        map.removeLayer(marker);
        markersRef.current.delete(id);
        markerMetaRef.current.delete(id);
        markerTooltipSigRef.current.delete(id);
        deadReckonRef.current.delete(id);
      }
    }

    for (const bus of visible) {
      const isSelected = bus.id === selectedBusId;
      const isCity = bus.serviceKind === 'city';
      const recentlySwapped = Boolean(bus.liveryUpdatedAt && now - bus.liveryUpdatedAt < 900);
      const useCompact = isCompact && !isSelected && !bus.sponsor;
      const pillFlag = showRoutePill && isCity ? 'p1' : 'p0';
      const signature = `${bus.serviceKind}|${bus.dataSource}|${bus.routeNumber ?? ''}|${pillFlag}|${useCompact ? 'c1' : 'c0'}|${bus.sponsor?.color ?? ''}|${bus.sponsor?.brandName ?? ''}|${isSelected ? '1' : '0'}|${bus.liveryUpdatedAt ?? 0}`;
      const tooltipSig = `${bus.speedKmh}|${bus.dataSource}|${bus.sponsor?.brandName ?? ''}|${bus.sponsor?.bidAmount ?? 0}`;
      const existing = markersRef.current.get(bus.id);
      const iconDim = useCompact ? 18 : isCity ? 24 : 28;

      // Refresh authoritative dead-reckoning anchor whenever server coords shift
      const prevAnchor = deadReckonRef.current.get(bus.id);
      if (
        !prevAnchor ||
        Math.abs(prevAnchor.baseLat - bus.position.lat) > 0.00015 ||
        Math.abs(prevAnchor.baseLng - bus.position.lng) > 0.00015
      ) {
        deadReckonRef.current.set(bus.id, {
          baseLat: bus.position.lat,
          baseLng: bus.position.lng,
          syncedAtMs: now,
          headingDeg: bus.headingDeg,
          speedKmh: bus.speedKmh,
        });
      }

      if (!existing) {
        const icon = L.divIcon({
          className: 'bus-marker-wrap',
          html: buildBusMarkerHtml(bus, isSelected, recentlySwapped, showRoutePill, useCompact),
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
          offset: [0, useCompact ? -8 : -13],
          className: 'bus-hover-tooltip',
          opacity: 0.98,
        });
        marker.on('click', () => onSelectBusRef.current(bus.id));
        marker.addTo(map);
        marker.getElement()?.setAttribute('aria-label', getBusAccessibleLabel(bus));
        markersRef.current.set(bus.id, marker);
        markerMetaRef.current.set(bus.id, signature);
        markerTooltipSigRef.current.set(bus.id, tooltipSig);
      } else {
        existing.setLatLng([bus.position.lat, bus.position.lng]);
        if (markerTooltipSigRef.current.get(bus.id) !== tooltipSig) {
          existing.setTooltipContent(buildBusTooltipHtml(bus));
          markerTooltipSigRef.current.set(bus.id, tooltipSig);
        }
        existing.setZIndexOffset(isSelected ? 1000 : bus.sponsor ? 320 : isCity ? 200 : 120);

        if (markerMetaRef.current.get(bus.id) !== signature) {
          const icon = L.divIcon({
            className: 'bus-marker-wrap',
            html: buildBusMarkerHtml(bus, isSelected, recentlySwapped, showRoutePill, useCompact),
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

  // Smooth, low-overhead dead-reckoning glide for visible moving buses (paused during drag/zoom)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const map = mapRef.current;
      if (!map || !isPlayingRef.current || isInteractingRef.current) return;
      const now = Date.now();
      const speedMult = simSpeedRef.current;
      const bounds = map.getBounds();

      for (const [id, marker] of markersRef.current.entries()) {
        const anchor = deadReckonRef.current.get(id);
        if (!anchor || anchor.speedKmh <= 1) continue;
        if (!bounds.contains([anchor.baseLat, anchor.baseLng])) continue;
        const elapsedSec = ((now - anchor.syncedAtMs) / 1000) * speedMult;
        if (elapsedSec <= 0.6) continue;
        const projected = projectDeadReckoningPosition(
          { lat: anchor.baseLat, lng: anchor.baseLng },
          anchor.headingDeg,
          anchor.speedKmh,
          elapsedSec,
          90
        );
        marker.setLatLng([projected.lat, projected.lng]);
      }
    }, 1800);

    return () => window.clearInterval(interval);
  }, []);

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
