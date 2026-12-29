import * as THREE from 'three';

export interface TileCoord {
  z: number;
  x: number;
  y: number;
  /** Fractional offset within this tile [0..1) */
  fracX: number;
  fracY: number;
}

export interface SatelliteGridSpec {
  zoom: number;
  gridRadius: number;
  centerTileX: number;
  centerTileY: number;
  /** Offset in pixels of exact GPS point relative to top-left of the stitched grid */
  originPxX: number;
  originPxY: number;
  /** Exact real-world ground coverage in meters per 256px tile at bus latitude */
  metersPerTile: number;
  /** Full canvas side length in meters for the stitched ground square */
  groundSpanM: number;
  tiles: Array<{ z: number; x: number; y: number; gridCol: number; gridRow: number }>;
}

const TILE_PX = 256;
const EARTH_CIRCUMFERENCE_M = 40075016.686;

export function latLngToTile(lat: number, lng: number, zoom: number): TileCoord {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const fx = ((lng + 180) / 360) * n;
  const fy =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return {
    z: zoom,
    x,
    y,
    fracX: fx - x,
    fracY: fy - y,
  };
}

export function metersPerTileAtLat(lat: number, zoom: number): number {
  const latRad = (lat * Math.PI) / 180;
  return (EARTH_CIRCUMFERENCE_M * Math.cos(latRad)) / Math.pow(2, zoom);
}

/**
 * Pure helper mapping a North-up canvas point offset (dx = East px, dy = South px)
 * to bus-local canvas coordinates after rotating by -headingDeg so bus Forward (-Z / up)
 * aligns exactly with real compass bearing `headingDeg`.
 */
export function rotateNorthUpPixelToBusFrame(
  dxEast: number,
  dySouth: number,
  headingDeg: number
): { xRight: number; yDown: number } {
  const rad = (-headingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    xRight: dxEast * cos - dySouth * sin,
    yDown: dxEast * sin + dySouth * cos,
  };
}

export function computeSatelliteGridSpec(
  lat: number,
  lng: number,
  zoom = 16,
  gridRadius = 1
): SatelliteGridSpec {
  const center = latLngToTile(lat, lng, zoom);
  const sideTiles = gridRadius * 2 + 1;
  const maxCoord = Math.pow(2, zoom) - 1;
  const tiles: SatelliteGridSpec['tiles'] = [];

  for (let row = 0; row < sideTiles; row++) {
    for (let col = 0; col < sideTiles; col++) {
      const tx = center.x + (col - gridRadius);
      const ty = center.y + (row - gridRadius);
      if (tx < 0 || tx > maxCoord || ty < 0 || ty > maxCoord) continue;
      tiles.push({ z: zoom, x: tx, y: ty, gridCol: col, gridRow: row });
    }
  }

  const mPerTile = metersPerTileAtLat(lat, zoom);
  // Final square canvas covers a rotated sub-region guaranteed to stay inside the 3x3 mosaic
  // Inscribed circle diameter of 3x3 grid minus margin => ~2.0 tiles wide for crisp zoom & zero clipped corners
  const visibleTiles = sideTiles * 0.68;
  return {
    zoom,
    gridRadius,
    centerTileX: center.x,
    centerTileY: center.y,
    originPxX: (gridRadius + center.fracX) * TILE_PX,
    originPxY: (gridRadius + center.fracY) * TILE_PX,
    metersPerTile: mPerTile,
    groundSpanM: visibleTiles * mPerTile,
    tiles,
  };
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export interface LoadedSatelliteGround {
  texture: THREE.CanvasTexture;
  groundSpanM: number;
  loadedCount: number;
  dispose: () => void;
}

/**
 * Fetches real Esri World Imagery tiles via /api/3d/sat-tile, stitches them centered
 * on the exact GPS coordinate, rotates by -busHeadingDeg so the real road aligns under
 * the 3D bus tires along -Z, and applies a gentle edge fade into the horizon sky.
 */
export async function loadSatelliteGroundTexture(options: {
  lat: number;
  lng: number;
  headingDeg: number;
  zoom?: number;
  gridRadius?: number;
  isSoftwareGl?: boolean;
  maxAnisotropy: number;
  fogHex?: string;
}): Promise<LoadedSatelliteGround | null> {
  const zoom = options.zoom ?? 18;
  const gridRadius = options.gridRadius ?? 1;
  const spec = computeSatelliteGridSpec(options.lat, options.lng, zoom, gridRadius);

  const images = await Promise.all(
    spec.tiles.map(async (t) => ({
      tile: t,
      img: await loadImage(`/api/3d/sat-tile?z=${t.z}&x=${t.x}&y=${t.y}`),
    }))
  );

  const loaded = images.filter((x) => x.img !== null);
  if (loaded.length === 0) return null;

  // Step 1: stitch North-up mosaic
  const sideTiles = spec.gridRadius * 2 + 1;
  const stitchSize = sideTiles * TILE_PX;
  const stitch = document.createElement('canvas');
  stitch.width = stitchSize;
  stitch.height = stitchSize;
  const sCtx = stitch.getContext('2d');
  if (!sCtx) return null;

  sCtx.clearRect(0, 0, stitchSize, stitchSize);
  for (const item of loaded) {
    if (!item.img) continue;
    sCtx.drawImage(
      item.img,
      item.tile.gridCol * TILE_PX,
      item.tile.gridRow * TILE_PX,
      TILE_PX,
      TILE_PX
    );
  }

  // Step 2: output crisp square texture centered precisely on bus GPS & rotated to bus heading
  const outSize = 1024;
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const oCtx = out.getContext('2d');
  if (!oCtx) return null;

  const visiblePxInStitch = (spec.groundSpanM / spec.metersPerTile) * TILE_PX;
  const scale = outSize / visiblePxInStitch;

  oCtx.clearRect(0, 0, outSize, outSize);

  oCtx.save();
  oCtx.translate(outSize / 2, outSize / 2);
  oCtx.scale(scale, scale);
  oCtx.rotate((-options.headingDeg * Math.PI) / 180);
  // Subtle Apple Maps-style sunlit aerial balance
  if ('filter' in oCtx) {
    oCtx.filter = 'brightness(1.14) contrast(0.96) saturate(1.08)';
  }
  oCtx.drawImage(stitch, -spec.originPxX, -spec.originPxY);
  if ('filter' in oCtx) {
    oCtx.filter = 'none';
  }
  oCtx.restore();

  // Gentle circular vignette fade at outer rim so inner z18 blends seamlessly into outer z16 & sky
  const grad = oCtx.createRadialGradient(
    outSize / 2,
    outSize / 2,
    outSize * 0.34,
    outSize / 2,
    outSize / 2,
    outSize * 0.5
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,1)');

  oCtx.save();
  oCtx.globalCompositeOperation = 'destination-out';
  oCtx.fillStyle = grad;
  oCtx.fillRect(0, 0, outSize, outSize);
  oCtx.restore();

  const texture = new THREE.CanvasTexture(out);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(16, Math.max(1, options.maxAnisotropy));
  // On software WebGL (anisotropy=1), LinearFilter avoids extreme grazing-angle mipmap blur
  if (options.isSoftwareGl || options.maxAnisotropy <= 2) {
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
  } else {
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return {
    texture,
    groundSpanM: spec.groundSpanM,
    loadedCount: loaded.length,
    dispose: () => {
      texture.dispose();
    },
  };
}
