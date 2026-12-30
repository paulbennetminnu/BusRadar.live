import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import type { BusState, LiveRouteStop } from '../types/bus';
import {
  formatSecToClock,
  getIstNowParts,
  isAllowedGtfsUrl,
  parseCsvLine,
  parseGtfsTimeSec,
  type ScheduleFeedConfig,
} from './gtfsCatalog';
import {
  computeActiveGtfsVehicles,
  getGtfsNetworkTracks,
  getGtfsTripRouteInfo,
  loadGtfsFeedFromZipBytes,
} from './gtfsScheduleEngine';
import { buildLiveStopTimeline, getBusEndpoints } from './simulation';

function makeLiveBus(overrides: Partial<BusState> = {}): BusState {
  return {
    id: 'live-apsrtc-test-1',
    serviceKind: 'intercity',
    serviceNumber: 'AP40Z0834',
    rawRouteId: 'b001-autonagar-kempegowda',
    operatorCode: 'APSRTC',
    operatorName: 'APSRTC Live GPS',
    busClass: 'SUPER LUXURY',
    corridorId: 'apsrtc-live',
    corridorLabel: 'Andhra Pradesh Statewide Network',
    highway: 'AP Highways & City',
    region: 'South',
    direction: 1,
    distanceKm: 0,
    speedKmh: 60,
    headingDeg: 180,
    position: { lat: 16.50889, lng: 80.6166 },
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

const TEST_FEED_CONFIG: ScheduleFeedConfig = {
  id: 'ksrtc-test',
  operatorCode: 'KSRTC',
  operatorName: 'Karnataka KSRTC',
  serviceKind: 'intercity',
  region: 'South',
  highwayLabel: 'Karnataka Highways',
  maxZipBytes: 2 * 1024 * 1024,
  sampleLimit: 10,
};

function buildSyntheticGtfsZip(extraEntries: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    'stops.txt': strToU8(
      [
        'stop_id,stop_name,stop_lat,stop_lon',
        'S1,"Bengaluru, Kempegowda BS",12.9778,77.5713',
        'S2,Mandya BS,12.5218,76.8951',
        'S3,Mysuru Suburb BS,12.3133,76.6524',
      ].join('\n')
    ),
    'routes.txt': strToU8(
      [
        'route_id,route_short_name,route_long_name,route_desc',
        'R1,K401,Bengaluru - Mysuru,Class: Airavat Club Class',
      ].join('\n')
    ),
    'calendar.txt': strToU8(
      [
        'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
        'DAILY,1,1,1,1,1,1,1,20200101,20351231',
      ].join('\n')
    ),
    'shapes.txt': strToU8(
      [
        'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
        'SH1,12.9778,77.5713,1',
        'SH1,12.7100,77.2800,2',
        'SH1,12.5218,76.8951,3',
        'SH1,12.4200,76.7200,4',
        'SH1,12.3133,76.6524,5',
      ].join('\n')
    ),
    'trips.txt': strToU8(
      [
        'route_id,service_id,trip_id,trip_headsign,shape_id',
        'R1,DAILY,T_DAY,Mysuru,SH1',
        'R1,DAILY,T_NIGHT,Mysuru Overnight,SH1',
      ].join('\n')
    ),
    'stop_times.txt': strToU8(
      [
        'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
        'T_DAY,10:00:00,10:00:00,S1,1',
        'T_DAY,11:30:00,11:32:00,S2,2',
        'T_DAY,13:00:00,13:00:00,S3,3',
        'T_NIGHT,23:30:00,23:30:00,S1,1',
        'T_NIGHT,25:00:00,25:00:00,S2,2',
        'T_NIGHT,26:30:00,26:30:00,S3,3',
      ].join('\n')
    ),
    ...extraEntries,
  });
}

test('getBusEndpoints prefers explicit live originName and destinationName', () => {
  const bus = makeLiveBus({
    originName: 'AVANIGADDA',
    destinationName: 'BHADRACHALAM',
  });
  assert.deepEqual(getBusEndpoints(bus), {
    originName: 'AVANIGADDA',
    destinationName: 'BHADRACHALAM',
  });
});

test('buildLiveStopTimeline marks earlier stops passed, nearest stop current, and future stops with ETA', () => {
  const stops: LiveRouteStop[] = [
    { id: '1', name: 'AVANIGADDA', lat: 16.02549, lon: 80.91688, minFromStart: 0 },
    { id: '2', name: 'BENZ CIRCLE', lat: 16.4984, lon: 80.6527, minFromStart: 140 },
    { id: '3', name: 'VIJAYAWADA', lat: 16.50889, lon: 80.6166, minFromStart: 200 },
    { id: '4', name: 'IBRAHIMPATNAM', lat: 16.58913, lon: 80.5209, minFromStart: 220 },
  ];
  const bus = makeLiveBus({ position: { lat: 16.50889, lng: 80.6166 } });
  const tl = buildLiveStopTimeline(bus, stops);

  assert.equal(tl.length, 4);
  assert.equal(tl[0].status, 'completed');
  assert.equal(tl[1].status, 'completed');
  assert.equal(tl[2].status, 'current');
  assert.equal(tl[2].etaLabel, 'At stop');
  assert.equal(tl[3].status, 'upcoming');
  assert.equal(tl[3].etaMinutes, 20);
  assert.equal(tl[3].etaLabel, '20 min');
});

test('buildLiveStopTimeline returns empty array when no upstream stops exist', () => {
  const bus = makeLiveBus();
  assert.deepEqual(buildLiveStopTimeline(bus, []), []);
});

test('gtfsCatalog enforces HTTPS allowlist and parses CSV, times (>=24h), and IST wall clock', () => {
  assert.equal(isAllowedGtfsUrl('https://maps.reclaim.city/gtfs/ksrtc.zip'), true);
  assert.equal(isAllowedGtfsUrl('https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/feeds.json'), true);
  assert.equal(isAllowedGtfsUrl('http://maps.reclaim.city/gtfs/ksrtc.zip'), false);
  assert.equal(isAllowedGtfsUrl('https://localhost:3000/secret'), false);
  assert.equal(isAllowedGtfsUrl('https://evil.example.com/feed.zip'), false);

  assert.deepEqual(parseCsvLine('S1,"Bengaluru, BS",12.97,"Airavat ""Club"""'), [
    'S1',
    'Bengaluru, BS',
    '12.97',
    'Airavat "Club"',
  ]);

  assert.equal(parseGtfsTimeSec('10:30:00'), 10 * 3600 + 30 * 60);
  assert.equal(parseGtfsTimeSec('25:30:00'), 25 * 3600 + 30 * 60);
  assert.equal(parseGtfsTimeSec('bad'), null);
  assert.equal(formatSecToClock(25 * 3600 + 5 * 60), '01:05');

  // 2026-06-15 05:15:00 UTC === 2026-06-15 10:45:00 IST
  const ist = getIstNowParts(Date.UTC(2026, 5, 15, 5, 15, 0));
  assert.equal(ist.dateYmd, '20260615');
  assert.equal(ist.secondsSinceMidnight, 10 * 3600 + 45 * 60);
});

test('gtfsScheduleEngine interpolates IST road-shape position, overnight trips, bbox filtering, route info, and blocks zip-slip', () => {
  const zip = buildSyntheticGtfsZip({
    '../evil/stops.txt': strToU8('stop_id,stop_name,stop_lat,stop_lon\nEVIL,Evil,12.0,77.0'),
    'sub/deep/extra/routes.txt': strToU8('route_id,route_short_name\nEVIL,EVIL'),
  });
  const dataset = loadGtfsFeedFromZipBytes(TEST_FEED_CONFIG, zip);
  assert.equal(dataset.stops.has('EVIL'), false, 'Zip-slip path must be rejected');
  assert.equal(dataset.routes.has('EVIL'), false, 'Deeply nested zip entry must be rejected');
  assert.equal(dataset.trips.length, 2);

  // 2026-06-15 05:15:00 UTC === 10:45:00 IST (halfway between S1 10:00 and S2 11:30)
  const dayActive = computeActiveGtfsVehicles(dataset, Date.UTC(2026, 5, 15, 5, 15, 0));
  assert.equal(dayActive.length, 1);
  assert.equal(dayActive[0].tripId, 'T_DAY');
  assert.equal(dayActive[0].tier, 'schedule_estimated');
  assert.equal(dayActive[0].prevStopName, 'Bengaluru, Kempegowda BS');
  assert.equal(dayActive[0].nextStopName, 'Mandya BS');
  assert.equal(dayActive[0].scheduleStatus, 'en_route');
  assert.ok(dayActive[0].lat < 12.97 && dayActive[0].lat > 12.52);

  // Dwell window check: 11:31 IST === 06:01 UTC -> at Mandya BS
  const dwell = computeActiveGtfsVehicles(dataset, Date.UTC(2026, 5, 15, 6, 1, 0));
  assert.equal(dwell.length, 1);
  assert.equal(dwell[0].scheduleStatus, 'at_stop');
  assert.equal(dwell[0].speedKmh, 0);

  // Overnight trip check: 2026-06-15 19:30:00 UTC === 2026-06-16 01:00:00 IST (25:00:00 on previous day's schedule)
  const nightActive = computeActiveGtfsVehicles(dataset, Date.UTC(2026, 5, 15, 19, 30, 0));
  assert.equal(nightActive.length, 1);
  assert.equal(nightActive[0].tripId, 'T_NIGHT');

  // Viewport bbox filter outside Karnataka returns 0 vehicles
  const outside = computeActiveGtfsVehicles(dataset, Date.UTC(2026, 5, 15, 5, 15, 0), {
    minLat: 28.0,
    maxLat: 29.0,
    minLng: 76.5,
    maxLng: 77.5,
  });
  assert.equal(outside.length, 0);

  // Route info returns stops + real road shape points
  const info = getGtfsTripRouteInfo(dataset, dayActive[0].id);
  assert.ok(info);
  assert.equal(info.available, true);
  assert.equal(info.stops.length, 3);
  assert.equal(info.route, 'K401');
  assert.ok(info.shapePoints && info.shapePoints.length >= 3);

  // Network backbone tracks extract real major GTFS shapes (>25 km)
  const tracks = getGtfsNetworkTracks(dataset, 10, 20);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].feedId, 'ksrtc-test');
  assert.ok(tracks[0].points.length >= 3);
});
