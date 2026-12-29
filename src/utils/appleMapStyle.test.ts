import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppleStyleMapSpec,
  computeBusArrowRotation,
  getCameraTargetForMode,
  getCompassCardinal,
  getPoiBadgeVisual,
} from './appleMapStyle';

test('buildAppleStyleMapSpec includes satellite imagery, OpenFreeMap vector tiles, 3D buildings, and terrain by default', () => {
  const spec = buildAppleStyleMapSpec();
  assert.equal(spec.version, 8);
  assert.ok(spec.sources.esri_satellite);
  assert.ok(spec.sources.openmaptiles);
  assert.ok(spec.sources.aws_terrain);
  assert.ok(spec.terrain);

  const buildingLayer = spec.layers.find((l) => l.id === 'building-3d-extrusion');
  assert.ok(buildingLayer);
  assert.equal(buildingLayer.type, 'fill-extrusion');
  assert.equal(buildingLayer.layout?.visibility, 'visible');

  const shields = spec.layers.find((l) => l.id === 'highway-shield-india');
  assert.ok(shields);
  const oneWay = spec.layers.find((l) => l.id === 'road-one-way-arrows');
  assert.ok(oneWay);
});

test('buildAppleStyleMapSpec allows toggling off 3D buildings and terrain cleanly', () => {
  const spec = buildAppleStyleMapSpec({ show3DBuildings: false, enableTerrain: false });
  assert.equal(spec.sources.aws_terrain, undefined);
  assert.equal(spec.terrain, undefined);
  const buildingLayer = spec.layers.find((l) => l.id === 'building-3d-extrusion');
  assert.equal(buildingLayer?.layout?.visibility, 'none');
});

test('getCameraTargetForMode maps follow, overview, and flat 2D correctly', () => {
  const follow = getCameraTargetForMode('follow', 450, false);
  assert.equal(follow.pitch, 62);
  assert.equal(follow.bearing, 90);
  assert.equal(follow.zoom, 17.4);

  const overview = getCameraTargetForMode('overview', 180, true);
  assert.equal(overview.pitch, 52);
  assert.equal(overview.bearing, 180);
  assert.equal(overview.zoom, 15.2);

  const flat = getCameraTargetForMode('flat', 135, false);
  assert.equal(flat.pitch, 0);
  assert.equal(flat.bearing, 0);
});

test('getPoiBadgeVisual gives distinct Apple-style badge colors by category', () => {
  assert.equal(getPoiBadgeVisual('bus_stop').bg, '#2563eb');
  assert.equal(getPoiBadgeVisual('food').bg, '#ea580c');
  assert.equal(getPoiBadgeVisual('hospital').bg, '#dc2626');
  assert.equal(getPoiBadgeVisual('park').bg, '#16a34a');
  assert.equal(getPoiBadgeVisual(undefined).symbol, 'pin');
});

test('compass cardinal and bus arrow relative rotation math', () => {
  assert.equal(getCompassCardinal(0), 'N');
  assert.equal(getCompassCardinal(90), 'E');
  assert.equal(getCompassCardinal(270), 'W');
  assert.equal(getCompassCardinal(-90), 'W');
  assert.equal(computeBusArrowRotation(120, 90), 30);
});
