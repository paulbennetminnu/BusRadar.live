import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSatelliteGridSpec,
  latLngToTile,
  metersPerTileAtLat,
  rotateNorthUpPixelToBusFrame,
} from './satelliteGround';

test('latLngToTile computes valid Indian Mercator tile coordinates', () => {
  const t = latLngToTile(16.5062, 80.648, 17);
  assert.equal(t.z, 17);
  assert.ok(t.x > 90000 && t.x < 100000);
  assert.ok(t.y > 55000 && t.y < 65000);
  assert.ok(t.fracX >= 0 && t.fracX < 1);
  assert.ok(t.fracY >= 0 && t.fracY < 1);
});

test('metersPerTileAtLat returns realistic ~290m span per tile at zoom 17 in South India', () => {
  const m = metersPerTileAtLat(16.5062, 17);
  assert.ok(m > 260 && m < 320, `expected ~293m, got ${m}`);
});

test('computeSatelliteGridSpec returns 3x3 mosaic of 9 tiles with positive span', () => {
  const spec = computeSatelliteGridSpec(16.5062, 80.648, 17, 1);
  assert.equal(spec.tiles.length, 9);
  assert.ok(spec.groundSpanM > 500 && spec.groundSpanM < 700);
  assert.ok(spec.originPxX >= 256 && spec.originPxX < 512);
  assert.ok(spec.originPxY >= 256 && spec.originPxY < 512);
});

test('rotateNorthUpPixelToBusFrame aligns Eastward bus heading (+90) to forward (-Y)', () => {
  const pt = rotateNorthUpPixelToBusFrame(10, 0, 90);
  assert.ok(Math.abs(pt.xRight) < 1e-6);
  assert.ok(Math.abs(pt.yDown - -10) < 1e-6);
});

test('rotateNorthUpPixelToBusFrame preserves North when heading is 0', () => {
  const pt = rotateNorthUpPixelToBusFrame(5, -12, 0);
  assert.ok(Math.abs(pt.xRight - 5) < 1e-6);
  assert.ok(Math.abs(pt.yDown - -12) < 1e-6);
});
