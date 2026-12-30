import { CITY_HUB_ANCHORS } from '../data/cityNetworks';
import type {
  BusState,
  CityClusterSummary,
  ComputedCityRoute,
  ComputedCorridor,
  CorridorStop,
  FilterSource,
  LatLng,
  LiveFeedsResponse,
  LiveRouteStop,
  ModeFilter,
  NearbyBusMatch,
  ReliabilityMetrics,
  ServiceKind,
  SponsorLivery,
  TimelineStopStatus,
} from '../types/bus';
import { bearingDeg, degToCardinal, formatEtaMinutes, haversineKm } from './geo';

/** No hardcoded dummy corridors or city routes remain. */
export const COMPUTED_CORRIDORS: ComputedCorridor[] = [];
export const CORRIDOR_BY_ID: Record<string, ComputedCorridor> = {};
export const COMPUTED_CITY_ROUTES: ComputedCityRoute[] = [];
export const CITY_ROUTE_BY_ID: Record<string, ComputedCityRoute> = {};

export const INTERCITY_SPONSOR_BASE_BID = 500;
export const CITY_SPONSOR_BASE_BID = 100;
export const DEFAULT_SPONSOR_BASE_BID = INTERCITY_SPONSOR_BASE_BID;
export const SPONSOR_BID_INCREMENT = 500;
export const DEFAULT_SIM_TIME_SCALE = 1;

export function getSponsorBaseBid(busOrKind: Pick<BusState, 'serviceKind'> | ServiceKind): number {
  const kind = typeof busOrKind === 'string' ? busOrKind : busOrKind.serviceKind;
  return kind === 'city' ? CITY_SPONSOR_BASE_BID : INTERCITY_SPONSOR_BASE_BID;
}

export function getMinimumNextBid(bus: BusState): number {
  return bus.sponsor?.bidAmount
    ? bus.sponsor.bidAmount + SPONSOR_BID_INCREMENT
    : getSponsorBaseBid(bus);
}

/**
 * Computes zoom-out city hub clusters exclusively from real server-indexed
 * live/schedule city counts and currently loaded buses. Zero fake baseline counts.
 */
export function computeCityClusters(
  buses: BusState[],
  stableLiveCityCounts?: Record<string, number>
): CityClusterSummary[] {
  return CITY_HUB_ANCHORS.map((city) => {
    const cityBuses = buses.filter((b) => b.serviceKind === 'city' && b.cityId === city.id);
    const liveCount = stableLiveCityCounts?.[city.id];
    const count = typeof liveCount === 'number' && liveCount > 0 ? liveCount : cityBuses.length;
    return {
      id: city.id,
      name: city.name,
      operatorName: city.operatorName,
      center: city.center,
      focusZoom: city.focusZoom,
      color: city.color,
      count,
      sponsoredCount: cityBuses.filter((b) => b.sponsor !== null).length,
    };
  });
}

/** Deterministic 32-bit FNV-1a hash so sampling & decluttering never flicker across polls. */
export function hashStableId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const EARTH_RADIUS_KM = 6371;

/**
 * Gently projects a moving bus forward along its real heading & speed between
 * authoritative server polls (capped at maxDriftSec so markers never run off-road).
 */
export function projectDeadReckoningPosition(
  position: LatLng,
  headingDeg: number,
  speedKmh: number,
  elapsedSec: number,
  maxDriftSec = 150
): LatLng {
  if (!Number.isFinite(speedKmh) || speedKmh <= 1 || elapsedSec <= 0) return position;
  const clampedSec = Math.min(elapsedSec, maxDriftSec);
  const distKm = (Math.min(speedKmh, 100) * clampedSec) / 3600;
  if (distKm <= 0.0001) return position;

  const brng = (headingDeg * Math.PI) / 180;
  const lat1 = (position.lat * Math.PI) / 180;
  const lng1 = (position.lng * Math.PI) / 180;
  const angDist = distKm / EARTH_RADIUS_KM;

  const sinLat2 = Math.sin(lat1) * Math.cos(angDist) + Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
      Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lng: (lng2 * 180) / Math.PI,
  };
}

/** No-op: authoritative positions come exclusively from real server GPS or IST GTFS timetable calculation. */
export function advanceBusPosition(bus: BusState, _deltaSeconds: number, _timeScale = 1): BusState {
  return bus;
}

export function getBusEndpoints(bus: BusState): { originName: string; destinationName: string } {
  if (bus.originName && bus.destinationName) {
    return { originName: bus.originName, destinationName: bus.destinationName };
  }
  if (bus.corridorLabel.includes('→')) {
    const [o, d] = bus.corridorLabel.split('→').map((s) => s.trim());
    if (o && d) return { originName: o, destinationName: d };
  }
  return {
    originName: bus.cityName ?? bus.operatorName,
    destinationName: bus.corridorLabel,
  };
}

/**
 * Projects a live GTFS-RT or Schedule-Estimated GTFS bus onto its real stop sequence
 * to compute passed stops, current/next stop, and realistic ETA minutes.
 */
export function buildLiveStopTimeline(
  bus: BusState,
  stops: LiveRouteStop[]
): TimelineStopStatus[] {
  if (!stops || stops.length === 0) return [];

  let nearestIdx = 0;
  let nearestDistKm = Infinity;
  for (let i = 0; i < stops.length; i++) {
    const d = haversineKm(bus.position, { lat: stops[i].lat, lng: stops[i].lon });
    if (d < nearestDistKm) {
      nearestDistKm = d;
      nearestIdx = i;
    }
  }

  const isCity = bus.serviceKind === 'city';
  const atStopThresholdKm = isCity ? 0.5 : 3.5;
  const effectiveSpeed = Math.max(isCity ? 18 : 32, bus.speedKmh);
  const nearestMin = stops[nearestIdx]?.minFromStart ?? 0;

  let cumulativeKm = 0;
  const kmFromStartList: number[] = [0];
  for (let i = 1; i < stops.length; i++) {
    cumulativeKm += haversineKm(
      { lat: stops[i - 1].lat, lng: stops[i - 1].lon },
      { lat: stops[i].lat, lng: stops[i].lon }
    );
    kmFromStartList.push(cumulativeKm);
  }
  const baseKm = kmFromStartList[nearestIdx] ?? 0;

  return stops.map((s, idx) => {
    const stopObj: CorridorStop = {
      id: s.id || `live-stop-${idx}`,
      name: s.name,
      shortCode: s.name.slice(0, 3).toUpperCase(),
      lat: s.lat,
      lng: s.lon,
      kmFromStart: kmFromStartList[idx] ?? 0,
      isMajorHub: idx === 0 || idx === stops.length - 1,
    };

    if (idx < nearestIdx) {
      return {
        stop: stopObj,
        status: 'completed',
        distanceDeltaKm: (kmFromStartList[idx] ?? 0) - baseKm,
        etaMinutes: 0,
        etaLabel: 'Passed',
      };
    }

    if (idx === nearestIdx) {
      const isAtStop = nearestDistKm <= atStopThresholdKm;
      const etaMin = isAtStop ? 0 : (nearestDistKm / effectiveSpeed) * 60;
      return {
        stop: stopObj,
        status: isAtStop ? 'current' : 'upcoming',
        distanceDeltaKm: isAtStop ? 0 : nearestDistKm,
        etaMinutes: etaMin,
        etaLabel: isAtStop ? 'At stop' : formatEtaMinutes(etaMin),
      };
    }

    const distDeltaKm = Math.max(0, (kmFromStartList[idx] ?? 0) - baseKm + nearestDistKm);
    const scheduleDeltaMin = s.minFromStart > nearestMin ? s.minFromStart - nearestMin : 0;
    const etaMin = scheduleDeltaMin > 0 ? scheduleDeltaMin : (distDeltaKm / effectiveSpeed) * 60;
    return {
      stop: stopObj,
      status: 'upcoming',
      distanceDeltaKm: distDeltaKm,
      etaMinutes: etaMin,
      etaLabel: formatEtaMinutes(etaMin),
    };
  });
}

/** Synthesizes a minimal stop timeline from prevStop/nextStop when full stop list hasn't loaded yet. */
export function buildStopTimeline(bus: BusState): TimelineStopStatus[] {
  const { originName, destinationName } = getBusEndpoints(bus);
  const points: TimelineStopStatus[] = [];

  if (bus.prevStopName && bus.nextStopName) {
    points.push({
      stop: {
        id: `${bus.id}-prev`,
        name: bus.prevStopName,
        shortCode: bus.prevStopName.slice(0, 3).toUpperCase(),
        lat: bus.position.lat,
        lng: bus.position.lng,
        kmFromStart: 0,
        isMajorHub: bus.prevStopName === originName,
      },
      status: bus.scheduleStatus === 'at_stop' ? 'current' : 'completed',
      distanceDeltaKm: 0,
      etaMinutes: 0,
      etaLabel: bus.scheduleStatus === 'at_stop' ? 'At stop' : 'Passed',
    });
    points.push({
      stop: {
        id: `${bus.id}-next`,
        name: bus.nextStopName,
        shortCode: bus.nextStopName.slice(0, 3).toUpperCase(),
        lat: bus.position.lat,
        lng: bus.position.lng,
        kmFromStart: 0,
        isMajorHub: bus.nextStopName === destinationName,
      },
      status: 'upcoming',
      distanceDeltaKm: 0,
      etaMinutes: 0,
      etaLabel: 'Next stop',
    });
    return points;
  }

  return [];
}

export function getNextStop(bus: BusState): TimelineStopStatus | null {
  if (bus.nextStopName) {
    return {
      stop: {
        id: `${bus.id}-next`,
        name: bus.nextStopName,
        shortCode: bus.nextStopName.slice(0, 3).toUpperCase(),
        lat: bus.position.lat,
        lng: bus.position.lng,
        kmFromStart: 0,
      },
      status: 'upcoming',
      distanceDeltaKm: 0,
      etaMinutes: 0,
      etaLabel: 'Next stop',
    };
  }
  const timeline = buildStopTimeline(bus);
  return (
    timeline.find((t) => t.status === 'current') ??
    timeline.find((t) => t.status === 'upcoming') ??
    timeline[timeline.length - 1] ??
    null
  );
}

const PLACE_ALIASES: Record<string, string> = {
  vja: 'vijayawada',
  bza: 'vijayawada',
  vizag: 'visakhapatnam',
  vskp: 'visakhapatnam',
  hyd: 'hyderabad',
  blr: 'bengaluru',
  bangalore: 'bengaluru',
  bom: 'mumbai',
  bombay: 'mumbai',
  del: 'delhi',
  maa: 'chennai',
  madras: 'chennai',
  pnq: 'pune',
  cok: 'kochi',
  cochin: 'kochi',
  ccu: 'kolkata',
  calcutta: 'kolkata',
  jai: 'jaipur',
  amd: 'ahmedabad',
  lko: 'lucknow',
  bbi: 'bhubaneswar',
  gau: 'guwahati',
  elr: 'eluru',
  gnt: 'guntur',
  rjy: 'rajahmundry',
  nlr: 'nellore',
  mys: 'mysuru',
  mysore: 'mysuru',
  stv: 'surat',
  bdq: 'vadodara',
  baroda: 'vadodara',
};

function normalizePlaceName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  return PLACE_ALIASES[cleaned] ?? cleaned;
}

export interface OriginDestQuery {
  origin: string;
  destination: string;
}

/**
 * Parses directional searches such as "vijayawada to eluru", "hyd -> blr",
 * "Bengaluru–Mysuru", or "from ahmedabad towards surat".
 */
export function parseOriginDestQuery(query: string): OriginDestQuery | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/^(?:from|buses?\s+from)\s+/i, '').trim();
  const hasExplicitConnector =
    /\s+(?:to|towards|toward)\s+/i.test(cleaned) ||
    /(?:->|→|–|—|>)/.test(cleaned) ||
    /\s+-\s+/.test(cleaned);
  if (!hasExplicitConnector) return null;

  const parts = cleaned
    .split(/\s+(?:to|towards|toward)\s+|\s*(?:->|→|–|—|>)\s*|\s+-\s+/i)
    .map((p) => normalizePlaceName(p))
    .filter((p) => p.length >= 2);

  if (parts.length !== 2) return null;
  if (parts[0] === parts[1]) return null;
  return { origin: parts[0], destination: parts[1] };
}

export interface OnWayMatchResult {
  matches: boolean;
  originStopName?: string;
  destinationStopName?: string;
  etaToDestinationMin?: number;
}

/**
 * Checks whether a real live/scheduled bus travels from origin toward destination
 * using its real GTFS origin/destination, prev/next stop, and corridor label.
 */
export function checkBusOnWay(bus: BusState, origin: string, destination: string): OnWayMatchResult {
  const combined = [
    bus.originName && bus.destinationName ? `${bus.originName} -> ${bus.destinationName}` : '',
    bus.prevStopName && bus.nextStopName ? `${bus.prevStopName} -> ${bus.nextStopName}` : '',
    bus.corridorLabel,
  ]
    .join(' ')
    .toLowerCase()
    .replace(/[–—]/g, '-');
  const oIdx = combined.indexOf(origin);
  const dIdx = combined.indexOf(destination);
  if (oIdx !== -1 && dIdx !== -1 && oIdx < dIdx) {
    return {
      matches: true,
      originStopName: bus.originName ?? bus.prevStopName,
      destinationStopName: bus.destinationName ?? bus.nextStopName,
    };
  }
  return { matches: false };
}

/**
 * Returns a clean short city route number badge (e.g. "222", "5G", "500D", "20A", "170CE")
 * without exposing opaque hashes or vehicle registration plates as the headline number.
 */
export function getCityRouteBadge(bus: BusState): string | null {
  if (bus.routeNumber && bus.routeNumber.length <= 7) {
    return bus.routeNumber;
  }
  if (bus.serviceKind === 'city') {
    const parts = bus.serviceNumber.trim().split(/\s+/);
    const tail = parts[parts.length - 1];
    if (tail && tail.length <= 6 && /\d/.test(tail) && !/^[A-Z]{2}\d{2}[A-Z]/i.test(tail)) {
      return tail;
    }
  }
  return null;
}

export function matchesBusSearch(bus: BusState, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const od = parseOriginDestQuery(query);
  if (od) {
    return checkBusOnWay(bus, od.origin, od.destination).matches;
  }

  const normalizedQuery = q.replace(/[–—]/g, '-');
  const normalizedCorridor = bus.corridorLabel.toLowerCase().replace(/[–—]/g, '-');

  if (
    bus.serviceNumber.toLowerCase().includes(normalizedQuery) ||
    (bus.routeNumber?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.vehicleLabel?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.originName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.destinationName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.prevStopName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.nextStopName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.depot?.toLowerCase().includes(normalizedQuery) ?? false) ||
    bus.operatorCode.toLowerCase().includes(normalizedQuery) ||
    bus.operatorName.toLowerCase().includes(normalizedQuery) ||
    bus.busClass.toLowerCase().includes(normalizedQuery) ||
    bus.highway.toLowerCase().includes(normalizedQuery) ||
    (bus.cityName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    normalizedCorridor.includes(normalizedQuery) ||
    (bus.sponsor?.brandName.toLowerCase().includes(normalizedQuery) ?? false)
  ) {
    return true;
  }

  const stopWords = new Set(['to', 'from', 'towards', 'toward', 'via', 'bus', 'buses']);
  const tokens = normalizedQuery
    .split(/[\s,-]+/)
    .map((t) => normalizePlaceName(t))
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length > 1) {
    const searchable = [
      normalizedCorridor,
      bus.highway.toLowerCase(),
      bus.serviceNumber.toLowerCase(),
      bus.operatorCode.toLowerCase(),
      bus.operatorName.toLowerCase(),
      bus.originName?.toLowerCase() ?? '',
      bus.destinationName?.toLowerCase() ?? '',
      bus.prevStopName?.toLowerCase() ?? '',
      bus.nextStopName?.toLowerCase() ?? '',
      bus.cityName?.toLowerCase() ?? '',
    ].join(' ');
    return tokens.every((tok) => searchable.includes(tok));
  }

  return false;
}

export function filterBuses(
  buses: BusState[],
  sourceFilter: FilterSource,
  query: string,
  modeFilter: ModeFilter = 'all'
): BusState[] {
  return buses.filter((bus) => {
    const passesMode = modeFilter === 'all' ? true : bus.serviceKind === modeFilter;
    const passesSource =
      sourceFilter === 'all'
        ? true
        : sourceFilter === 'sponsored'
          ? bus.sponsor !== null
          : bus.dataSource === sourceFilter;
    return passesMode && passesSource && matchesBusSearch(bus, query);
  });
}

export function findNearbyBuses(
  buses: BusState[],
  userLocation: LatLng,
  maxRadiusKm = 180,
  limit = 10
): NearbyBusMatch[] {
  const matches: NearbyBusMatch[] = [];

  for (const bus of buses) {
    const distanceKm = haversineKm(userLocation, bus.position);
    if (distanceKm > maxRadiusKm) continue;

    const bearingFromUserDeg = bearingDeg(userLocation, bus.position);
    const { originName, destinationName } = getBusEndpoints(bus);
    const nextStop = getNextStop(bus);
    const etaMinutes = (distanceKm / Math.max(25, bus.speedKmh)) * 60;

    matches.push({
      bus,
      distanceKm,
      bearingFromUserDeg,
      cardinalDirection: degToCardinal(bearingFromUserDeg),
      busHeadingCardinal: degToCardinal(bus.headingDeg),
      etaMinutes,
      originName,
      destinationName,
      nextStopName: nextStop?.stop.name ?? destinationName,
    });
  }

  return matches.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, limit);
}

/**
 * Crowdsourced rider check-in upgrades a bus to Rider-Confirmed in real time
 * and boosts its reliability verification percentage.
 */
export function applyRiderCheckIn(bus: BusState): BusState {
  if (bus.userCheckedIn) return bus;
  const nextCheckIns = bus.checkInCount + 1;
  const nextVerification = Math.min(99, Math.max(bus.reliability.verificationPct, 74) + 12);
  const nextScore = Math.min(
    99,
    bus.reliability.score + (bus.dataSource === 'schedule_estimated' ? 9 : 3)
  );
  const nextConfidence: ReliabilityMetrics['etaConfidence'] =
    nextScore >= 82 ? 'High' : nextScore >= 66 ? 'Medium' : 'Low';

  return {
    ...bus,
    dataSource: 'rider_confirmed',
    checkInCount: nextCheckIns,
    userCheckedIn: true,
    reliability: {
      ...bus.reliability,
      score: nextScore,
      verificationPct: nextVerification,
      etaConfidence: nextConfidence,
    },
  };
}

export function applySponsorLivery(
  bus: BusState,
  livery: Omit<SponsorLivery, 'appliedAt'> | null
): BusState {
  const now = Date.now();
  return {
    ...bus,
    sponsor: livery ? { ...livery, appliedAt: now } : null,
    liveryUpdatedAt: now,
  };
}

export function liveVehicleToBusState(
  lv: LiveFeedsResponse['liveVehicles'][number],
  checkInCount = 0,
  sponsor: SponsorLivery | null = null,
  hasRiderCheckIn = false
): BusState {
  const isScheduleEstimated = lv.tier === 'schedule_estimated';
  const dataSource = hasRiderCheckIn
    ? 'rider_confirmed'
    : isScheduleEstimated
      ? 'schedule_estimated'
      : 'operator_gps';

  const reliability: ReliabilityMetrics = isScheduleEstimated
    ? {
        score: hasRiderCheckIn ? 84 : 74,
        avgDelayMin: 3,
        etaConfidence: hasRiderCheckIn ? 'High' : 'Medium',
        verificationPct: hasRiderCheckIn ? Math.min(98, 76 + checkInCount * 4) : 64,
      }
    : {
        score: 94,
        avgDelayMin: 2,
        etaConfidence: 'High',
        verificationPct: 98,
      };

  return {
    id: lv.id,
    serviceKind: lv.serviceKind,
    serviceNumber: lv.serviceNumber,
    routeNumber: lv.routeNumber,
    rawRouteId: lv.rawRouteId,
    tripId: lv.tripId,
    shapeId: lv.shapeId,
    vehicleLabel: lv.vehicleLabel,
    originName: lv.originName,
    destinationName: lv.destinationName,
    prevStopName: lv.prevStopName,
    nextStopName: lv.nextStopName,
    scheduleStatus: lv.scheduleStatus,
    tier: lv.tier ?? (isScheduleEstimated ? 'schedule_estimated' : 'live_gps'),
    stopsCount: lv.stopsCount,
    depot: lv.depot,
    operatorCode: lv.operatorCode,
    operatorName: lv.operatorName,
    busClass: lv.busClass,
    corridorId: lv.corridorId,
    corridorLabel: lv.corridorLabel,
    highway: lv.highway,
    region: lv.region,
    cityId: lv.cityId,
    cityName: lv.cityName,
    direction: 1,
    distanceKm: 0,
    speedKmh: lv.speedKmh,
    headingDeg: lv.headingDeg,
    position: { lat: lv.lat, lng: lv.lng },
    dataSource,
    checkInCount,
    userCheckedIn: false,
    reliability,
    crew: null,
    sponsor,
    delayMin: 0,
    lastUpdatedAt: lv.timestamp,
    sourceFeed: lv.sourceFeed,
  };
}

/**
 * Purely server-driven fleet sync: replaces the active viewport bus list with real
 * Tier 1 Live GPS and Tier 2 GTFS Schedule-Estimated buses from server.ts, while
 * preserving local user check-ins and server-verified sponsorships.
 */
export function mergeLiveFeedData(current: BusState[], payload: LiveFeedsResponse): BusState[] {
  const prevById = new Map<string, BusState>();
  for (const bus of current) {
    prevById.set(bus.id, bus);
  }

  const nextList: BusState[] = [];
  const seen = new Set<string>();

  for (const lv of payload.liveVehicles) {
    if (seen.has(lv.id)) continue;
    seen.add(lv.id);

    const prev = prevById.get(lv.id);
    const ci = payload.checkIns[lv.id];
    const checkInCount = Math.max(prev?.checkInCount ?? 0, ci?.count ?? 0);
    const hasRiderCheckIn = Boolean(prev?.userCheckedIn || (ci && ci.count > 0));
    const sponsor = payload.sponsorships[lv.id] ?? null;

    const busState = liveVehicleToBusState(lv, checkInCount, sponsor, hasRiderCheckIn);
    if (prev?.userCheckedIn) {
      busState.userCheckedIn = true;
    }
    if (sponsor) {
      busState.liveryUpdatedAt = sponsor.appliedAt;
    }
    if (ci && typeof ci.lat === 'number' && typeof ci.lng === 'number' && lv.tier === 'schedule_estimated') {
      busState.position = { lat: ci.lat, lng: ci.lng };
      if (typeof ci.speedKmh === 'number' && ci.speedKmh > 0) {
        busState.speedKmh = Math.round(ci.speedKmh);
      }
      if (typeof ci.headingDeg === 'number') {
        busState.headingDeg = ci.headingDeg;
      }
    }

    nextList.push(busState);
  }

  return nextList;
}
