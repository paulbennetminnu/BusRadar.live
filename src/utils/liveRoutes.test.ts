import test from 'node:test';
import assert from 'node:assert/strict';
import type { BusState, LiveRouteStop } from '../types/bus';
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
