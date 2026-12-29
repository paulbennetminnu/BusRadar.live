import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeWmoWeatherCode,
  eastNorthToBusFrame,
  estimateRoadWidthM,
  resolveLightingAtmosphere,
} from './geo3d';

test('eastNorthToBusFrame aligns true heading with -Z forward axis', () => {
  const n = eastNorthToBusFrame(5, 10, 0);
  assert.ok(Math.abs(n.x - 5) < 1e-6);
  assert.ok(Math.abs(n.z + 10) < 1e-6);

  const e = eastNorthToBusFrame(10, 5, 90);
  assert.ok(Math.abs(e.x + 5) < 1e-6);
  assert.ok(Math.abs(e.z + 10) < 1e-6);
});

test('estimateRoadWidthM returns realistic Indian carriageway widths', () => {
  assert.ok(estimateRoadWidthM('motorway') > estimateRoadWidthM('primary'));
  assert.ok(estimateRoadWidthM('primary') > estimateRoadWidthM('residential'));
  assert.ok(estimateRoadWidthM('residential') > estimateRoadWidthM('service'));
});

test('resolveLightingAtmosphere resolves clean dry day/dusk/night lighting moods', () => {
  assert.equal(describeWmoWeatherCode(53), 'Drizzle');
  assert.equal(describeWmoWeatherCode(0), 'Clear');

  const liveEvening = {
    lat: 12.97,
    lng: 77.59,
    tempC: 24.5,
    precipitationMm: 0.2,
    rainMm: 0.2,
    weatherCode: 53,
    conditionLabel: 'Drizzle',
    cloudCoverPct: 75,
    windSpeedKmh: 12,
    windDirDeg: 90,
    isDay: false,
    localTime: '2026-12-29T18:15',
    fetchedAt: Date.now(),
  };

  assert.equal(resolveLightingAtmosphere(liveEvening, 'live').mood, 'dusk');
  assert.equal(resolveLightingAtmosphere(null, 'day').mood, 'day');
  assert.equal(resolveLightingAtmosphere(null, 'night').mood, 'night');
});

test('distToPolylineM measures exact perpendicular distance to road segments', async () => {
  const { distToPolylineM } = await import('./geo3d');
  const d = distToPolylineM(4, 10, [
    [0, -20],
    [0, 30],
  ]);
  assert.ok(Math.abs(d - 4) < 1e-6);
});

test('snapHeadingToNearestRoad aligns noisy GPS heading dead-straight onto real OSM road tangent', async () => {
  const { snapHeadingToNearestRoad } = await import('./geo3d');
  const roads = [
    {
      name: 'Tenali - Mangalagiri Road',
      ref: 'SH 316',
      highway: 'secondary',
      widthM: 10.2,
      // Pure North-South road running 3m east of bus origin
      points: [
        [3, -80],
        [3, 80],
      ] as Array<[number, number]>,
    },
    {
      name: 'Cross Lane',
      highway: 'service',
      widthM: 4.6,
      points: [
        [-40, 2],
        [40, 2],
      ] as Array<[number, number]>,
    },
  ];

  // Reported heading is noisy (+34° off North) — should snap cleanly to 0° on SH 316
  const match = snapHeadingToNearestRoad(roads, 34);
  assert.equal(match.snapped, true);
  assert.equal(match.roadName, 'Tenali - Mangalagiri Road');
  assert.equal(match.roadRef, 'SH 316');
  assert.ok(Math.abs(match.headingDeg - 0) < 1e-6 || Math.abs(match.headingDeg - 360) < 1e-6);
  assert.ok(Math.abs(match.offsetEastM - 3) < 1e-6);

  // Heading near South (165°) should snap to 180°
  const rev = snapHeadingToNearestRoad(roads, 165);
  assert.ok(Math.abs(rev.headingDeg - 180) < 1e-6);
});
