import test from 'node:test';
import assert from 'node:assert/strict';
import type { BusState, LiveVehicleRecord } from '../types/bus';
import {
  bearingDeg,
  computeCumulativeKm,
  degToCardinal,
  formatEtaMinutes,
  haversineKm,
  interpolateAlongPolyline,
} from './geo';
import {
  CITY_SPONSOR_BASE_BID,
  COMPUTED_CITY_ROUTES,
  COMPUTED_CORRIDORS,
  DEFAULT_SPONSOR_BASE_BID,
  INTERCITY_SPONSOR_BASE_BID,
  advanceBusPosition,
  applyRiderCheckIn,
  applySponsorLivery,
  buildStopTimeline,
  checkBusOnWay,
  computeCityClusters,
  filterBuses,
  findNearbyBuses,
  getCityRouteBadge,
  getMinimumNextBid,
  getSponsorBaseBid,
  hashStableId,
  mergeLiveFeedData,
  parseOriginDestQuery,
  projectDeadReckoningPosition,
} from './simulation';

function makeBusFixture(overrides: Partial<BusState> = {}): BusState {
  return {
    id: 'live-apsrtc-AP40Z1001',
    serviceKind: 'intercity',
    serviceNumber: 'APSRTC 101',
    rawRouteId: 'vja-elr-101',
    operatorCode: 'APSRTC',
    operatorName: 'APSRTC Live GPS',
    busClass: 'SUPER LUXURY',
    corridorId: 'apsrtc-live',
    corridorLabel: 'Vijayawada → Eluru',
    highway: 'Andhra Pradesh',
    region: 'South',
    originName: 'Vijayawada',
    destinationName: 'Eluru',
    prevStopName: 'Vijayawada',
    nextStopName: 'Eluru',
    direction: 1,
    distanceKm: 0,
    speedKmh: 62,
    headingDeg: 68,
    position: { lat: 16.58, lng: 80.82 },
    dataSource: 'operator_gps',
    tier: 'live_gps',
    checkInCount: 0,
    userCheckedIn: false,
    reliability: { score: 94, avgDelayMin: 2, etaConfidence: 'High', verificationPct: 98 },
    crew: null,
    sponsor: null,
    delayMin: 0,
    sourceFeed: 'apsrtc',
    ...overrides,
  };
}

function makeLiveRecord(overrides: Partial<LiveVehicleRecord> = {}): LiveVehicleRecord {
  return {
    id: 'live-delhi-DL1PC9999',
    serviceKind: 'city',
    serviceNumber: 'DTC 534',
    routeNumber: '534',
    operatorCode: 'DTC',
    operatorName: 'Delhi DTC',
    busClass: 'Live GTFS-RT',
    cityId: 'delhi',
    cityName: 'Delhi',
    corridorId: 'delhi-live',
    corridorLabel: 'Anand Vihar → Mehrauli',
    highway: 'Delhi City',
    region: 'North',
    originName: 'Anand Vihar',
    destinationName: 'Mehrauli',
    lat: 28.6139,
    lng: 77.209,
    speedKmh: 34,
    headingDeg: 180,
    timestamp: Date.now(),
    sourceFeed: 'delhi',
    tier: 'live_gps',
    ...overrides,
  };
}

test('haversineKm matches known Eluru–Vijayawada distance (~52 km straight-line)', () => {
  const eluru = { lat: 16.7107, lng: 81.0952 };
  const vijayawada = { lat: 16.5062, lng: 80.648 };
  const d = haversineKm(eluru, vijayawada);
  assert.ok(d > 48 && d < 58, `Expected ~53 km, got ${d}`);
});

test('bearingDeg and degToCardinal report cardinal headings accurately', () => {
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 80.0 }, { lat: 17.0, lng: 80.0 })), 'N');
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 80.0 }, { lat: 16.0, lng: 81.0 })), 'E');
  assert.equal(degToCardinal(bearingDeg({ lat: 17.0, lng: 80.0 }, { lat: 16.0, lng: 80.0 })), 'S');
  assert.equal(degToCardinal(bearingDeg({ lat: 16.0, lng: 81.0 }, { lat: 16.0, lng: 80.0 })), 'W');
});

test('interpolateAlongPolyline reverses heading for reverse direction', () => {
  const pts: [number, number][] = [
    [16.5, 80.5],
    [16.5, 81.5],
  ];
  const cum = computeCumulativeKm(pts);
  const fwd = interpolateAlongPolyline(pts, cum, cum[1] / 2, 1);
  const rev = interpolateAlongPolyline(pts, cum, cum[1] / 2, -1);
  assert.equal(degToCardinal(fwd.headingDeg), 'E');
  assert.equal(degToCardinal(rev.headingDeg), 'W');
  assert.ok(Math.abs(fwd.position.lng - 81.0) < 0.01);
});

test('hardcoded dummy corridors and city routes are completely removed', () => {
  assert.equal(COMPUTED_CORRIDORS.length, 0);
  assert.equal(COMPUTED_CITY_ROUTES.length, 0);
});

test('advanceBusPosition is a safe no-op for server-driven live/schedule positions', () => {
  const bus = makeBusFixture({ position: { lat: 12.9716, lng: 77.5946 }, distanceKm: 4 });
  const result = advanceBusPosition(bus, 15, 1);
  assert.deepEqual(result.position, bus.position);
  assert.equal(result.distanceKm, bus.distanceKm);
});

test('mergeLiveFeedData maps Tier 1 Live GPS and Tier 2 Schedule-Estimated, drops expired buses, and preserves check-ins/sponsors', () => {
  const staleDummy = makeBusFixture({ id: 'bus-nh16-old-fake' });
  const now = Date.now();
  const merged = mergeLiveFeedData([staleDummy], {
    serverTime: now,
    feeds: [],
    liveVehicles: [
      makeLiveRecord({ id: 'live-delhi-DL1PC9999', tier: 'live_gps' }),
      makeLiveRecord({
        id: 'gtfs-ksrtc-trip-101',
        serviceKind: 'intercity',
        serviceNumber: 'KSRTC 45',
        operatorCode: 'KSRTC',
        operatorName: 'Karnataka KSRTC',
        busClass: 'Airavat',
        cityId: undefined,
        cityName: undefined,
        corridorId: 'gtfs-ksrtc-45',
        corridorLabel: 'Bengaluru → Mysuru',
        highway: 'Karnataka Highways',
        region: 'South',
        originName: 'Bengaluru',
        destinationName: 'Mysuru',
        prevStopName: 'Mandya',
        nextStopName: 'Srirangapatna',
        scheduleStatus: 'en_route',
        lat: 12.52,
        lng: 76.89,
        sourceFeed: 'ksrtc',
        tier: 'schedule_estimated',
      }),
    ],
    checkIns: {
      'gtfs-ksrtc-trip-101': {
        count: 2,
        lastReportedAt: now,
        lat: 12.53,
        lng: 76.88,
        speedKmh: 68,
      },
    },
    sponsorships: {
      'live-delhi-DL1PC9999': {
        brandName: 'Metro Chai',
        tagline: 'Hot masala chai',
        color: '#22d3ee',
        appliedAt: now,
        bidAmount: 600,
      },
    },
  });

  // Stale bus not in server response must be dropped
  assert.equal(merged.find((b) => b.id === 'bus-nh16-old-fake'), undefined);
  assert.equal(merged.length, 2);

  const liveBus = merged.find((b) => b.id === 'live-delhi-DL1PC9999');
  assert.ok(liveBus);
  assert.equal(liveBus.dataSource, 'operator_gps');
  assert.equal(liveBus.tier, 'live_gps');
  assert.equal(liveBus.sponsor?.brandName, 'Metro Chai');

  const gtfsBus = merged.find((b) => b.id === 'gtfs-ksrtc-trip-101');
  assert.ok(gtfsBus);
  assert.equal(gtfsBus.dataSource, 'rider_confirmed');
  assert.equal(gtfsBus.tier, 'schedule_estimated');
  assert.equal(gtfsBus.checkInCount, 2);
  assert.equal(gtfsBus.position.lat, 12.53);
  assert.equal(gtfsBus.speedKmh, 68);
});

test('filterBuses supports mode, source, operator, and origin->destination search on real GTFS data', () => {
  const buses: BusState[] = [
    makeBusFixture({
      id: 'gtfs-ksrtc-1',
      operatorCode: 'KSRTC',
      operatorName: 'Karnataka KSRTC',
      serviceNumber: 'KSRTC K401',
      corridorLabel: 'Bengaluru → Mysuru',
      originName: 'Bengaluru',
      destinationName: 'Mysuru',
      prevStopName: 'Mandya',
      nextStopName: 'Mysuru',
      dataSource: 'schedule_estimated',
      tier: 'schedule_estimated',
    }),
    makeBusFixture({
      id: 'live-bengaluru-KA01F1234',
      serviceKind: 'city',
      cityId: 'bengaluru',
      cityName: 'Bengaluru',
      operatorCode: 'BMTC',
      operatorName: 'Bengaluru BMTC',
      serviceNumber: 'BMTC 500D',
      routeNumber: '500D',
      corridorLabel: 'Hebbal → Silk Board',
      originName: 'Hebbal',
      destinationName: 'Silk Board',
      dataSource: 'operator_gps',
      tier: 'live_gps',
    }),
  ];

  assert.equal(filterBuses(buses, 'schedule_estimated', '', 'intercity').length, 1);
  assert.equal(filterBuses(buses, 'operator_gps', '', 'city').length, 1);
  assert.equal(filterBuses(buses, 'all', 'KSRTC', 'all').length, 1);
  assert.equal(filterBuses(buses, 'all', 'BMTC 500D', 'city').length, 1);
  assert.equal(filterBuses(buses, 'all', 'blr to mysore', 'intercity').length, 1);
  assert.equal(filterBuses(buses, 'all', 'mysore to blr', 'intercity').length, 0);
});

test('applyRiderCheckIn upgrades schedule_estimated bus to rider_confirmed', () => {
  const est = makeBusFixture({
    id: 'gtfs-gsrtc-1',
    dataSource: 'schedule_estimated',
    tier: 'schedule_estimated',
    reliability: { score: 74, avgDelayMin: 3, etaConfidence: 'Medium', verificationPct: 64 },
  });
  const checkedIn = applyRiderCheckIn(est);
  assert.equal(checkedIn.dataSource, 'rider_confirmed');
  assert.equal(checkedIn.userCheckedIn, true);
  assert.equal(checkedIn.checkInCount, 1);
  assert.ok(checkedIn.reliability.score >= est.reliability.score);
  assert.ok(checkedIn.reliability.verificationPct > est.reliability.verificationPct);

  const second = applyRiderCheckIn(checkedIn);
  assert.equal(second.checkInCount, checkedIn.checkInCount);
});

test('applySponsorLivery and Outbid bid math work cleanly for intercity (₹500) and city (₹100) buses', () => {
  const intercityBus = makeBusFixture({ serviceKind: 'intercity' });
  const cityBus = makeBusFixture({ id: 'live-delhi-1', serviceKind: 'city', cityId: 'delhi' });

  assert.equal(INTERCITY_SPONSOR_BASE_BID, 500);
  assert.equal(CITY_SPONSOR_BASE_BID, 100);
  assert.equal(DEFAULT_SPONSOR_BASE_BID, 500);
  assert.equal(getSponsorBaseBid(intercityBus), 500);
  assert.equal(getSponsorBaseBid(cityBus), 100);
  assert.equal(getMinimumNextBid(intercityBus), 500);
  assert.equal(getMinimumNextBid(cityBus), 100);

  const cityWrapped = applySponsorLivery(cityBus, {
    brandName: 'Metro Chai',
    tagline: 'Hot filter coffee at every stop',
    color: '#06b6d4',
    bidAmount: 100,
  });
  assert.equal(getMinimumNextBid(cityWrapped), 600);

  const wrapped = applySponsorLivery(intercityBus, {
    brandName: 'Coastal Chai',
    tagline: 'Hot masala chai along NH-16',
    color: '#22d3ee',
    bidAmount: 500,
  });
  assert.equal(wrapped.sponsor?.brandName, 'Coastal Chai');
  assert.equal(getMinimumNextBid(wrapped), 1000);
  assert.ok(wrapped.liveryUpdatedAt);

  const outbid = applySponsorLivery(wrapped, {
    brandName: 'Deccan Brew',
    tagline: 'Fresh brew',
    color: '#f59e0b',
    bidAmount: 3000,
  });
  assert.equal(getMinimumNextBid(outbid), 3500);

  const cleared = applySponsorLivery(wrapped, null);
  assert.equal(cleared.sponsor, null);
  assert.equal(getMinimumNextBid(cleared), 500);
});

test('findNearbyBuses and buildStopTimeline return sorted ETA results and minimal prev/next timeline', () => {
  const near = makeBusFixture({ id: 'a', position: { lat: 16.72, lng: 81.10 } });
  const far = makeBusFixture({ id: 'b', position: { lat: 16.51, lng: 80.65 } });
  const nearby = findNearbyBuses([far, near], { lat: 16.7107, lng: 81.0952 }, 250, 8);
  assert.equal(nearby.length, 2);
  assert.equal(nearby[0].bus.id, 'a');
  assert.equal(nearby[1].bus.id, 'b');

  const timeline = buildStopTimeline(
    makeBusFixture({
      prevStopName: 'Mandya',
      nextStopName: 'Mysuru',
      scheduleStatus: 'at_stop',
    })
  );
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].status, 'current');
  assert.equal(timeline[1].stop.name, 'Mysuru');

  assert.ok(formatEtaMinutes(12).includes('min'));
  assert.equal(formatEtaMinutes(0.5), 'Due now');
});

test('parseOriginDestQuery and checkBusOnWay use real GTFS endpoints and prev/next stops', () => {
  assert.deepEqual(parseOriginDestQuery('vijayawada to eluru'), {
    origin: 'vijayawada',
    destination: 'eluru',
  });
  assert.deepEqual(parseOriginDestQuery('vja -> vizag'), {
    origin: 'vijayawada',
    destination: 'visakhapatnam',
  });

  const bus = makeBusFixture({
    originName: 'Bengaluru',
    destinationName: 'Mysuru',
    prevStopName: 'Ramanagara',
    nextStopName: 'Mandya',
    corridorLabel: 'Bengaluru → Mysuru',
  });
  assert.equal(checkBusOnWay(bus, 'bengaluru', 'mysuru').matches, true);
  assert.equal(checkBusOnWay(bus, 'mysuru', 'bengaluru').matches, false);
  assert.equal(checkBusOnWay(bus, 'ramanagara', 'mandya').matches, true);
});

test('getCityRouteBadge extracts clean short city route numbers and hides registration plates', () => {
  assert.equal(
    getCityRouteBadge(makeBusFixture({ serviceKind: 'city', routeNumber: '500D', serviceNumber: 'BMTC 500D' })),
    '500D'
  );
  assert.equal(
    getCityRouteBadge(makeBusFixture({ serviceKind: 'city', routeNumber: undefined, serviceNumber: 'DTC 534' })),
    '534'
  );
  assert.equal(
    getCityRouteBadge(makeBusFixture({ serviceKind: 'city', routeNumber: undefined, serviceNumber: 'AP40Z0834' })),
    null
  );
});

test('computeCityClusters reports zero fake baseline counts and uses live server counts only', () => {
  const emptyClusters = computeCityClusters([]);
  assert.ok(emptyClusters.length > 0);
  assert.ok(emptyClusters.every((c) => c.count === 0));

  const clusters = computeCityClusters([], { delhi: 5431, bengaluru: 3200 });
  assert.equal(clusters.find((c) => c.id === 'delhi')?.count, 5431);
  assert.equal(clusters.find((c) => c.id === 'bengaluru')?.count, 3200);
  assert.equal(clusters.find((c) => c.id === 'mumbai')?.count, 0);
});

test('hashStableId is deterministic and projectDeadReckoningPosition advances gently within cap', () => {
  assert.equal(hashStableId('gtfs-ksrtc-trip-1'), hashStableId('gtfs-ksrtc-trip-1'));
  assert.notEqual(hashStableId('gtfs-ksrtc-trip-1'), hashStableId('gtfs-ksrtc-trip-2'));

  const start = { lat: 16.5, lng: 80.5 };
  // Stationary bus does not drift
  assert.deepEqual(projectDeadReckoningPosition(start, 90, 0, 30), start);

  // Moving East at 72 km/h for 60s -> ~1.2 km east
  const moved = projectDeadReckoningPosition(start, 90, 72, 60);
  assert.ok(moved.lng > start.lng + 0.008 && moved.lng < start.lng + 0.015);
  assert.ok(Math.abs(moved.lat - start.lat) < 0.002);

  // Capped at maxDriftSec (90s)
  const capped90 = projectDeadReckoningPosition(start, 0, 72, 90, 90);
  const capped600 = projectDeadReckoningPosition(start, 0, 72, 600, 90);
  assert.deepEqual(capped90, capped600);
});

