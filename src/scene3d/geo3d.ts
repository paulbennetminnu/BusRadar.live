import type { LiveWeatherData } from '../types/surroundings';

export interface LocalPoint {
  x: number;
  z: number;
}

/**
 * Converts East/North meter offsets (from real GPS delta) into the Three.js bus frame
 * where the bus faces forward along -Z and its right side points along +X.
 */
export function eastNorthToBusFrame(
  eastM: number,
  northM: number,
  headingDeg: number
): LocalPoint {
  const rad = (headingDeg * Math.PI) / 180;
  const sinH = Math.sin(rad);
  const cosH = Math.cos(rad);
  const right = eastM * cosH - northM * sinH;
  const forward = eastM * sinH + northM * cosH;
  return { x: right, z: -forward };
}

export function estimateRoadWidthM(highway: string): number {
  switch (highway) {
    case 'motorway':
      return 16.5;
    case 'trunk':
      return 14.0;
    case 'primary':
      return 12.2;
    case 'secondary':
      return 10.2;
    case 'tertiary':
      return 8.6;
    case 'unclassified':
    case 'residential':
      return 6.6;
    case 'living_street':
      return 5.4;
    case 'service':
      return 4.6;
    default:
      return 6.4;
  }
}

export function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Cloudy';
}

export interface WeatherAtmosphere {
  mood: 'day' | 'dusk' | 'night';
  fogDensity: number;
  sunColor: number;
  skyTopHex: string;
  skyHorizonHex: string;
}

/**
 * Resolves clean dry lighting mood from live local time unless overridden by the user.
 */
export function resolveLightingAtmosphere(
  weather: LiveWeatherData | null,
  overrideMood: 'live' | 'day' | 'dusk' | 'night'
): WeatherAtmosphere {
  let mood: 'day' | 'dusk' | 'night' = 'dusk';
  if (overrideMood !== 'live') {
    mood = overrideMood;
  } else if (weather) {
    let hour = weather.isDay ? 13 : 20;
    if (weather.localTime && weather.localTime.includes('T')) {
      const hh = Number(weather.localTime.split('T')[1]?.slice(0, 2));
      if (Number.isFinite(hh)) hour = hh;
    }
    if (hour >= 17 && hour <= 19) mood = 'dusk';
    else if (hour >= 5 && hour <= 6) mood = 'dusk';
    else mood = weather.isDay ? 'day' : 'night';
  }

  if (mood === 'day') {
    return {
      mood: 'day',
      fogDensity: 0.0028,
      sunColor: 0xfff4d6,
      skyTopHex: '#3b73b9',
      skyHorizonHex: '#cbe0f5',
    };
  }

  if (mood === 'dusk') {
    return {
      mood: 'dusk',
      fogDensity: 0.0038,
      sunColor: 0xffb370,
      skyTopHex: '#1f2d4f',
      skyHorizonHex: '#7d6272',
    };
  }

  return {
    mood: 'night',
    fogDensity: 0.0046,
    sunColor: 0xa7c7fa,
    skyTopHex: '#0b1222',
    skyHorizonHex: '#1c2840',
  };
}

export interface RoadSegmentInput {
  name?: string;
  ref?: string;
  highway: string;
  widthM: number;
  points: Array<[number, number]>;
}

export interface SnappedRoadMatch {
  headingDeg: number;
  roadWidthM: number;
  roadName?: string;
  roadRef?: string;
  offsetEastM: number;
  offsetNorthM: number;
  snapped: boolean;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(normalizeDeg(a) - normalizeDeg(b));
  return diff > 180 ? 360 - diff : diff;
}

function roadPriority(highway: string): number {
  switch (highway) {
    case 'motorway':
      return 6;
    case 'trunk':
      return 5;
    case 'primary':
      return 4;
    case 'secondary':
      return 3;
    case 'tertiary':
      return 2;
    default:
      return 1;
  }
}

export function distToSegmentM(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { distM: number; closestX: number; closestZ: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) {
    return { distM: Math.hypot(px - ax, pz - az), closestX: ax, closestZ: az };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const closestX = ax + t * vx;
  const closestZ = az + t * vz;
  return { distM: Math.hypot(px - closestX, pz - closestZ), closestX, closestZ };
}

export function distToPolylineM(
  px: number,
  pz: number,
  pts: Array<[number, number]>
): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const res = distToSegmentM(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (res.distM < best) best = res.distM;
  }
  return best;
}

/**
 * Snaps a noisy GTFS-RT GPS bearing straight onto the tangent of the closest real OSM road
 * segment near the bus origin so the 3D bus always sits cleanly inside its real road lane
 * instead of driving sideways across the asphalt.
 */
export function snapHeadingToNearestRoad(
  roads: RoadSegmentInput[],
  reportedHeadingDeg: number,
  maxDistM = 36
): SnappedRoadMatch {
  const fallbackHeading = normalizeDeg(Number.isFinite(reportedHeadingDeg) ? reportedHeadingDeg : 0);
  let bestScore = Infinity;
  let best: SnappedRoadMatch | null = null;

  for (const road of roads) {
    if (!road.points || road.points.length < 2) continue;
    const prio = roadPriority(road.highway);
    for (let i = 0; i < road.points.length - 1; i++) {
      const [e1, n1] = road.points[i];
      const [e2, n2] = road.points[i + 1];
      const de = e2 - e1;
      const dn = n2 - n1;
      const segLen = Math.hypot(de, dn);
      if (segLen < 2) continue;

      const res = distToSegmentM(0, 0, e1, n1, e2, n2);
      if (res.distM > maxDistM) continue;

      const segBearing = normalizeDeg((Math.atan2(de, dn) * 180) / Math.PI);
      const revBearing = normalizeDeg(segBearing + 180);
      const dFwd = angularDiffDeg(segBearing, fallbackHeading);
      const dRev = angularDiffDeg(revBearing, fallbackHeading);
      const chosenBearing = dFwd <= dRev ? segBearing : revBearing;
      const anglePenalty = Math.min(dFwd, dRev) * 0.14;
      // Favor major roads slightly when bus is at a junction
      const score = res.distM + anglePenalty - prio * 1.4;

      if (score < bestScore) {
        bestScore = score;
        best = {
          headingDeg: chosenBearing,
          roadWidthM: Math.max(6.8, road.widthM || estimateRoadWidthM(road.highway)),
          roadName: road.name,
          roadRef: road.ref,
          offsetEastM: res.closestX,
          offsetNorthM: res.closestZ,
          snapped: true,
        };
      }
    }
  }

  return (
    best ?? {
      headingDeg: fallbackHeading,
      roadWidthM: 10.2,
      offsetEastM: 0,
      offsetNorthM: 0,
      snapped: false,
    }
  );
}
