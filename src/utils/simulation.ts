import { CITY_NETWORK_DEFINITIONS } from '../data/cityNetworks';
import { CORRIDOR_DEFINITIONS } from '../data/corridors';
import { ROAD_CITY_POLYLINES, ROAD_CORRIDOR_POLYLINES } from '../data/roadGeometries';
import type {
  BusState,
  CityClusterSummary,
  ComputedCityRoute,
  ComputedCorridor,
  CorridorStop,
  CrewProfile,
  DataSource,
  FilterSource,
  LatLng,
  LiveFeedsResponse,
  LiveRouteStop,
  ModeFilter,
  NearbyBusMatch,
  OperatorCode,
  ReliabilityMetrics,
  ServiceKind,
  SponsorLivery,
  TimelineStopStatus,
} from '../types/bus';
import {
  bearingDeg,
  computeCumulativeKm,
  degToCardinal,
  formatEtaMinutes,
  haversineKm,
  interpolateAlongPolyline,
  precomputeCorridors,
} from './geo';

export const COMPUTED_CORRIDORS: ComputedCorridor[] = precomputeCorridors(
  CORRIDOR_DEFINITIONS.map((c) => ({
    ...c,
    points: ROAD_CORRIDOR_POLYLINES[c.id] ?? c.points,
  }))
);

export const CORRIDOR_BY_ID: Record<string, ComputedCorridor> = Object.fromEntries(
  COMPUTED_CORRIDORS.map((c) => [c.id, c])
);

function projectStopDistanceKm(points: [number, number][], cumulativeKm: number[], stop: LatLng): number {
  let bestDist = Infinity;
  let bestKm = 0;
  for (let i = 0; i < points.length; i++) {
    const d = haversineKm(stop, { lat: points[i][0], lng: points[i][1] });
    if (d < bestDist) {
      bestDist = d;
      bestKm = cumulativeKm[i];
    }
  }
  return bestKm;
}

export const COMPUTED_CITY_ROUTES: ComputedCityRoute[] = CITY_NETWORK_DEFINITIONS.flatMap((city) =>
  city.routes.map((route) => {
    const roadPoints = ROAD_CITY_POLYLINES[route.id] ?? route.points;
    const cumulativeKm = computeCumulativeKm(roadPoints);
    const totalKm = cumulativeKm[cumulativeKm.length - 1] ?? 0;
    const stops: CorridorStop[] = route.stops
      .map((s) => ({
        ...s,
        kmFromStart: projectStopDistanceKm(roadPoints, cumulativeKm, { lat: s.lat, lng: s.lng }),
      }))
      .sort((a, b) => a.kmFromStart - b.kmFromStart);
    return {
      ...route,
      points: roadPoints,
      cityId: city.id,
      cityName: city.name,
      color: city.color,
      stops,
      cumulativeKm,
      totalKm,
    };
  })
);

export const CITY_ROUTE_BY_ID: Record<string, ComputedCityRoute> = Object.fromEntries(
  COMPUTED_CITY_ROUTES.map((r) => [r.id, r])
);

interface RouteGeometryLike {
  points: [number, number][];
  cumulativeKm: number[];
  totalKm: number;
  stops: CorridorStop[];
}

function getRouteGeometry(routeId: string): RouteGeometryLike | undefined {
  return CORRIDOR_BY_ID[routeId] ?? CITY_ROUTE_BY_ID[routeId];
}

export const INTERCITY_SPONSOR_BASE_BID = 500;
export const CITY_SPONSOR_BASE_BID = 100;
export const DEFAULT_SPONSOR_BASE_BID = INTERCITY_SPONSOR_BASE_BID;
export const SPONSOR_BID_INCREMENT = 500;

export function getSponsorBaseBid(busOrKind: Pick<BusState, 'serviceKind'> | ServiceKind): number {
  const kind = typeof busOrKind === 'string' ? busOrKind : busOrKind.serviceKind;
  return kind === 'city' ? CITY_SPONSOR_BASE_BID : INTERCITY_SPONSOR_BASE_BID;
}

export function getMinimumNextBid(bus: BusState): number {
  return bus.sponsor?.bidAmount
    ? bus.sponsor.bidAmount + SPONSOR_BID_INCREMENT
    : getSponsorBaseBid(bus);
}

/** Visual simulation multiplier so movement is clearly readable on a live radar map */
export const DEFAULT_SIM_TIME_SCALE = 14;

/** Deterministic PRNG (Mulberry32) so initial fleet layout is reproducible */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface FleetTemplate {
  operatorCode: OperatorCode;
  operatorName: string;
  classes: string[];
  prefix: string;
  speedRange: [number, number];
}

const CORRIDOR_FLEETS: Record<string, FleetTemplate[]> = {
  'nh16-east': [
    {
      operatorCode: 'APSRTC',
      operatorName: 'APSRTC',
      classes: ['Garuda Plus AC', 'Amaravati Multi-Axle', 'Super Luxury', 'Express', 'Pallevelugu'],
      prefix: 'AP16',
      speedRange: [56, 86],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Kaveri Travels',
      classes: ['Volvo 9600 AC Sleeper', 'BharatBenz AC Seater'],
      prefix: 'KV',
      speedRange: [74, 92],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Morning Star',
      classes: ['AC Sleeper 2+1', 'Scania Multi-Axle'],
      prefix: 'MS',
      speedRange: [76, 94],
    },
  ],
  'nh65-deccan': [
    {
      operatorCode: 'TSRTC',
      operatorName: 'TSRTC',
      classes: ['Garuda Plus', 'Rajdhani AC', 'Super Luxury', 'Express'],
      prefix: 'TS09',
      speedRange: [62, 88],
    },
    {
      operatorCode: 'APSRTC',
      operatorName: 'APSRTC',
      classes: ['Indra AC', 'Super Luxury', 'Night Rider'],
      prefix: 'AP39',
      speedRange: [66, 86],
    },
    {
      operatorCode: 'MSRTC',
      operatorName: 'MSRTC',
      classes: ['Shivneri AC', 'Shivshahi Semi-Sleeper'],
      prefix: 'MH12',
      speedRange: [64, 82],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Orange Tours',
      classes: ['Volvo AC Sleeper', 'Executive Sleeper'],
      prefix: 'OT',
      speedRange: [78, 95],
    },
  ],
  'nh48-mp': [
    {
      operatorCode: 'MSRTC',
      operatorName: 'MSRTC',
      classes: ['Shivneri Volvo', 'e-Shivneri AC', 'Shivshahi'],
      prefix: 'MH04',
      speedRange: [66, 86],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Neeta Express',
      classes: ['Mercedes AC Seater', 'AC Multi-Axle'],
      prefix: 'NT',
      speedRange: [74, 92],
    },
  ],
  'nh48-bc': [
    {
      operatorCode: 'KSRTC',
      operatorName: 'KSRTC',
      classes: ['Airavat Club Class', 'Ambari Dream Class', 'Rajahamsa'],
      prefix: 'KA01',
      speedRange: [68, 90],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'IntrCity SmartBus',
      classes: ['AC Sleeper Lounge', 'Volvo AC Seater'],
      prefix: 'IC',
      speedRange: [76, 94],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'VRL Logistics',
      classes: ['AC Sleeper', 'I-Shift Multi-Axle'],
      prefix: 'VRL',
      speedRange: [74, 92],
    },
  ],
  'nh48-dj': [
    {
      operatorCode: 'RSRTC',
      operatorName: 'RSRTC',
      classes: ['Volvo Gold Line', 'Scania AC', 'Express'],
      prefix: 'RJ14',
      speedRange: [64, 88],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Zingbus Maxx',
      classes: ['AC Sleeper 2+1', 'Volvo AC Seater'],
      prefix: 'ZB',
      speedRange: [74, 92],
    },
  ],
  'nh44-hb': [
    {
      operatorCode: 'TSRTC',
      operatorName: 'TSRTC',
      classes: ['Garuda Plus', 'Lahari AC Sleeper', 'Super Luxury'],
      prefix: 'TS07',
      speedRange: [68, 90],
    },
    {
      operatorCode: 'KSRTC',
      operatorName: 'KSRTC',
      classes: ['Airavat Bliss', 'Ambari Utsav', 'Rajahamsa'],
      prefix: 'KA57',
      speedRange: [70, 90],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'SRS Travels',
      classes: ['Volvo AC Sleeper', 'BharatBenz Sleeper'],
      prefix: 'SRS',
      speedRange: [76, 94],
    },
  ],
  'nh48-west': [
    {
      operatorCode: 'GSRTC',
      operatorName: 'GSRTC',
      classes: ['Volvo AC Sleeper', 'Gurjarnagri', 'Express'],
      prefix: 'GJ01',
      speedRange: [66, 88],
    },
    {
      operatorCode: 'RSRTC',
      operatorName: 'RSRTC',
      classes: ['Volvo Gold Line', 'Super Luxury AC'],
      prefix: 'RJ27',
      speedRange: [68, 88],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Patel Tours',
      classes: ['AC Sleeper 2+1', 'Multi-Axle Volvo'],
      prefix: 'PT',
      speedRange: [76, 94],
    },
  ],
  'nh44-north': [
    {
      operatorCode: 'JKSRTC',
      operatorName: 'JKSRTC',
      classes: ['Volvo AC', 'Super Deluxe'],
      prefix: 'JK02',
      speedRange: [62, 82],
    },
    {
      operatorCode: 'PRTC',
      operatorName: 'PRTC',
      classes: ['Pepsu Volvo AC', 'HVAC Express'],
      prefix: 'PB02',
      speedRange: [68, 88],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Indo Canadian',
      classes: ['Mercedes AC Coach', 'Volvo Sleeper'],
      prefix: 'ICN',
      speedRange: [74, 92],
    },
  ],
  'nh05-hills': [
    {
      operatorCode: 'HRTC',
      operatorName: 'HRTC',
      classes: ['Himsuta Volvo', 'Himdhara AC', 'Ordinary Hill'],
      prefix: 'HP01',
      speedRange: [44, 68],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Zingbus Himalayan',
      classes: ['Volvo Semi-Sleeper', 'AC Cruiser'],
      prefix: 'ZBH',
      speedRange: [50, 72],
    },
  ],
  'nh19-gangetic': [
    {
      operatorCode: 'UPSRTC',
      operatorName: 'UPSRTC',
      classes: ['Janrath AC', 'Shatabdi AC', 'Pink Express'],
      prefix: 'UP70',
      speedRange: [64, 86],
    },
    {
      operatorCode: 'BSRTC',
      operatorName: 'BSRTC',
      classes: ['Volvo AC', 'Deluxe Express'],
      prefix: 'BR01',
      speedRange: [62, 82],
    },
    {
      operatorCode: 'WBTC',
      operatorName: 'WBTC',
      classes: ['Volvo Multi-Axle', 'AC Rocket'],
      prefix: 'WB05',
      speedRange: [68, 86],
    },
  ],
  'nh16-east-north': [
    {
      operatorCode: 'OSRTC',
      operatorName: 'OSRTC',
      classes: ['Volvo AC', 'Hi-Tech AC', 'Express'],
      prefix: 'OD02',
      speedRange: [66, 86],
    },
    {
      operatorCode: 'WBTC',
      operatorName: 'WBTC',
      classes: ['Volvo 9600', 'AC Sleeper'],
      prefix: 'WB01',
      speedRange: [68, 88],
    },
    {
      operatorCode: 'APSRTC',
      operatorName: 'APSRTC',
      classes: ['Garuda Plus AC', 'Ultra Deluxe'],
      prefix: 'AP31',
      speedRange: [66, 86],
    },
  ],
  'nh44-central': [
    {
      operatorCode: 'UPSRTC',
      operatorName: 'UPSRTC',
      classes: ['Scania AC', 'Janrath 2+2'],
      prefix: 'UP80',
      speedRange: [66, 88],
    },
    {
      operatorCode: 'MSRTC',
      operatorName: 'MSRTC',
      classes: ['Shivshahi AC', 'Sleeper Coach'],
      prefix: 'MH31',
      speedRange: [66, 84],
    },
    {
      operatorCode: 'TSRTC',
      operatorName: 'TSRTC',
      classes: ['Garuda AC', 'Rajdhani'],
      prefix: 'TS01',
      speedRange: [70, 90],
    },
  ],
  'nh53-cross': [
    {
      operatorCode: 'MSRTC',
      operatorName: 'MSRTC',
      classes: ['Shivshahi', 'AC Sleeper'],
      prefix: 'MH15',
      speedRange: [64, 84],
    },
    {
      operatorCode: 'OSRTC',
      operatorName: 'OSRTC',
      classes: ['Volvo AC', 'Express'],
      prefix: 'OD15',
      speedRange: [66, 86],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Mahendra Travels',
      classes: ['AC Sleeper 2+1', 'BharatBenz AC'],
      prefix: 'CG04',
      speedRange: [74, 92],
    },
  ],
  'nh27-northeast': [
    {
      operatorCode: 'UPSRTC',
      operatorName: 'UPSRTC',
      classes: ['Janrath AC', 'Express'],
      prefix: 'UP32',
      speedRange: [62, 82],
    },
    {
      operatorCode: 'BSRTC',
      operatorName: 'BSRTC',
      classes: ['AC Sleeper', 'Super Deluxe'],
      prefix: 'BR02',
      speedRange: [60, 80],
    },
    {
      operatorCode: 'ASTC',
      operatorName: 'ASTC',
      classes: ['Volvo AC', 'Rhino Express'],
      prefix: 'AS01',
      speedRange: [58, 78],
    },
  ],
  'nh66-malabar': [
    {
      operatorCode: 'KER_RTC',
      operatorName: 'Kerala SRTC',
      classes: ['Swift Gajaraj AC', 'Super Fast', 'Minnal'],
      prefix: 'KL01',
      speedRange: [58, 78],
    },
    {
      operatorCode: 'KSRTC',
      operatorName: 'KSRTC',
      classes: ['Airavat Club Class', 'Ambari Sleeper'],
      prefix: 'KA19',
      speedRange: [62, 82],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Paulo Travels',
      classes: ['Volvo AC Sleeper', 'Mercedes Coach'],
      prefix: 'GA01',
      speedRange: [66, 86],
    },
  ],
  'nh44-south': [
    {
      operatorCode: 'TNSTC',
      operatorName: 'TNSTC / SETC',
      classes: ['Ultra Deluxe', 'AC Sleeper', 'Point-to-Point'],
      prefix: 'TN58',
      speedRange: [66, 86],
    },
    {
      operatorCode: 'KSRTC',
      operatorName: 'KSRTC',
      classes: ['Airavat AC', 'Rajahamsa'],
      prefix: 'KA05',
      speedRange: [68, 88],
    },
    {
      operatorCode: 'PRIVATE',
      operatorName: 'Parveen Travels',
      classes: ['Volvo Multi-Axle', 'AC Sleeper'],
      prefix: 'PTN',
      speedRange: [74, 92],
    },
  ],
};

const CORRIDOR_BUS_COUNTS: Record<string, number> = {
  'nh16-east': 10,
  'nh65-deccan': 9,
  'nh48-mp': 4,
  'nh48-bc': 6,
  'nh48-dj': 5,
  'nh44-hb': 7,
  'nh48-west': 10,
  'nh44-north': 8,
  'nh05-hills': 5,
  'nh19-gangetic': 10,
  'nh16-east-north': 7,
  'nh44-central': 9,
  'nh53-cross': 8,
  'nh27-northeast': 7,
  'nh66-malabar': 8,
  'nh44-south': 6,
};

const CREW_INITIALS = [
  'R.K.', 'S.V.', 'M.P.', 'A.N.', 'K.R.', 'V.S.', 'P.D.', 'N.B.',
  'G.T.', 'H.M.', 'D.C.', 'B.R.', 'L.S.', 'J.K.', 'T.S.', 'Y.K.',
];

const EXPERIENCE_BADGES = [
  'Highway Veteran · 10+ yrs',
  'Safe Miles Star',
  'Night Corridor Lead',
  'Verified Punctuality',
];

function computeReliability(
  dataSource: DataSource,
  delayMin: number,
  checkInCount: number,
  rng: () => number
): ReliabilityMetrics {
  const baseScore =
    dataSource === 'operator_gps'
      ? 86 + rng() * 11
      : dataSource === 'rider_confirmed'
        ? 78 + rng() * 14
        : 60 + rng() * 18;
  const delayPenalty = Math.max(0, Math.abs(delayMin) * 0.6);
  const score = Math.max(42, Math.min(99, Math.round(baseScore - delayPenalty)));
  const verificationPct =
    dataSource === 'operator_gps'
      ? Math.round(88 + rng() * 11)
      : dataSource === 'rider_confirmed'
        ? Math.min(98, Math.round(72 + checkInCount * 4 + rng() * 10))
        : Math.round(32 + rng() * 24);
  const etaConfidence: ReliabilityMetrics['etaConfidence'] =
    score >= 82 ? 'High' : score >= 66 ? 'Medium' : 'Low';
  const avgDelayMin = Math.max(1, Math.round(Math.abs(delayMin) + rng() * 6));
  return { score, avgDelayMin, etaConfidence, verificationPct };
}

export function createInitialFleet(seed = 20261228): BusState[] {
  const rng = createRng(seed);
  const buses: BusState[] = [];
  let seq = 1;

  for (const corridor of COMPUTED_CORRIDORS) {
    const count = CORRIDOR_BUS_COUNTS[corridor.id] ?? 6;
    const fleets = CORRIDOR_FLEETS[corridor.id];

    for (let i = 0; i < count; i++) {
      const fleet = fleets[i % fleets.length];
      const busClass = fleet.classes[Math.floor(rng() * fleet.classes.length)];
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;

      const frac = Math.min(0.96, Math.max(0.04, (i + 0.35 + rng() * 0.45) / count));
      const distanceKm = frac * corridor.totalKm;
      const speedKmh = Math.round(
        fleet.speedRange[0] + rng() * (fleet.speedRange[1] - fleet.speedRange[0])
      );

      // Honest baseline: unverified routes show Schedule-Estimated until a real operator GPS feed
      // or crowdsourced rider check-in upgrades them via /api/live/buses or /api/checkins.
      const dataSource: DataSource = 'schedule_estimated';
      const checkInCount = 0;

      const delayMin = Math.round((rng() - 0.35) * 14);
      const reliability = computeReliability(dataSource, delayMin, checkInCount, rng);

      const crew: CrewProfile | null = null;
      const sponsor: SponsorLivery | null = null;

      const serviceNum = `${fleet.prefix}-${1100 + seq * 13 + Math.floor(rng() * 7)}`;
      const { position, headingDeg } = interpolateAlongPolyline(
        corridor.points,
        corridor.cumulativeKm,
        distanceKm,
        direction
      );

      buses.push({
        id: `bus-${corridor.id}-${i + 1}`,
        serviceKind: 'intercity',
        serviceNumber: serviceNum,
        operatorCode: fleet.operatorCode,
        operatorName: fleet.operatorName,
        busClass,
        corridorId: corridor.id,
        corridorLabel: corridor.name,
        highway: corridor.highway,
        region: corridor.region,
        direction,
        distanceKm,
        speedKmh,
        headingDeg,
        position,
        dataSource,
        checkInCount,
        userCheckedIn: false,
        reliability,
        crew,
        sponsor,
        delayMin,
      });
      seq++;
    }
  }

  return buses;
}

/**
 * Generates baseline timetable-projected city buses across all 18 major Indian cities.
 * Live GTFS-RT feeds and crowdsourced rider check-ins upgrade individual vehicles in real time.
 */
export function createCityFleet(seed = 20261229): BusState[] {
  const rng = createRng(seed);
  const buses: BusState[] = [];
  let seq = 1;

  for (const city of CITY_NETWORK_DEFINITIONS) {
    for (let i = 0; i < city.busCount; i++) {
      const routeTemplate = city.routes[i % city.routes.length];
      const computed = CITY_ROUTE_BY_ID[routeTemplate.id];
      if (!computed) continue;

      const busClass = city.classes[i % city.classes.length];
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const frac = Math.min(0.95, Math.max(0.05, (i + 0.3 + rng() * 0.5) / city.busCount));
      const distanceKm = frac * computed.totalKm;
      const speedKmh = Math.round(
        city.speedRange[0] + rng() * (city.speedRange[1] - city.speedRange[0])
      );

      const dataSource: DataSource = 'schedule_estimated';
      const checkInCount = 0;
      const delayMin = Math.round((rng() - 0.35) * 8);
      const reliability = computeReliability(dataSource, delayMin, checkInCount, rng);

      const crew: CrewProfile | null = null;
      const sponsor: SponsorLivery | null = null;

      const { position, headingDeg } = interpolateAlongPolyline(
        computed.points,
        computed.cumulativeKm,
        distanceKm,
        direction
      );

      const regionMap = {
        vijayawada: 'South',
        hyderabad: 'South',
        bengaluru: 'South',
        chennai: 'South',
        kochi: 'South',
        pune: 'West',
        mumbai: 'West',
        ahmedabad: 'West',
        surat: 'West',
        delhi: 'North',
        jaipur: 'North',
        chandigarh: 'North',
        lucknow: 'North',
        indore: 'Central',
        nagpur: 'Central',
        kolkata: 'East',
        bhubaneswar: 'East',
        guwahati: 'Northeast',
      } as const;

      buses.push({
        id: `city-${city.id}-${i + 1}`,
        serviceKind: 'city',
        serviceNumber: `${city.operatorCode} ${computed.routeNumber}`,
        routeNumber: computed.routeNumber,
        operatorCode: city.operatorCode,
        operatorName: city.operatorName,
        busClass,
        corridorId: computed.id,
        corridorLabel: computed.name,
        highway: `${city.name} City`,
        region: regionMap[city.id],
        cityId: city.id,
        cityName: city.name,
        routeFrequencyMin: computed.frequencyMin,
        direction,
        distanceKm,
        speedKmh,
        headingDeg,
        position,
        dataSource,
        checkInCount,
        userCheckedIn: false,
        reliability,
        crew,
        sponsor,
        delayMin,
      });
      seq++;
    }
  }

  return buses;
}

export function createCombinedFleet(): BusState[] {
  return [...createInitialFleet(), ...createCityFleet()];
}

export function computeCityClusters(
  buses: BusState[],
  stableLiveCityCounts?: Record<string, number>
): CityClusterSummary[] {
  return CITY_NETWORK_DEFINITIONS.map((city) => {
    const cityBuses = buses.filter((b) => b.serviceKind === 'city' && b.cityId === city.id);
    const baselineCount = cityBuses.filter((b) => !b.id.startsWith('live-')).length;
    const liveCount = stableLiveCityCounts?.[city.id];
    // Use stable full server-indexed city count whenever available so cluster pills never jump on zoom
    const count =
      typeof liveCount === 'number' && liveCount > 0 ? baselineCount + liveCount : cityBuses.length;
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

/**
 * Advances a bus smoothly along its highway corridor or city route by elapsed real seconds.
 * City buses use a gentler scale factor so they glide realistically along short urban routes.
 */
export function advanceBusPosition(
  bus: BusState,
  deltaSeconds: number,
  timeScale = DEFAULT_SIM_TIME_SCALE
): BusState {
  const geom = getRouteGeometry(bus.corridorId);
  if (!geom || geom.totalKm <= 0 || deltaSeconds <= 0) return bus;

  const effectiveScale = bus.serviceKind === 'city' ? timeScale * 0.16 : timeScale;
  const deltaKm = (bus.speedKmh / 3600) * deltaSeconds * effectiveScale;
  let nextDistance = bus.distanceKm + bus.direction * deltaKm;
  let nextDirection = bus.direction;

  if (nextDistance >= geom.totalKm) {
    nextDistance = geom.totalKm - (nextDistance - geom.totalKm);
    nextDirection = -1;
  } else if (nextDistance <= 0) {
    nextDistance = -nextDistance;
    nextDirection = 1;
  }

  nextDistance = Math.max(0, Math.min(geom.totalKm, nextDistance));
  const { position, headingDeg } = interpolateAlongPolyline(
    geom.points,
    geom.cumulativeKm,
    nextDistance,
    nextDirection
  );

  return {
    ...bus,
    distanceKm: nextDistance,
    direction: nextDirection,
    position,
    headingDeg,
  };
}

export function getBusEndpoints(bus: BusState): { originName: string; destinationName: string } {
  if (bus.originName && bus.destinationName) {
    return { originName: bus.originName, destinationName: bus.destinationName };
  }
  const geom = getRouteGeometry(bus.corridorId);
  if (!geom || geom.stops.length === 0) {
    if (bus.corridorLabel.includes('→')) {
      const [o, d] = bus.corridorLabel.split('→').map((s) => s.trim());
      if (o && d) return { originName: o, destinationName: d };
    }
    return {
      originName: bus.cityName ?? bus.operatorName,
      destinationName: bus.corridorLabel,
    };
  }
  const first = geom.stops[0].name;
  const last = geom.stops[geom.stops.length - 1].name;
  return bus.direction === 1
    ? { originName: first, destinationName: last }
    : { originName: last, destinationName: first };
}

/**
 * Projects a real GTFS-RT live bus onto its real upstream stop sequence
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
    const etaMin =
      scheduleDeltaMin > 0 ? scheduleDeltaMin : (distDeltaKm / effectiveSpeed) * 60;
    return {
      stop: stopObj,
      status: 'upcoming',
      distanceDeltaKm: distDeltaKm,
      etaMinutes: etaMin,
      etaLabel: formatEtaMinutes(etaMin),
    };
  });
}

export function buildStopTimeline(bus: BusState): TimelineStopStatus[] {
  const geom = getRouteGeometry(bus.corridorId);
  if (!geom) return [];

  const orderedStops =
    bus.direction === 1 ? geom.stops : [...geom.stops].reverse();

  const isCity = bus.serviceKind === 'city';
  const atStopThresholdKm = isCity ? 0.45 : 4;
  const effectiveSpeed = Math.max(isCity ? 18 : 30, bus.speedKmh);
  let markedCurrent = false;

  return orderedStops.map((stop, idx) => {
    const signedRemainingKm =
      bus.direction === 1
        ? stop.kmFromStart - bus.distanceKm
        : bus.distanceKm - stop.kmFromStart;

    if (signedRemainingKm < -atStopThresholdKm) {
      return {
        stop,
        status: 'completed',
        distanceDeltaKm: signedRemainingKm,
        etaMinutes: 0,
        etaLabel: 'Passed',
      };
    }

    if (!markedCurrent && (Math.abs(signedRemainingKm) <= atStopThresholdKm || signedRemainingKm >= 0)) {
      markedCurrent = true;
      const isAtStop = Math.abs(signedRemainingKm) <= atStopThresholdKm;
      const etaMinutes = isAtStop ? 0 : (signedRemainingKm / effectiveSpeed) * 60;
      return {
        stop,
        status: isAtStop ? 'current' : 'upcoming',
        distanceDeltaKm: Math.max(0, signedRemainingKm),
        etaMinutes,
        etaLabel: isAtStop ? 'At stop' : formatEtaMinutes(etaMinutes),
      };
    }

    const remainingKm = Math.max(0, signedRemainingKm);
    const etaMinutes = (remainingKm / effectiveSpeed) * 60;
    return {
      stop,
      status: idx === 0 && remainingKm <= atStopThresholdKm ? 'current' : 'upcoming',
      distanceDeltaKm: remainingKm,
      etaMinutes,
      etaLabel: formatEtaMinutes(etaMinutes),
    };
  });
}

export function getNextStop(bus: BusState): TimelineStopStatus | null {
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
 * "Eluru–Vijayawada", or "from pune towards hyderabad".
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

function stopMatchesPlace(stop: CorridorStop, place: string): boolean {
  const name = stop.name.toLowerCase();
  const code = stop.shortCode.toLowerCase();
  return name.includes(place) || code === place;
}

export interface OnWayMatchResult {
  matches: boolean;
  originStopName?: string;
  destinationStopName?: string;
  etaToDestinationMin?: number;
}

/**
 * Checks whether a bus travels from origin toward destination and has NOT already passed
 * the destination stop. Supports both forward (direction = 1) and reverse (direction = -1) trips.
 */
export function checkBusOnWay(bus: BusState, origin: string, destination: string): OnWayMatchResult {
  const geom = getRouteGeometry(bus.corridorId);
  if (!geom || geom.stops.length === 0) {
    // Live GTFS-RT routes without local polyline stops: check directional endpoint/corridorLabel text
    const combined = [
      bus.originName && bus.destinationName ? `${bus.originName} -> ${bus.destinationName}` : '',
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
        originStopName: bus.originName,
        destinationStopName: bus.destinationName,
      };
    }
    return { matches: false };
  }

  const orderedStops = bus.direction === 1 ? geom.stops : [...geom.stops].reverse();
  const originIdx = orderedStops.findIndex((s) => stopMatchesPlace(s, origin));
  const destIdx = orderedStops.findIndex((s) => stopMatchesPlace(s, destination));

  if (originIdx === -1 || destIdx === -1 || originIdx >= destIdx) {
    return { matches: false };
  }

  const destStop = orderedStops[destIdx];
  const signedToDestKm =
    bus.direction === 1
      ? destStop.kmFromStart - bus.distanceKm
      : bus.distanceKm - destStop.kmFromStart;

  const thresholdKm = bus.serviceKind === 'city' ? 0.5 : 4;
  // Exclude buses that have already passed the destination stop
  if (signedToDestKm < -thresholdKm) {
    return { matches: false };
  }

  const effectiveSpeed = Math.max(bus.serviceKind === 'city' ? 18 : 30, bus.speedKmh);
  const etaMin = Math.max(0, Math.round((Math.max(0, signedToDestKm) / effectiveSpeed) * 60));

  return {
    matches: true,
    originStopName: orderedStops[originIdx].name,
    destinationStopName: destStop.name,
    etaToDestinationMin: etaMin,
  };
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

  // Directional origin-to-destination search (e.g. "vijayawada to eluru")
  const od = parseOriginDestQuery(query);
  if (od) {
    return checkBusOnWay(bus, od.origin, od.destination).matches;
  }

  const geom = getRouteGeometry(bus.corridorId);
  const normalizedQuery = q.replace(/[–—]/g, '-');
  const normalizedCorridor = bus.corridorLabel.toLowerCase().replace(/[–—]/g, '-');

  if (
    bus.serviceNumber.toLowerCase().includes(normalizedQuery) ||
    (bus.routeNumber?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.vehicleLabel?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.originName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.destinationName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    (bus.depot?.toLowerCase().includes(normalizedQuery) ?? false) ||
    bus.operatorName.toLowerCase().includes(normalizedQuery) ||
    bus.busClass.toLowerCase().includes(normalizedQuery) ||
    bus.highway.toLowerCase().includes(normalizedQuery) ||
    (bus.cityName?.toLowerCase().includes(normalizedQuery) ?? false) ||
    normalizedCorridor.includes(normalizedQuery) ||
    bus.sponsor?.brandName.toLowerCase().includes(normalizedQuery)
  ) {
    return true;
  }

  const stopWords = new Set(['to', 'from', 'towards', 'toward', 'via', 'bus', 'buses']);
  const tokens = normalizedQuery
    .split(/[\s,-]+/)
    .map((t) => normalizePlaceName(t))
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length > 1 && geom) {
    const searchable = [
      normalizedCorridor,
      bus.highway.toLowerCase(),
      bus.serviceNumber.toLowerCase(),
      bus.cityName?.toLowerCase() ?? '',
      ...geom.stops.map((s) => `${s.name.toLowerCase()} ${s.shortCode.toLowerCase()}`),
    ].join(' ');
    return tokens.every((tok) => searchable.includes(tok));
  }

  if (geom) {
    const normalizedSingle = normalizePlaceName(normalizedQuery);
    return geom.stops.some(
      (s) =>
        s.name.toLowerCase().includes(normalizedSingle) ||
        s.shortCode.toLowerCase() === normalizedSingle
    );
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
    const etaMinutes = (distanceKm / Math.max(30, bus.speedKmh)) * 60;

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
  const nextScore = Math.min(99, bus.reliability.score + (bus.dataSource === 'schedule_estimated' ? 9 : 3));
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
  sponsor: SponsorLivery | null = null
): BusState {
  return {
    id: lv.id,
    serviceKind: lv.serviceKind,
    serviceNumber: lv.serviceNumber,
    routeNumber: lv.routeNumber,
    rawRouteId: lv.rawRouteId,
    vehicleLabel: lv.vehicleLabel,
    originName: lv.originName,
    destinationName: lv.destinationName,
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
    dataSource: 'operator_gps',
    checkInCount,
    userCheckedIn: false,
    reliability: {
      score: 94,
      avgDelayMin: 2,
      etaConfidence: 'High',
      verificationPct: 98,
    },
    crew: null,
    sponsor,
    delayMin: 0,
    lastUpdatedAt: lv.timestamp,
    sourceFeed: lv.sourceFeed,
  };
}

/**
 * Merges real server-synced GTFS-RT live vehicles, crowdsourced rider GPS check-ins,
 * and persisted sponsorships onto the active fleet without resetting smooth interpolation.
 */
export function mergeLiveFeedData(current: BusState[], payload: LiveFeedsResponse): BusState[] {
  const byId = new Map<string, BusState>();
  for (const bus of current) {
    // Drop previously injected GTFS-RT vehicles whose live record expired
    if (bus.id.startsWith('live-')) continue;
    let next = bus;

    const ci = payload.checkIns[bus.id];
    if (ci && ci.count > 0) {
      const nextScore = Math.min(99, Math.max(bus.reliability.score, 84));
      next = {
        ...next,
        dataSource: 'rider_confirmed',
        checkInCount: Math.max(bus.checkInCount, ci.count),
        position:
          typeof ci.lat === 'number' && typeof ci.lng === 'number'
            ? { lat: ci.lat, lng: ci.lng }
            : next.position,
        speedKmh: typeof ci.speedKmh === 'number' && ci.speedKmh > 0 ? Math.round(ci.speedKmh) : next.speedKmh,
        headingDeg: typeof ci.headingDeg === 'number' ? ci.headingDeg : next.headingDeg,
        reliability: {
          ...next.reliability,
          score: nextScore,
          etaConfidence: nextScore >= 82 ? 'High' : 'Medium',
          verificationPct: Math.min(99, Math.max(next.reliability.verificationPct, 78 + ci.count * 3)),
        },
      };
    }

    const sponsor = payload.sponsorships[bus.id] ?? null;
    if (sponsor) {
      if (
        !next.sponsor ||
        next.sponsor.appliedAt !== sponsor.appliedAt ||
        next.sponsor.bidCount !== sponsor.bidCount
      ) {
        next = { ...next, sponsor, liveryUpdatedAt: sponsor.appliedAt };
      }
    }

    byId.set(next.id, next);
  }

  for (const lv of payload.liveVehicles) {
    const sponsor = payload.sponsorships[lv.id] ?? null;
    byId.set(lv.id, liveVehicleToBusState(lv, payload.checkIns[lv.id]?.count ?? 0, sponsor));
  }

  return Array.from(byId.values());
}
