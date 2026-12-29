import * as THREE from 'three';

/**
 * Procedural CanvasTexture / PBR map generators for the 3D bus & live OSM surroundings.
 * Zero external image dependencies (guaranteed zero 404s).
 */

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface BuildingPBRSet extends PBRMapSet {
  emissiveMap: THREE.CanvasTexture;
}

export interface FoliageCardMaps {
  map: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Converts a grayscale heightfield Float32Array (0..1) into a tangent-space normal map CanvasTexture.
 */
function heightFieldToNormalTexture(
  heights: Float32Array,
  width: number,
  height: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    return heights[wy * width + wx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const u = sample(x, y - 1);
      const d = sample(x, y + 1);
      let nx = (l - r) * strength;
      let ny = (u - d) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * width + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createAsphaltPBRMaps(
  maxAnisotropy: number,
  withLaneMarkings: boolean
): PBRMapSet {
  const size = 256;
  const rand = seededRand(withLaneMarkings ? 104729 : 55103);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  cCtx.fillStyle = '#262a33';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(212,212,212)';
  rCtx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) {
    const n = rand();
    const coarse = rand() > 0.94 ? rand() * 0.45 : 0;
    heights[i] = n * 0.55 + coarse;
  }

  // Paint asphalt aggregate grain into albedo + roughness
  const cImg = cCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    const base = 30 + Math.round(h * 30);
    const p = i * 4;
    cImg.data[p] = base;
    cImg.data[p + 1] = base + 2;
    cImg.data[p + 2] = base + 6;
    cImg.data[p + 3] = 255;

    // Slight puddle-like smoothness variation across asphalt
    const y = Math.floor(i / size);
    const x = i % size;
    const wave =
      Math.sin(x * 0.045) * Math.cos(y * 0.055) +
      Math.sin((x + y) * 0.03) * 0.5;
    const rough = Math.max(92, Math.min(242, Math.round(205 - wave * 34 - h * 26)));
    rImg.data[p] = rough;
    rImg.data[p + 1] = rough;
    rImg.data[p + 2] = rough;
    rImg.data[p + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  if (withLaneMarkings) {
    // Tire wear polish tracks
    for (const tx of [size * 0.25, size * 0.75]) {
      const grad = cCtx.createLinearGradient(tx - 18, 0, tx + 18, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(8,10,15,0.28)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      cCtx.fillStyle = grad;
      cCtx.fillRect(tx - 18, 0, 36, size);

      const rGrad = rCtx.createLinearGradient(tx - 18, 0, tx + 18, 0);
      rGrad.addColorStop(0, 'rgba(130,130,130,0)');
      rGrad.addColorStop(0.5, 'rgba(120,120,120,0.45)');
      rGrad.addColorStop(1, 'rgba(130,130,130,0)');
      rCtx.fillStyle = rGrad;
      rCtx.fillRect(tx - 18, 0, 36, size);
    }

    // Center dashed white stripe
    cCtx.fillStyle = '#dce3ee';
    cCtx.fillRect(size * 0.5 - 3, 16, 6, 86);
    cCtx.fillRect(size * 0.5 - 3, 144, 6, 86);

    // Subtle edge lines
    cCtx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    cCtx.fillRect(10, 0, 4, size);
    cCtx.fillRect(size - 14, 0, 4, size);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(8, maxAnisotropy);

  const normalMap = heightFieldToNormalTexture(heights, size, size, 2.2, 1, 1, maxAnisotropy);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createConcretePBRMaps(maxAnisotropy: number, baseHex = '#333942'): PBRMapSet {
  const size = 256;
  const rand = seededRand(88211);
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);

  const baseColor = new THREE.Color(baseHex);
  const br = Math.round(baseColor.r * 255);
  const bg = Math.round(baseColor.g * 255);
  const bb = Math.round(baseColor.b * 255);

  const cImg = cCtx.getImageData(0, 0, size, size);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.getImageData(0, 0, size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const seam = x % 64 === 0 || y % 64 === 0 ? -0.25 : 0;
      const grain = (rand() - 0.5) * 0.25;
      const patch = Math.sin(x * 0.03) * Math.cos(y * 0.03) * 0.14;
      const h = Math.max(0, Math.min(1, 0.55 + grain + patch + seam));
      heights[idx] = h;
      const p = idx * 4;
      const delta = Math.round((h - 0.5) * 42);
      cImg.data[p] = Math.max(0, Math.min(255, br + delta));
      cImg.data[p + 1] = Math.max(0, Math.min(255, bg + delta));
      cImg.data[p + 2] = Math.max(0, Math.min(255, bb + delta));
      cImg.data[p + 3] = 255;

      const rough = Math.max(155, Math.min(250, Math.round(218 - grain * 40 - seam * 30)));
      rImg.data[p] = rough;
      rImg.data[p + 1] = rough;
      rImg.data[p + 2] = rough;
      rImg.data[p + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(30, 30);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(30, 30);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(8, maxAnisotropy);

  const normalMap = heightFieldToNormalTexture(heights, size, size, 1.5, 30, 30, maxAnisotropy);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates brushed metallic normal + subtle clearcoat roughness texture for bus body panels.
 */
export function createMetalPanelMaps(maxAnisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const rand = seededRand(42013);
  const heights = new Float32Array(size * size);
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const seamY = y % 128 === 0 ? -0.35 : 0;
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const seamX = x % 64 === 0 ? -0.45 : 0;
      const brush = (rand() - 0.5) * 0.04;
      const h = 0.5 + brush + seamX + seamY;
      heights[idx] = Math.max(0, Math.min(1, h));
      const p = idx * 4;
      const rough = Math.max(48, Math.min(165, Math.round(74 + (rand() - 0.5) * 14 - (seamX + seamY) * 85)));
      rImg.data[p] = rough;
      rImg.data[p + 1] = rough;
      rImg.data[p + 2] = rough;
      rImg.data[p + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = heightFieldToNormalTexture(heights, size, size, 1.35, 3, 1, maxAnisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 1);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(4, maxAnisotropy);

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates PBR facade maps for REAL OpenStreetMap buildings:
 * albedo + normal (recessed window frames) + roughness (matte concrete vs glossy glass) + HDR-ready emissive map.
 */
export function createBuildingPBRMaps(
  baseHex: string,
  litColorHex: string,
  seed: number,
  maxAnisotropy: number
): BuildingPBRSet {
  const w = 256;
  const h = 256;
  const rand = seededRand(seed);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = w;
  eCanvas.height = h;
  const eCtx = eCanvas.getContext('2d')!;

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(218,218,218)'; // matte stucco/concrete
  rCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Subtle floor slab banding
  const rows = 4;
  const cols = 4;
  const cellW = w / cols;
  const cellH = h / rows;
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      heights[y * w + x] = 0.72 + (rand() - 0.5) * 0.08;
    }
  }

  // Subtle concrete weathering specks
  for (let i = 0; i < 1200; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    cCtx.fillRect(x, y, 2, 2);
  }

  for (let r = 0; r < rows; r++) {
    // Horizontal floor ledge
    const ledgeY = Math.floor(r * cellH);
    cCtx.fillStyle = 'rgba(0,0,0,0.16)';
    cCtx.fillRect(0, ledgeY, w, 4);
    for (let x = 0; x < w; x++) {
      for (let dy = 0; dy < 4; dy++) {
        heights[(ledgeY + dy) * w + x] = 0.92;
      }
    }

    for (let c = 0; c < cols; c++) {
      const wx = Math.floor(c * cellW + 14);
      const wy = Math.floor(r * cellH + 14);
      const ww = Math.floor(cellW - 28);
      const wh = Math.floor(cellH - 28);

      // Recessed window height
      for (let py = wy; py < wy + wh; py++) {
        for (let px = wx; px < wx + ww; px++) {
          heights[py * w + px] = 0.22;
        }
      }

      // Glossy glass pane roughness
      rCtx.fillStyle = 'rgb(34,34,34)';
      rCtx.fillRect(wx, wy, ww, wh);

      // Dark reflective glass base
      cCtx.fillStyle = '#0e1726';
      cCtx.fillRect(wx, wy, ww, wh);
      // Window mullion divider
      cCtx.fillStyle = 'rgba(200,210,225,0.22)';
      cCtx.fillRect(wx + Math.floor(ww / 2) - 1, wy, 2, wh);
      cCtx.fillRect(wx, wy + Math.floor(wh * 0.55), ww, 2);

      // Emissive warm/cool interior lighting mask
      const litChance = rand();
      if (litChance > 0.44) {
        const intensity = litChance > 0.78 ? litColorHex : '#ffd79a';
        eCtx.fillStyle = intensity;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Subtle curtain band
        eCtx.fillStyle = 'rgba(0,0,0,0.28)';
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, 6);
      }
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(4, maxAnisotropy);

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(4, maxAnisotropy);

  const normalMap = heightFieldToNormalTexture(heights, w, h, 3.0, 1, 1, maxAnisotropy);

  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates an alpha-cutout leaf cluster card (albedo + alphaMap + normalMap)
 * for instanced real OpenStreetMap trees.
 */
export function createFoliageCardTextures(maxAnisotropy: number): FoliageCardMaps {
  const size = 256;
  const rand = seededRand(90317);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  cCtx.fillStyle = '#2d4d27';
  cCtx.fillRect(0, 0, size, size);
  aCtx.fillStyle = '#000000';
  aCtx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);

  // Paint clustered overlapping botanical leaves radiating from branch core
  for (let i = 0; i < 64; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.7) * 78;
    const cx = size / 2 + Math.cos(angle) * dist;
    const cy = size / 2 + Math.sin(angle) * dist * 0.9;
    const rx = 20 + rand() * 22;
    const ry = 10 + rand() * 11;
    const rot = angle + (rand() - 0.5) * 0.8;

    const shade = 0.72 + rand() * 0.52;
    const r = Math.min(255, Math.round(52 * shade));
    const g = Math.min(255, Math.round(108 * shade));
    const b = Math.min(255, Math.round(44 * shade));

    cCtx.save();
    cCtx.translate(cx, cy);
    cCtx.rotate(rot);
    cCtx.fillStyle = `rgb(${r},${g},${b})`;
    cCtx.beginPath();
    cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.strokeStyle = `rgba(${Math.min(255, r + 24)},${Math.min(255, g + 30)},${b},0.6)`;
    cCtx.lineWidth = 1.5;
    cCtx.beginPath();
    cCtx.moveTo(-rx * 0.75, 0);
    cCtx.lineTo(rx * 0.75, 0);
    cCtx.stroke();
    cCtx.restore();

    aCtx.save();
    aCtx.translate(cx, cy);
    aCtx.rotate(rot);
    aCtx.fillStyle = '#ffffff';
    aCtx.beginPath();
    aCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.restore();
  }

  const aImg = aCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = aImg.data[i * 4] / 255;
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const alphaMap = new THREE.CanvasTexture(aCanvas);
  alphaMap.colorSpace = THREE.NoColorSpace;
  alphaMap.anisotropy = Math.min(4, maxAnisotropy);

  const normalMap = heightFieldToNormalTexture(heights, size, size, 2.5, 1, 1, maxAnisotropy);

  return {
    map,
    alphaMap,
    normalMap,
    dispose: () => {
      map.dispose();
      alphaMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates an equirectangular procedural sky texture driven by live Open-Meteo weather
 * so PMREMGenerator image-based lighting (IBL) matches real outdoor sky, clouds, and sun.
 */
export function createSkyEquirectangularTexture(
  skyTopHex: string,
  skyHorizonHex: string,
  sunColorHex: number,
  mood: 'day' | 'dusk' | 'night',
  cloudCover: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, skyTopHex);
  grad.addColorStop(0.46, skyHorizonHex);
  // Ground bounce color for lower hemisphere reflections
  grad.addColorStop(0.56, mood === 'day' ? '#475569' : mood === 'dusk' ? '#292c3e' : '#0f172a');
  grad.addColorStop(1.0, mood === 'day' ? '#242933' : '#070a12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft volumetric cloud streaks proportional to live cloudCover
  const rand = seededRand(mood === 'day' ? 11 : mood === 'dusk' ? 22 : 33);
  const cloudCount = Math.round(14 + cloudCover * 36);
  for (let i = 0; i < cloudCount; i++) {
    const cx = rand() * w;
    const cy = 22 + rand() * (h * 0.34);
    const rx = 28 + rand() * 72;
    const ry = 8 + rand() * 18;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    const alpha =
      mood === 'day'
        ? 0.14 + cloudCover * 0.22
        : mood === 'dusk'
          ? 0.12 + cloudCover * 0.18
          : 0.08 + cloudCover * 0.12;
    cg.addColorStop(0, mood === 'day' ? `rgba(255,255,255,${alpha})` : `rgba(180,196,225,${alpha})`);
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg;
    ctx.save();
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Sun / moon glow disk reflected on bus clearcoat & wet asphalt
  const sunCol = new THREE.Color(sunColorHex);
  const sunX = w * 0.72;
  const sunY = mood === 'day' ? h * 0.22 : mood === 'dusk' ? h * 0.41 : h * 0.24;
  const glowR = mood === 'night' ? 32 : 76;
  const sg = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, glowR);
  sg.addColorStop(0, mood === 'night' ? 'rgba(220,235,255,0.85)' : 'rgba(255,250,230,0.95)');
  sg.addColorStop(
    0.3,
    `rgba(${Math.round(sunCol.r * 255)},${Math.round(sunCol.g * 255)},${Math.round(sunCol.b * 255)},${
      mood === 'night' ? 0.35 : 0.65
    })`
  );
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sunX, sunY, glowR, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.4, 'rgba(235,244,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPoiSignTexture(
  label: string,
  kind: 'bus_stop' | 'amenity' | 'landmark',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = kind === 'bus_stop' ? '#075985' : '#1e293b';
  ctx.fillRect(0, 0, 512, 144);
  ctx.strokeStyle = kind === 'bus_stop' ? '#38bdf8' : '#cbd5e1';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 128);

  ctx.fillStyle = kind === 'bus_stop' ? '#bae6fd' : '#fbbf24';
  ctx.font = 'bold 24px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(kind === 'bus_stop' ? 'BUS STOP · OSM' : 'PLACE · OSM', 26, 48);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(label.slice(0, 22), 26, 102);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createLedBoardTexture(
  routeText: string,
  destinationText: string,
  accentColor: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#080b10';
  ctx.fillRect(0, 0, 512, 96);

  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 512; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 96);
    ctx.stroke();
  }

  ctx.fillStyle = accentColor;
  ctx.font = 'bold 40px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(routeText.slice(0, 12), 20, 48);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(destinationText.toUpperCase().slice(0, 16), 492, 48);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  return texture;
}

export function createSideBrandTexture(
  primaryTitle: string,
  subtitle: string,
  bgHex: string,
  isSponsored: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 1024, 192);

  ctx.fillStyle = isSponsored ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.1)';
  ctx.beginPath();
  ctx.moveTo(0, 192);
  ctx.lineTo(180, 192);
  ctx.lineTo(250, 0);
  ctx.lineTo(70, 0);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(860, 192);
  ctx.lineTo(940, 192);
  ctx.lineTo(1010, 0);
  ctx.lineTo(930, 0);
  ctx.closePath();
  ctx.fill();

  const textColor = isContrastDark(bgHex) ? '#0f172a' : '#f8fafc';
  const subColor = isContrastDark(bgHex) ? 'rgba(15,23,42,0.75)' : 'rgba(248,250,252,0.82)';

  ctx.fillStyle = textColor;
  ctx.font = 'bold 64px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(primaryTitle.slice(0, 22), 512, 82);

  ctx.fillStyle = subColor;
  ctx.font = '600 28px "IBM Plex Mono", monospace';
  ctx.fillText(subtitle.slice(0, 32), 512, 140);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 18, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.74)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.36)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createVideoPosterTexture(
  brandName: string,
  tagline: string,
  domain: string | undefined,
  bgHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 640, 360);
  grad.addColorStop(0, bgHex);
  grad.addColorStop(1, '#111827');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 360);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, 604, 324);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brandName.slice(0, 18), 320, 148);

  if (tagline) {
    ctx.fillStyle = 'rgba(248,250,252,0.88)';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(tagline.slice(0, 32), 320, 218);
  }

  if (domain) {
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 22px "IBM Plex Mono", monospace';
    ctx.fillText(domain.slice(0, 32), 320, 274);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  return texture;
}

function isContrastDark(hex: string): boolean {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return false;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}
