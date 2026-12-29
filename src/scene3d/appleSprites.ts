import * as THREE from 'three';
import type { PoiCategory } from '../types/surroundings';
import { getPoiBadgeVisual } from '../utils/appleMapStyle';

/**
 * Generates crisp Apple Maps 3D-style CanvasTextures for floating 3D sprites:
 * colored circular POI icon badges with dark-haloed labels, yellow highway shields,
 * and clean uppercase road name banners.
 */

function drawGlyph(ctx: CanvasRenderingContext2D, symbol: string, cx: number, cy: number) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  switch (symbol) {
    case 'bus':
      ctx.fillRect(cx - 11, cy - 11, 22, 18);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(cx - 8, cy - 8, 16, 8);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 6, cy + 10, 3, 0, Math.PI * 2);
      ctx.arc(cx + 6, cy + 10, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'cross':
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx, cy + 10);
      ctx.moveTo(cx - 10, cy);
      ctx.lineTo(cx + 10, cy);
      ctx.stroke();
      break;
    case 'parking':
      ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('P', cx + 1, cy + 1);
      break;
    case 'utensils':
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 11);
      ctx.lineTo(cx - 6, cy + 11);
      ctx.moveTo(cx - 10, cy - 11);
      ctx.lineTo(cx - 10, cy - 3);
      ctx.moveTo(cx - 2, cy - 11);
      ctx.lineTo(cx - 2, cy - 3);
      ctx.moveTo(cx + 7, cy - 11);
      ctx.lineTo(cx + 7, cy + 11);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 7, cy - 6, 4.2, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
      break;
    case 'bag':
      ctx.lineWidth = 3;
      ctx.strokeRect(cx - 9, cy - 4, 18, 15);
      ctx.beginPath();
      ctx.arc(cx, cy - 4, 5.5, Math.PI, 0);
      ctx.stroke();
      break;
    case 'cap':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 13, cy - 3);
      ctx.lineTo(cx, cy + 4);
      ctx.lineTo(cx - 13, cy - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - 7, cy + 3, 14, 6);
      break;
    case 'tree':
      ctx.beginPath();
      ctx.arc(cx, cy - 3, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - 2.2, cy + 4, 4.4, 9);
      break;
    case 'bank':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 12, cy - 3);
      ctx.lineTo(cx - 12, cy - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - 9, cy - 1, 3.5, 9);
      ctx.fillRect(cx - 1.75, cy - 1, 3.5, 9);
      ctx.fillRect(cx + 5.5, cy - 1, 3.5, 9);
      ctx.fillRect(cx - 12, cy + 9, 24, 3);
      break;
    case 'fuel':
      ctx.fillRect(cx - 9, cy - 10, 14, 21);
      ctx.fillStyle = '#0891b2';
      ctx.fillRect(cx - 6, cy - 7, 8, 6);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + 5, cy - 4);
      ctx.lineTo(cx + 10, cy + 1);
      ctx.lineTo(cx + 10, cy + 8);
      ctx.stroke();
      break;
    case 'temple':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12);
      ctx.lineTo(cx + 12, cy + 1);
      ctx.lineTo(cx - 12, cy + 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - 9, cy + 2, 18, 9);
      break;
    case 'museum':
    case 'landmark':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 12, cy - 4);
      ctx.lineTo(cx - 12, cy - 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - 8.5, cy - 2, 3, 9);
      ctx.fillRect(cx - 1.5, cy - 2, 3, 9);
      ctx.fillRect(cx + 5.5, cy - 2, 3, 9);
      ctx.fillRect(cx - 11, cy + 8, 22, 3);
      break;
    default:
      // Crisp Apple Maps-style star/diamond landmark icon
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 3.2, cy - 3.2);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx + 3.2, cy + 3.2);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 3.2, cy + 3.2);
      ctx.lineTo(cx - 10, cy);
      ctx.lineTo(cx - 3.2, cy - 3.2);
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.restore();
}

export function createApplePoiSpriteTexture(
  name: string,
  category: PoiCategory | undefined,
  maxAnisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const visual = getPoiBadgeVisual(category);
  const label = name.length > 26 ? `${name.slice(0, 24)}…` : name;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const cx = 48;
  const cy = 48;
  const r = 30;

  // Soft drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = visual.bg;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp Apple-style tinted ring border
  ctx.strokeStyle = visual.ring;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.stroke();

  drawGlyph(ctx, visual.symbol, cx, cy);

  // Haloed bold label
  ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.94)';
  ctx.strokeText(label, cx + r + 14, cy);
  ctx.fillStyle = visual.textColor;
  ctx.fillText(label, cx + r + 14, cy);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return { texture, aspect: canvas.width / canvas.height };
}

export function createHighwayShieldTexture(
  refText: string,
  maxAnisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const clean = refText.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 8);
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Crisp Indian NH yellow highway shield with rounded corners & dark stroke
  const isNH = clean.startsWith('NH');
  const fill = isNH ? '#facc15' : '#2563eb';
  const stroke = isNH ? '#1e293b' : '#ffffff';
  const textCol = isNH ? '#111827' : '#ffffff';

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 8;
  roundRectPath(ctx, 18, 16, canvas.width - 36, canvas.height - 32, 22);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = 7;
  roundRectPath(ctx, 18, 16, canvas.width - 36, canvas.height - 32, 22);
  ctx.stroke();

  ctx.fillStyle = textCol;
  ctx.font = '800 44px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return { texture, aspect: canvas.width / canvas.height };
}

export function createStreetBannerTexture(
  streetName: string,
  maxAnisotropy: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const clean = streetName.trim().toUpperCase().slice(0, 30);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(10, 14, 24, 0.92)';
  ctx.strokeText(clean, canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(clean, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return { texture, aspect: canvas.width / canvas.height };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
