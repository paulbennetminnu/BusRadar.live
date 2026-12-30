import { unzipSync } from 'fflate';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  CorridorRegion,
  LiveRouteInfoResponse,
  LiveRouteStop,
  OperatorCode,
  ServiceKind,
} from '../types/bus';
import { bearingDeg, haversineKm } from './geo';
import {
  type IndiaGtfsCatalog,
  type ScheduleFeedConfig,
  formatSecToClock,
  getIstNowParts,
  isAllowedGtfsUrl,
  parseCsvLine,
  parseGtfsTimeSec,
  resolveCatalogZipUrl,
} from './gtfsCatalog';

const ALLOWED_GTFS_ENTRY_NAMES = new Set([
  'agency.txt',
  'calendar.txt',
  'routes.txt',
  'stops.txt',
  'trips.txt',
  'stop_times.txt',
  'shapes.txt',
]);

const MAX_UNCOMPRESSED_FILE_BYTES = 40 * 1024 * 1024; // 40 MB safety cap per .txt file
const MAX_SHAPE_POINTS = 140;
const MIN_SHAPE_STEP_KM = 0.22;
const GTFS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const GTFS_DISK_CACHE_DIR = path.join(os.tmpdir(), 'busradar-gtfs');

export interface GtfsStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface GtfsRoute {
  id: string;
  shortName: string;
  longName: string;
  busClass: string;
}

export interface GtfsCalendarRule {
  /** Bitmask where bit 0=Sun .. bit 6=Sat */
  daysMask: number;
  startDate: string;
  endDate: string;
}

export interface GtfsCompactShape {
  /** Interleaved [lat0, lng0, lat1, lng1, ...] */
  coords: Float32Array;
  /** Cumulative km at each vertex */
  cumKm: Float32Array;
  totalKm: number;
}

export interface GtfsCompactTrip {
  tripId: string;
  vehicleId: string;
  routeId: string;
  serviceId: string;
  headsign: string;
  shapeId: string;
  startSec: number;
  endSec: number;
  stopIds: string[];
  arrSecs: Int32Array;
  depSecs: Int32Array;
  /** Cumulative km along the shape (or stop chain) corresponding to each stop */
  stopKms: Float32Array;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface GtfsFeedDataset {
  feedId: string;
  operatorCode: OperatorCode;
  operatorName: string;
  serviceKind: ServiceKind;
  region: CorridorRegion;
  highwayLabel: string;
  cityId?: string;
  cityName?: string;
  loadedAt: number;
  routes: Map<string, GtfsRoute>;
  stops: Map<string, GtfsStop>;
  calendars: Map<string, GtfsCalendarRule>;
  shapes: Map<string, GtfsCompactShape>;
  trips: GtfsCompactTrip[];
  tripsById: Map<string, GtfsCompactTrip>;
  tripsByVehicleId: Map<string, GtfsCompactTrip>;
}

export interface ComputedGtfsVehicle {
  id: string;
  serviceKind: ServiceKind;
  serviceNumber: string;
  routeNumber?: string;
  rawRouteId: string;
  tripId: string;
  shapeId?: string;
  vehicleLabel: string;
  originName: string;
  destinationName: string;
  prevStopName: string;
  nextStopName: string;
  scheduleStatus: 'en_route' | 'at_stop';
  stopsCount: number;
  operatorCode: OperatorCode;
  operatorName: string;
  busClass: string;
  corridorId: string;
  corridorLabel: string;
  highway: string;
  region: CorridorRegion;
  cityId?: string;
  cityName?: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  timestamp: number;
  sourceFeed: string;
  tier: 'schedule_estimated';
}

function getHeaderIndex(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (let i = 0; i < headers.length; i++) {
    const key = headers[i].replace(/^\uFEFF/, '').trim();
    map[key] = i;
  }
  return map;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function parseBusClass(routeDesc: string | undefined, fallbackOperator: string): string {
  if (!routeDesc) return `${fallbackOperator} Scheduled`;
  const cleaned = routeDesc.replace(/^Class:\s*/i, '').trim();
  return cleaned ? cleaned.slice(0, 36) : `${fallbackOperator} Scheduled`;
}

function thinShapePoints(rawPts: Array<[number, number, number]>): GtfsCompactShape | null {
  if (rawPts.length < 2) return null;
  rawPts.sort((a, b) => a[2] - b[2]);

  const kept: Array<[number, number]> = [[rawPts[0][0], rawPts[0][1]]];
  let lastKept = kept[0];
  let accumKm = 0;
  const cumList: number[] = [0];

  // Dynamically increase thinning step if a highway shape is huge so we stay under MAX_SHAPE_POINTS
  const approxStepKm = rawPts.length > MAX_SHAPE_POINTS * 2 ? Math.max(MIN_SHAPE_STEP_KM, 0.8) : MIN_SHAPE_STEP_KM;
  const stride = rawPts.length > MAX_SHAPE_POINTS * 4 ? Math.ceil(rawPts.length / MAX_SHAPE_POINTS) : 1;

  for (let i = 1; i < rawPts.length - 1; i += stride) {
    const lat = rawPts[i][0];
    const lng = rawPts[i][1];
    const d = haversineKm({ lat: lastKept[0], lng: lastKept[1] }, { lat, lng });
    if (d >= approxStepKm) {
      kept.push([lat, lng]);
      accumKm += d;
      cumList.push(accumKm);
      lastKept = [lat, lng];
    }
  }

  // Always preserve final terminal coordinate
  const lastRaw = rawPts[rawPts.length - 1];
  const dEnd = haversineKm({ lat: lastKept[0], lng: lastKept[1] }, { lat: lastRaw[0], lng: lastRaw[1] });
  kept.push([lastRaw[0], lastRaw[1]]);
  accumKm += dEnd;
  cumList.push(accumKm);

  // If still slightly above MAX_SHAPE_POINTS, downsample uniformly preserving ends
  let finalPts = kept;
  let finalCum = cumList;
  if (kept.length > MAX_SHAPE_POINTS) {
    const sub: Array<[number, number]> = [kept[0]];
    const subCum: number[] = [0];
    const step = (kept.length - 1) / (MAX_SHAPE_POINTS - 1);
    for (let i = 1; i < MAX_SHAPE_POINTS - 1; i++) {
      const idx = Math.round(i * step);
      sub.push(kept[idx]);
      subCum.push(cumList[idx]);
    }
    sub.push(kept[kept.length - 1]);
    subCum.push(cumList[kept.length - 1]);
    finalPts = sub;
    finalCum = subCum;
  }

  const coords = new Float32Array(finalPts.length * 2);
  const cumKm = new Float32Array(finalPts.length);
  for (let i = 0; i < finalPts.length; i++) {
    coords[i * 2] = finalPts[i][0];
    coords[i * 2 + 1] = finalPts[i][1];
    cumKm[i] = finalCum[i];
  }
  return { coords, cumKm, totalKm: finalCum[finalCum.length - 1] ?? 0 };
}

function interpolateShapeAtKm(
  shape: GtfsCompactShape,
  targetKm: number
): { lat: number; lng: number; headingDeg: number } {
  const n = shape.cumKm.length;
  if (n === 0) return { lat: 0, lng: 0, headingDeg: 0 };
  if (n === 1 || targetKm <= 0) {
    const lat0 = shape.coords[0];
    const lng0 = shape.coords[1];
    const heading =
      n >= 2 ? bearingDeg({ lat: lat0, lng: lng0 }, { lat: shape.coords[2], lng: shape.coords[3] }) : 0;
    return { lat: lat0, lng: lng0, headingDeg: heading };
  }
  if (targetKm >= shape.totalKm) {
    const lat1 = shape.coords[(n - 1) * 2];
    const lng1 = shape.coords[(n - 1) * 2 + 1];
    const heading = bearingDeg(
      { lat: shape.coords[(n - 2) * 2], lng: shape.coords[(n - 2) * 2 + 1] },
      { lat: lat1, lng: lng1 }
    );
    return { lat: lat1, lng: lng1, headingDeg: heading };
  }

  // Binary search segment containing targetKm
  let lo = 0;
  let hi = n - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (shape.cumKm[mid + 1] < targetKm) lo = mid + 1;
    else if (shape.cumKm[mid] > targetKm) hi = mid - 1;
    else {
      lo = mid;
      break;
    }
  }
  const idx = Math.max(0, Math.min(n - 2, lo));
  const d0 = shape.cumKm[idx];
  const d1 = shape.cumKm[idx + 1];
  const frac = d1 > d0 ? (targetKm - d0) / (d1 - d0) : 0;
  const lat0 = shape.coords[idx * 2];
  const lng0 = shape.coords[idx * 2 + 1];
  const lat1 = shape.coords[(idx + 1) * 2];
  const lng1 = shape.coords[(idx + 1) * 2 + 1];
  return {
    lat: lat0 + (lat1 - lat0) * frac,
    lng: lng0 + (lng1 - lng0) * frac,
    headingDeg: bearingDeg({ lat: lat0, lng: lng0 }, { lat: lat1, lng: lng1 }),
  };
}

function projectStopOntoShapeKm(shape: GtfsCompactShape, stop: GtfsStop, minKm: number): number {
  const n = shape.cumKm.length;
  let bestDist2 = Infinity;
  let bestKm = minKm;
  for (let i = 0; i < n; i++) {
    const km = shape.cumKm[i];
    if (km + 0.05 < minKm) continue;
    const dLat = shape.coords[i * 2] - stop.lat;
    const dLng = shape.coords[i * 2 + 1] - stop.lng;
    const d2 = dLat * dLat + dLng * dLng;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestKm = km;
    }
  }
  return Math.max(minKm, bestKm);
}

/**
 * Parses raw unzipped GTFS text files into a compact, memory-safe dataset
 * with thinned Float32Array road shapes and integer stop-time schedules.
 */
export function parseGtfsFilesToDataset(
  config: ScheduleFeedConfig,
  files: Record<string, Uint8Array>
): GtfsFeedDataset {
  const stops = new Map<string, GtfsStop>();
  if (files['stops.txt']) {
    const lines = decodeUtf8(files['stops.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const id = (cols[h.stop_id] || '').trim();
      const name = (cols[h.stop_name] || '').trim();
      const lat = Number(cols[h.stop_lat]);
      const lng = Number(cols[h.stop_lon]);
      if (!id || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < 6 || lat > 38 || lng < 67 || lng > 98) continue;
      stops.set(id, { id, name, lat, lng });
    }
  }

  const routes = new Map<string, GtfsRoute>();
  if (files['routes.txt']) {
    const lines = decodeUtf8(files['routes.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const id = (cols[h.route_id] || '').trim();
      if (!id) continue;
      const shortName = (cols[h.route_short_name] || '').trim();
      const longName = (cols[h.route_long_name] || '').trim();
      const routeDesc = h.route_desc !== undefined ? cols[h.route_desc] : undefined;
      routes.set(id, {
        id,
        shortName: shortName || id.slice(0, 12),
        longName: longName || shortName || id,
        busClass: parseBusClass(routeDesc, config.operatorCode),
      });
    }
  }

  const calendars = new Map<string, GtfsCalendarRule>();
  if (files['calendar.txt']) {
    const lines = decodeUtf8(files['calendar.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    const dayKeys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const serviceId = (cols[h.service_id] || '').trim();
      if (!serviceId) continue;
      let daysMask = 0;
      for (let d = 0; d < 7; d++) {
        if (cols[h[dayKeys[d]]]?.trim() === '1') daysMask |= 1 << d;
      }
      calendars.set(serviceId, {
        daysMask,
        startDate: (cols[h.start_date] || '20200101').trim(),
        endDate: (cols[h.end_date] || '20301231').trim(),
      });
    }
  }

  // Parse shapes first, immediately thinning into compact Float32Arrays
  const shapes = new Map<string, GtfsCompactShape>();
  if (files['shapes.txt']) {
    const rawShapes = new Map<string, Array<[number, number, number]>>();
    const lines = decodeUtf8(files['shapes.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const shapeId = (cols[h.shape_id] || '').trim();
      const lat = Number(cols[h.shape_pt_lat]);
      const lng = Number(cols[h.shape_pt_lon]);
      const seq = Number(cols[h.shape_pt_sequence]);
      if (!shapeId || !Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(seq)) continue;
      let arr = rawShapes.get(shapeId);
      if (!arr) {
        arr = [];
        rawShapes.set(shapeId, arr);
      }
      arr.push([lat, lng, seq]);
    }
    for (const [shapeId, pts] of rawShapes.entries()) {
      const compact = thinShapePoints(pts);
      if (compact) shapes.set(shapeId, compact);
    }
    rawShapes.clear();
  }

  // Group stop_times by trip_id
  const stopTimesByTrip = new Map<string, Array<{ seq: number; stopId: string; arr: number; dep: number }>>();
  if (files['stop_times.txt']) {
    const lines = decodeUtf8(files['stop_times.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const tripId = (cols[h.trip_id] || '').trim();
      const stopId = (cols[h.stop_id] || '').trim();
      const seq = Number(cols[h.stop_sequence]);
      const arr = parseGtfsTimeSec(cols[h.arrival_time]);
      const dep = parseGtfsTimeSec(cols[h.departure_time]) ?? arr;
      if (!tripId || !stopId || !Number.isFinite(seq) || arr === null || dep === null) continue;
      if (!stops.has(stopId)) continue;
      let list = stopTimesByTrip.get(tripId);
      if (!list) {
        list = [];
        stopTimesByTrip.set(tripId, list);
      }
      list.push({ seq, stopId, arr, dep });
    }
  }

  const trips: GtfsCompactTrip[] = [];
  const tripsById = new Map<string, GtfsCompactTrip>();
  const tripsByVehicleId = new Map<string, GtfsCompactTrip>();

  if (files['trips.txt']) {
    const lines = decodeUtf8(files['trips.txt']).split('\n');
    const h = getHeaderIndex(parseCsvLine(lines[0] || ''));
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      const tripId = (cols[h.trip_id] || '').trim();
      const routeId = (cols[h.route_id] || '').trim();
      const serviceId = (cols[h.service_id] || '').trim();
      const headsign = h.trip_headsign !== undefined ? (cols[h.trip_headsign] || '').trim() : '';
      const shapeId = h.shape_id !== undefined ? (cols[h.shape_id] || '').trim() : '';
      const stList = stopTimesByTrip.get(tripId);
      if (!tripId || !routeId || !stList || stList.length < 2) continue;

      stList.sort((a, b) => a.seq - b.seq);
      const shape = shapeId ? shapes.get(shapeId) : undefined;

      const stopIds: string[] = [];
      const arrSecs = new Int32Array(stList.length);
      const depSecs = new Int32Array(stList.length);
      const stopKms = new Float32Array(stList.length);

      let minLat = 90;
      let maxLat = -90;
      let minLng = 180;
      let maxLng = -180;
      let prevKm = 0;

      for (let j = 0; j < stList.length; j++) {
        const item = stList[j];
        const stop = stops.get(item.stopId)!;
        stopIds.push(item.stopId);
        arrSecs[j] = item.arr;
        depSecs[j] = item.dep;
        if (stop.lat < minLat) minLat = stop.lat;
        if (stop.lat > maxLat) maxLat = stop.lat;
        if (stop.lng < minLng) minLng = stop.lng;
        if (stop.lng > maxLng) maxLng = stop.lng;

        if (shape) {
          const projected = j === 0 ? 0 : j === stList.length - 1 ? shape.totalKm : projectStopOntoShapeKm(shape, stop, prevKm);
          stopKms[j] = projected;
          prevKm = projected;
        } else if (j > 0) {
          const prevStop = stops.get(stList[j - 1].stopId)!;
          prevKm += haversineKm({ lat: prevStop.lat, lng: prevStop.lng }, { lat: stop.lat, lng: stop.lng });
          stopKms[j] = prevKm;
        }
      }

      const startSec = depSecs[0];
      const endSec = arrSecs[arrSecs.length - 1];
      if (endSec <= startSec) continue;

      const safeTripKey = tripId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const vehicleId = `gtfs-${config.id}-${safeTripKey}`;
      const compactTrip: GtfsCompactTrip = {
        tripId,
        vehicleId,
        routeId,
        serviceId,
        headsign,
        shapeId: shape ? shapeId : '',
        startSec,
        endSec,
        stopIds,
        arrSecs,
        depSecs,
        stopKms,
        minLat,
        maxLat,
        minLng,
        maxLng,
      };
      trips.push(compactTrip);
      tripsById.set(tripId, compactTrip);
      tripsByVehicleId.set(vehicleId, compactTrip);
    }
  }

  return {
    feedId: config.id,
    operatorCode: config.operatorCode,
    operatorName: config.operatorName,
    serviceKind: config.serviceKind,
    region: config.region,
    highwayLabel: config.highwayLabel,
    ...(config.cityId ? { cityId: config.cityId } : {}),
    ...(config.cityName ? { cityName: config.cityName } : {}),
    loadedAt: Date.now(),
    routes,
    stops,
    calendars,
    shapes,
    trips,
    tripsById,
    tripsByVehicleId,
  };
}

function isServiceActive(
  calendars: Map<string, GtfsCalendarRule>,
  serviceId: string,
  dateYmd: string,
  dayIndex: number
): boolean {
  const rule = calendars.get(serviceId);
  if (!rule) return true; // If calendar.txt omits rule, assume active daily
  if (dateYmd < rule.startDate || dateYmd > rule.endDate) return false;
  return (rule.daysMask & (1 << dayIndex)) !== 0;
}

/**
 * Tier 2 Schedule-Estimated engine (TrainRadar-style):
 * Computes real-time positions from GTFS trips/stop_times/shapes using current IST time,
 * interpolating along the real road shape between prevStop and nextStop.
 */
export function computeActiveGtfsVehicles(
  dataset: GtfsFeedDataset,
  nowMs = Date.now(),
  bbox?: { minLat: number; maxLat: number; minLng: number; maxLng: number }
): ComputedGtfsVehicle[] {
  const ist = getIstNowParts(nowMs);
  const out: ComputedGtfsVehicle[] = [];

  for (let i = 0; i < dataset.trips.length; i++) {
    const trip = dataset.trips[i];

    // Check today's IST schedule window, plus yesterday's overnight trips (>24:00:00)
    let activeSec = -1;
    if (
      trip.startSec <= ist.secondsSinceMidnight &&
      trip.endSec >= ist.secondsSinceMidnight &&
      isServiceActive(dataset.calendars, trip.serviceId, ist.dateYmd, ist.dayIndex)
    ) {
      activeSec = ist.secondsSinceMidnight;
    } else if (trip.endSec >= 86400) {
      const overnightSec = ist.secondsSinceMidnight + 86400;
      if (
        trip.startSec <= overnightSec &&
        trip.endSec >= overnightSec &&
        isServiceActive(dataset.calendars, trip.serviceId, ist.prevDateYmd, ist.prevDayIndex)
      ) {
        activeSec = overnightSec;
      }
    }
    if (activeSec < 0) continue;

    // Cheap bbox reject before interpolation
    if (
      bbox &&
      (trip.maxLat < bbox.minLat - 0.1 ||
        trip.minLat > bbox.maxLat + 0.1 ||
        trip.maxLng < bbox.minLng - 0.1 ||
        trip.minLng > bbox.maxLng + 0.1)
    ) {
      continue;
    }

    // Locate prevStop / nextStop bracket
    const nStops = trip.stopIds.length;
    let prevIdx = 0;
    let nextIdx = nStops - 1;
    let atStop = false;
    for (let j = 0; j < nStops - 1; j++) {
      if (activeSec >= trip.arrSecs[j] && activeSec <= trip.depSecs[j]) {
        prevIdx = j;
        nextIdx = j + 1;
        atStop = true;
        break;
      }
      if (activeSec > trip.depSecs[j] && activeSec < trip.arrSecs[j + 1]) {
        prevIdx = j;
        nextIdx = j + 1;
        break;
      }
    }

    const prevStop = dataset.stops.get(trip.stopIds[prevIdx]);
    const nextStop = dataset.stops.get(trip.stopIds[nextIdx]);
    const originStop = dataset.stops.get(trip.stopIds[0]);
    const destStop = dataset.stops.get(trip.stopIds[nStops - 1]);
    if (!prevStop || !nextStop || !originStop || !destStop) continue;

    const segStartSec = trip.depSecs[prevIdx];
    const segEndSec = trip.arrSecs[nextIdx];
    const segDurationSec = Math.max(1, segEndSec - segStartSec);
    const frac = atStop ? 0 : Math.max(0, Math.min(1, (activeSec - segStartSec) / segDurationSec));

    const shape = trip.shapeId ? dataset.shapes.get(trip.shapeId) : undefined;
    let lat: number;
    let lng: number;
    let headingDeg: number;
    let segDistKm: number;

    if (shape && shape.totalKm > 0) {
      const km0 = trip.stopKms[prevIdx];
      const km1 = trip.stopKms[nextIdx];
      segDistKm = Math.max(0, km1 - km0);
      const targetKm = km0 + segDistKm * frac;
      const interp = interpolateShapeAtKm(shape, targetKm);
      lat = interp.lat;
      lng = interp.lng;
      headingDeg = interp.headingDeg;
    } else {
      segDistKm = haversineKm({ lat: prevStop.lat, lng: prevStop.lng }, { lat: nextStop.lat, lng: nextStop.lng });
      lat = prevStop.lat + (nextStop.lat - prevStop.lat) * frac;
      lng = prevStop.lng + (nextStop.lng - prevStop.lng) * frac;
      headingDeg = bearingDeg({ lat: prevStop.lat, lng: prevStop.lng }, { lat: nextStop.lat, lng: nextStop.lng });
    }

    if (bbox && (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng)) {
      continue;
    }

    const speedKmh = atStop
      ? 0
      : Math.max(18, Math.min(92, Math.round((segDistKm / (segDurationSec / 3600)) || 45)));

    const route = dataset.routes.get(trip.routeId);
    const routeCode = route?.shortName || trip.routeId.slice(0, 10);
    const labelToken = routeCode.length <= 14 ? routeCode : trip.tripId.slice(-8);

    out.push({
      id: trip.vehicleId,
      serviceKind: dataset.serviceKind,
      serviceNumber: `${dataset.operatorCode} ${labelToken}`.slice(0, 26),
      routeNumber: routeCode.length <= 10 ? routeCode : undefined,
      rawRouteId: trip.routeId,
      tripId: trip.tripId,
      ...(trip.shapeId ? { shapeId: trip.shapeId } : {}),
      vehicleLabel: labelToken,
      originName: originStop.name,
      destinationName: destStop.name,
      prevStopName: prevStop.name,
      nextStopName: nextStop.name,
      scheduleStatus: atStop ? 'at_stop' : 'en_route',
      stopsCount: nStops,
      operatorCode: dataset.operatorCode,
      operatorName: dataset.operatorName,
      busClass: route?.busClass || `${dataset.operatorCode} Scheduled`,
      corridorId: `gtfs-${dataset.feedId}-${trip.routeId}`,
      corridorLabel: `${originStop.name} → ${destStop.name}`,
      highway: dataset.highwayLabel,
      region: dataset.region,
      ...(dataset.cityId ? { cityId: dataset.cityId } : {}),
      ...(dataset.cityName ? { cityName: dataset.cityName } : {}),
      lat,
      lng,
      speedKmh,
      headingDeg,
      timestamp: nowMs,
      sourceFeed: dataset.feedId,
      tier: 'schedule_estimated',
    });
  }

  return out;
}

export function getGtfsTripRouteInfo(
  dataset: GtfsFeedDataset,
  tripOrVehicleId: string
): LiveRouteInfoResponse | null {
  const trip = dataset.tripsByVehicleId.get(tripOrVehicleId) ?? dataset.tripsById.get(tripOrVehicleId);
  if (!trip) return null;
  const route = dataset.routes.get(trip.routeId);
  const startSec = trip.depSecs[0];
  const stops: LiveRouteStop[] = [];
  for (let i = 0; i < trip.stopIds.length; i++) {
    const s = dataset.stops.get(trip.stopIds[i]);
    if (!s) continue;
    stops.push({
      id: s.id,
      name: s.name,
      lat: s.lat,
      lon: s.lng,
      minFromStart: Math.max(0, Math.round((trip.arrSecs[i] - startSec) / 60)),
    });
  }
  if (stops.length < 2) return null;

  const shape = trip.shapeId ? dataset.shapes.get(trip.shapeId) : undefined;
  let shapePoints: [number, number][] | undefined;
  if (shape && shape.cumKm.length >= 2) {
    shapePoints = [];
    for (let i = 0; i < shape.cumKm.length; i++) {
      shapePoints.push([
        Math.round(shape.coords[i * 2] * 10_000) / 10_000,
        Math.round(shape.coords[i * 2 + 1] * 10_000) / 10_000,
      ]);
    }
  }

  return {
    available: true,
    route: route?.shortName || trip.routeId,
    originName: stops[0].name,
    destinationName: stops[stops.length - 1].name,
    stopsCount: stops.length,
    runMin: Math.max(1, Math.round((trip.endSec - startSec) / 60)),
    firstTime: formatSecToClock(startSec),
    lastTime: formatSecToClock(trip.endSec),
    stops,
    ...(shapePoints ? { shapePoints } : {}),
  };
}

export interface ExtractedGtfsTrack {
  id: string;
  feedId: string;
  points: [number, number][];
}

/**
 * Extracts a compact, spatially-diverse set of real GTFS road shapes (longest highway
 * corridors first) for rendering the subtle background network overlay without clutter.
 */
export function getGtfsNetworkTracks(
  dataset: GtfsFeedDataset,
  maxShapes = 26,
  maxPointsPerShape = 30
): ExtractedGtfsTrack[] {
  const candidates: Array<{ shapeId: string; shape: GtfsCompactShape; bucket: string }> = [];
  for (const [shapeId, shape] of dataset.shapes.entries()) {
    if (shape.cumKm.length < 3 || shape.totalKm < 25) continue;
    const lat0 = shape.coords[0];
    const lng0 = shape.coords[1];
    const n = shape.cumKm.length;
    const lat1 = shape.coords[(n - 1) * 2];
    const lng1 = shape.coords[(n - 1) * 2 + 1];
    // Canonical undirected origin-destination bucket (0.25 deg grid) so duplicate return trips collapse
    const a = `${Math.round(lat0 * 4)}:${Math.round(lng0 * 4)}`;
    const b = `${Math.round(lat1 * 4)}:${Math.round(lng1 * 4)}`;
    const bucket = a < b ? `${a}|${b}` : `${b}|${a}`;
    candidates.push({ shapeId, shape, bucket });
  }

  candidates.sort((x, y) => y.shape.totalKm - x.shape.totalKm);

  const seenBuckets = new Set<string>();
  const tracks: ExtractedGtfsTrack[] = [];

  for (const item of candidates) {
    if (tracks.length >= maxShapes) break;
    if (seenBuckets.has(item.bucket)) continue;
    seenBuckets.add(item.bucket);

    const n = item.shape.cumKm.length;
    const pts: [number, number][] = [];
    if (n <= maxPointsPerShape) {
      for (let i = 0; i < n; i++) {
        pts.push([
          Math.round(item.shape.coords[i * 2] * 1000) / 1000,
          Math.round(item.shape.coords[i * 2 + 1] * 1000) / 1000,
        ]);
      }
    } else {
      const step = (n - 1) / (maxPointsPerShape - 1);
      for (let i = 0; i < maxPointsPerShape; i++) {
        const idx = Math.min(n - 1, Math.round(i * step));
        pts.push([
          Math.round(item.shape.coords[idx * 2] * 1000) / 1000,
          Math.round(item.shape.coords[idx * 2 + 1] * 1000) / 1000,
        ]);
      }
    }
    tracks.push({
      id: `${dataset.feedId}-${item.shapeId}`,
      feedId: dataset.feedId,
      points: pts,
    });
  }

  return tracks;
}


/** Unzips allowed GTFS .txt entries strictly in memory (zip-slip & byte-limit guarded). */
export function loadGtfsFeedFromZipBytes(
  config: ScheduleFeedConfig,
  zipBytes: Uint8Array
): GtfsFeedDataset {
  const unzipped = unzipSync(zipBytes, {
    filter(file) {
      if (file.name.includes('..') || file.name.startsWith('/') || file.name.includes('\\')) {
        return false;
      }
      const segments = file.name.split('/');
      if (segments.length > 2) return false;
      const base = path.posix.basename(file.name);
      if (!ALLOWED_GTFS_ENTRY_NAMES.has(base)) return false;
      if (typeof file.originalSize === 'number' && file.originalSize > MAX_UNCOMPRESSED_FILE_BYTES) {
        return false;
      }
      return true;
    },
  });

  const normalized: Record<string, Uint8Array> = {};
  for (const [entryName, data] of Object.entries(unzipped)) {
    if (data.byteLength > MAX_UNCOMPRESSED_FILE_BYTES) continue;
    const base = path.posix.basename(entryName);
    if (ALLOWED_GTFS_ENTRY_NAMES.has(base)) {
      normalized[base] = data;
    }
  }
  return parseGtfsFilesToDataset(config, normalized);
}

export async function loadAndCacheGtfsFeed(
  config: ScheduleFeedConfig,
  catalog: IndiaGtfsCatalog | null
): Promise<GtfsFeedDataset | null> {
  const safeId = config.id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return null;

  fs.mkdirSync(GTFS_DISK_CACHE_DIR, { recursive: true });
  const cachePath = path.resolve(GTFS_DISK_CACHE_DIR, `${safeId}.zip`);
  if (!cachePath.startsWith(GTFS_DISK_CACHE_DIR + path.sep)) return null;

  let zipBytes: Uint8Array | null = null;
  try {
    if (fs.existsSync(cachePath)) {
      const stat = fs.statSync(cachePath);
      if (Date.now() - stat.mtimeMs < GTFS_CACHE_TTL_MS && stat.size > 100 && stat.size <= config.maxZipBytes) {
        zipBytes = new Uint8Array(fs.readFileSync(cachePath));
      }
    }
  } catch {
    zipBytes = null;
  }

  if (!zipBytes) {
    const zipUrl = resolveCatalogZipUrl(config, catalog);
    if (!zipUrl || !isAllowedGtfsUrl(zipUrl)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(zipUrl, {
        headers: { 'User-Agent': 'BusRadarIndia/1.0' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      if (res.url && !isAllowedGtfsUrl(res.url)) return null;
      const contentLen = Number(res.headers.get('content-length') || 0);
      if (contentLen > config.maxZipBytes) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength > config.maxZipBytes || arr.byteLength < 100) return null;
      zipBytes = new Uint8Array(arr);
      try {
        fs.writeFileSync(cachePath, zipBytes);
      } catch {
        // Disk cache write optional
      }
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    return loadGtfsFeedFromZipBytes(config, zipBytes);
  } catch {
    return null;
  }
}
