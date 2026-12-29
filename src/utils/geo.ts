import type { ComputedCorridor, CorridorDefinition, LatLng } from '../types/bus';

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Bearing in degrees clockwise from true north (0..360)
 */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const lat1 = from.lat * DEG_TO_RAD;
  const lat2 = to.lat * DEG_TO_RAD;
  const dLng = (to.lng - from.lng) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const raw = Math.atan2(y, x) * RAD_TO_DEG;
  return (raw + 360) % 360;
}

const CARDINAL_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function degToCardinal(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return CARDINAL_POINTS[idx];
}

export function computeCumulativeKm(points: [number, number][]): number[] {
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineKm(
      { lat: points[i - 1][0], lng: points[i - 1][1] },
      { lat: points[i][0], lng: points[i][1] }
    );
    cumulative.push(total);
  }
  return cumulative;
}

export function interpolateAlongPolyline(
  points: [number, number][],
  cumulativeKm: number[],
  distanceKm: number,
  direction: 1 | -1
): { position: LatLng; headingDeg: number } {
  const totalKm = cumulativeKm[cumulativeKm.length - 1] ?? 0;
  if (points.length === 0) {
    return { position: { lat: 0, lng: 0 }, headingDeg: 0 };
  }
  if (points.length === 1 || totalKm === 0) {
    return { position: { lat: points[0][0], lng: points[0][1] }, headingDeg: 0 };
  }

  const clamped = Math.max(0, Math.min(totalKm, distanceKm));

  // Binary / linear scan for segment
  let segIdx = 0;
  for (let i = 0; i < cumulativeKm.length - 1; i++) {
    if (clamped >= cumulativeKm[i] && clamped <= cumulativeKm[i + 1]) {
      segIdx = i;
      break;
    }
  }

  const startDist = cumulativeKm[segIdx];
  const endDist = cumulativeKm[segIdx + 1];
  const segLen = endDist - startDist;
  const t = segLen > 0 ? (clamped - startDist) / segLen : 0;

  const p0 = { lat: points[segIdx][0], lng: points[segIdx][1] };
  const p1 = { lat: points[segIdx + 1][0], lng: points[segIdx + 1][1] };

  const position: LatLng = {
    lat: p0.lat + (p1.lat - p0.lat) * t,
    lng: p0.lng + (p1.lng - p0.lng) * t,
  };

  const forwardHeading = bearingDeg(p0, p1);
  const headingDeg = direction === 1 ? forwardHeading : (forwardHeading + 180) % 360;

  return { position, headingDeg };
}

function projectStopKm(
  points: [number, number][],
  cumulativeKm: number[],
  stop: LatLng
): number {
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

export function precomputeCorridors(definitions: CorridorDefinition[]): ComputedCorridor[] {
  return definitions.map((def) => {
    const cumulativeKm = computeCumulativeKm(def.points);
    const totalKm = cumulativeKm[cumulativeKm.length - 1] ?? 0;
    const stops = def.stops
      .map((s) => ({
        ...s,
        kmFromStart: projectStopKm(def.points, cumulativeKm, { lat: s.lat, lng: s.lng }),
      }))
      .sort((a, b) => a.kmFromStart - b.kmFromStart);

    return {
      ...def,
      stops,
      cumulativeKm,
      totalKm,
    };
  });
}

export function formatEtaMinutes(minutes: number): string {
  if (minutes <= 1) return 'Due now';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}
