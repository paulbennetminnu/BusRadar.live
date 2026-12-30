import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  INDIA_GTFS_CATALOG_URLS,
  type IndiaGtfsCatalog,
  type ScheduleFeedConfig,
  isAllowedGtfsUrl,
  resolveConfiguredScheduleFeeds,
} from './src/utils/gtfsCatalog.ts';
import {
  type GtfsFeedDataset,
  computeActiveGtfsVehicles,
  getGtfsNetworkTracks,
  getGtfsTripRouteInfo,
  loadAndCacheGtfsFeed,
} from './src/utils/gtfsScheduleEngine.ts';
import {
  getRazorpayCredentials,
  inrToPaise,
  isValidRazorpayOrderId,
  isValidRazorpayPaymentId,
  verifyRazorpaySignature,
} from './src/utils/razorpayServer.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// ── Shared Live State (in-memory, bounded TTLs) ────────────────────────────
const CHECKIN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const FEED_CACHE_MS = 25 * 1000; // 25 seconds
const FEED_FETCH_TIMEOUT_MS = 10_000;
const BASE_BID_INR = 500;
const CITY_BASE_BID_INR = 100;
const BID_INCREMENT_INR = 500;
const MAX_BID_INR = 1_000_000;

interface StoredCheckIn {
  count: number;
  lastReportedAt: number;
  lat?: number;
  lng?: number;
  speedKmh?: number;
  headingDeg?: number;
}

const ADS_UPLOAD_DIR = path.join(os.tmpdir(), 'busradar-ads');
const MAX_AD_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_STORED_AD_VIDEOS = 30;
const LOCAL_AD_VIDEO_RE = /^\/api\/ads\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4)$/i;
const AD_VIDEO_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$/i;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

interface StoredSponsor {
  brandName: string;
  tagline: string;
  color: string;
  appliedAt: number;
  bidAmount: number;
  domain: string;
  websiteUrl: string;
  adVideoUrl?: string;
  bidCount: number;
  previousBrand?: string;
  paymentId?: string;
}

interface BidHistoryEvent {
  id: string;
  busIds: string[];
  primaryBusId: string;
  brandName: string;
  domain?: string;
  adVideoUrl?: string;
  previousBrand?: string;
  color: string;
  tagline: string;
  bidAmount: number;
  timestamp: number;
  action: 'claim' | 'outbid';
  paymentId?: string;
}

interface PendingRazorpayOrder {
  orderId: string;
  targetBusIds: string[];
  brandName: string;
  tagline: string;
  color: string;
  bidAmount: number;
  amountPaise: number;
  domain: string;
  websiteUrl: string;
  adVideoUrl?: string;
  createdAt: number;
  consumed: boolean;
  appliedResult?: {
    appliedCount: number;
    sponsor: StoredSponsor;
    event: BidHistoryEvent;
    action: 'claim' | 'outbid';
    paymentId: string;
  };
}

const PENDING_ORDER_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_ORDERS = 500;
const pendingRazorpayOrders = new Map<string, PendingRazorpayOrder>();

function prunePendingOrders(now = Date.now()) {
  for (const [id, order] of pendingRazorpayOrders.entries()) {
    if (now - order.createdAt > PENDING_ORDER_TTL_MS) {
      pendingRazorpayOrders.delete(id);
    }
  }
  while (pendingRazorpayOrders.size >= MAX_PENDING_ORDERS) {
    const oldestKey = pendingRazorpayOrders.keys().next().value;
    if (!oldestKey) break;
    pendingRazorpayOrders.delete(oldestKey);
  }
}

function sanitizeSafeDomainAndUrl(raw: unknown): { domain: string; websiteUrl: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 180) return null;
  try {
    const candidate =
      trimmed.startsWith('https://') || trimmed.startsWith('http://')
        ? trimmed
        : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Always normalize stored landing URL to HTTPS
    parsed.protocol = 'https:';
    const host = parsed.hostname.toLowerCase();
    if (!DOMAIN_LABEL_RE.test(host) || net.isIP(host)) return null;
    if (!isSafeExternalHttpsUrl(parsed.toString())) return null;
    const displayDomain = host.replace(/^www\./, '');
    return {
      domain: displayDomain.slice(0, 80),
      websiteUrl: parsed.toString().slice(0, 180),
    };
  } catch {
    return null;
  }
}

function sanitizeSafeVideoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const localMatch = LOCAL_AD_VIDEO_RE.exec(trimmed);
  if (localMatch) {
    const target = path.join(ADS_UPLOAD_DIR, localMatch[1]);
    return fs.existsSync(target) ? trimmed : undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    if (!isSafeExternalHttpsUrl(parsed.toString())) return undefined;
    if (!/\.mp4$/i.test(parsed.pathname)) return undefined;
    return parsed.toString().slice(0, 300);
  } catch {
    return undefined;
  }
}

type Region = 'North' | 'South' | 'East' | 'West' | 'Central' | 'Northeast';

interface LiveVehicle {
  id: string;
  serviceKind: 'city' | 'intercity';
  serviceNumber: string;
  routeNumber?: string;
  rawRouteId?: string;
  tripId?: string;
  shapeId?: string;
  vehicleLabel?: string;
  originName?: string;
  destinationName?: string;
  prevStopName?: string;
  nextStopName?: string;
  scheduleStatus?: 'en_route' | 'at_stop';
  tier: 'live_gps' | 'schedule_estimated';
  stopsCount?: number;
  depot?: string;
  operatorCode: string;
  operatorName: string;
  busClass: string;
  cityId?: string;
  cityName?: string;
  corridorId: string;
  corridorLabel: string;
  highway: string;
  region: Region;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  timestamp: number;
  sourceFeed: string;
}

interface VehicleInfoEntry {
  service?: string;
  depot?: string;
  route?: string;
  status?: string;
  trip?: string;
  plate?: string;
  ac?: boolean;
  electric?: boolean;
}

interface CachedRouteStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  minFromStart: number;
}

interface CachedRouteDirection {
  towards: string;
  originName: string;
  destinationName: string;
  stopsCount: number;
  runMin?: number;
  firstTime?: string;
  lastTime?: string;
  stops: CachedRouteStop[];
}

interface CachedRouteRecord {
  available: boolean;
  route: string;
  fetchedAt: number;
  directions: CachedRouteDirection[];
}

const FEED_TO_RECLAIM_SYSTEM: Record<string, string> = {
  apsrtc: 'apsrtc',
  tgsrtc: 'tgsrtc',
  delhi: 'delhi',
  bengaluru: 'bmtc',
  mtc: 'mtc',
  mapsv2: 'mtc',
  mumbai: 'mumbai',
  amts: 'amts',
  tricity: 'tricity',
  osrtc: 'osrtc',
  hr: 'hr',
};

const PARTIAL_UPSTREAM_FEEDS = new Set(['osrtc', 'hr', 'tgsrtc']);

function isKnownUnresolvableRoute(feedId: string, routeId: string): boolean {
  if (!routeId) return true;
  if (feedId === 'gurugram') return true;
  if (feedId === 'tgsrtc' && /^tgc-/i.test(routeId)) return true;
  return false;
}

function isRouteNegativeCached(feedId: string, routeId?: string): boolean {
  if (!routeId) return true;
  if (isKnownUnresolvableRoute(feedId, routeId)) return true;
  const cached = routeInfoCache.get(getRouteCacheKey(feedId, routeId));
  return Boolean(cached && !cached.available && Date.now() - cached.fetchedAt < ROUTE_MISS_TTL_MS);
}

function isRoutePositiveCached(feedId: string, routeId?: string): boolean {
  if (!routeId) return false;
  const cached = routeInfoCache.get(getRouteCacheKey(feedId, routeId));
  return Boolean(cached && cached.available && cached.directions.length > 0);
}

const ROUTE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ROUTE_MISS_TTL_MS = 20 * 60 * 1000;
const MAX_ROUTE_CACHE = 2000;
const routeInfoCache = new Map<string, CachedRouteRecord>();
const vehiclesInfoCache = new Map<string, { fetchedAt: number; v: Record<string, VehicleInfoEntry> }>();

function getRouteCacheKey(feedId: string, routeId: string): string {
  return `${feedId}:${routeId.trim().toLowerCase()}`;
}

function buildRouteCandidates(feedId: string, rawRouteId: string): string[] {
  const trimmed = rawRouteId.trim();
  if (!trimmed) return [];
  const out = new Set<string>();
  if (feedId === 'apsrtc') {
    const first = trimmed.split('-')[0].trim();
    if (first && /^[a-z0-9]{1,8}$/i.test(first)) out.add(first.toUpperCase());
  }
  out.add(trimmed);
  if (feedId === 'osrtc' && /[UD]$/i.test(trimmed)) {
    const flipped = trimmed.slice(0, -1) + (trimmed.toUpperCase().endsWith('U') ? 'D' : 'U');
    out.add(flipped);
  }
  if (feedId === 'mumbai') {
    const stripped = trimmed.replace(/^BEST_/i, '').trim();
    if (stripped) out.add(stripped);
  }
  if (feedId === 'tricity' && /^r\d+/i.test(trimmed)) {
    out.add(trimmed.slice(1));
  }
  if (feedId === 'amts' && !trimmed.includes('-')) {
    out.add(`${trimmed}-D`);
    out.add(`${trimmed}-U`);
  }
  return Array.from(out);
}

function pickBestDirection(
  directions: CachedRouteDirection[],
  lat?: number,
  lng?: number
): CachedRouteDirection | null {
  if (directions.length === 0) return null;
  if (directions.length === 1) return directions[0];
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return [...directions].sort((a, b) => b.stopsCount - a.stopsCount)[0];
  }
  let best = directions[0];
  let bestDist = Infinity;
  for (const dir of directions) {
    for (const s of dir.stops) {
      const dLat = s.lat - lat;
      const dLng = s.lon - lng;
      const d2 = dLat * dLat + dLng * dLng;
      if (d2 < bestDist) {
        bestDist = d2;
        best = dir;
      }
    }
  }
  return best;
}

async function fetchVehiclesInfoMap(feedId: string): Promise<Record<string, VehicleInfoEntry>> {
  const existing = vehiclesInfoCache.get(feedId);
  if (existing && Date.now() - existing.fetchedAt < FEED_CACHE_MS) {
    return existing.v;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://maps.reclaim.city/${feedId}/rt/vehicles_info.json`, {
      signal: controller.signal,
    });
    if (!res.ok) return existing?.v ?? {};
    const data = (await res.json()) as { v?: Record<string, VehicleInfoEntry> };
    const v = data?.v && typeof data.v === 'object' ? data.v : {};
    vehiclesInfoCache.set(feedId, { fetchedAt: Date.now(), v });
    return v;
  } catch {
    return existing?.v ?? {};
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAndCacheRouteInfo(
  feedId: string,
  rawRouteId: string
): Promise<CachedRouteRecord> {
  const key = getRouteCacheKey(feedId, rawRouteId);
  const existing = routeInfoCache.get(key);
  if (existing) {
    const ttl = existing.available ? ROUTE_CACHE_TTL_MS : ROUTE_MISS_TTL_MS;
    if (Date.now() - existing.fetchedAt < ttl) return existing;
  }

  const systemId = FEED_TO_RECLAIM_SYSTEM[feedId];
  if (!systemId) {
    const miss: CachedRouteRecord = {
      available: false,
      route: rawRouteId,
      fetchedAt: Date.now(),
      directions: [],
    };
    routeInfoCache.set(key, miss);
    return miss;
  }

  const candidates = buildRouteCandidates(feedId, rawRouteId);
  for (const cand of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const url = `https://api.reclaim.city/transit/v1/route?system=${encodeURIComponent(systemId)}&route=${encodeURIComponent(cand)}&limit_stops=60`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        route?: string;
        directions?: Array<{
          towards?: string;
          run_min?: number;
          first?: string;
          last?: string;
          stops_count?: number;
          stops?: Array<{ id?: string; name?: string; lat?: number; lon?: number; min_from_start?: number }>;
        }>;
      };
      const rawDirs = Array.isArray(json.directions) ? json.directions : [];
      const directions: CachedRouteDirection[] = rawDirs
        .map((d): CachedRouteDirection | null => {
          const stops: CachedRouteStop[] = (Array.isArray(d.stops) ? d.stops : [])
            .filter(
              (s): s is { id?: string; name: string; lat: number; lon: number; min_from_start?: number } =>
                typeof s?.name === 'string' &&
                typeof s?.lat === 'number' &&
                typeof s?.lon === 'number'
            )
            .map((s, idx) => ({
              id: String(s.id ?? `${cand}-${idx}`),
              name: s.name.trim(),
              lat: s.lat,
              lon: s.lon,
              minFromStart: typeof s.min_from_start === 'number' ? s.min_from_start : 0,
            }));
          if (stops.length < 2) return null;
          return {
            towards: String(d.towards || stops[stops.length - 1].name),
            originName: stops[0].name,
            destinationName: stops[stops.length - 1].name,
            stopsCount: typeof d.stops_count === 'number' ? d.stops_count : stops.length,
            runMin: typeof d.run_min === 'number' ? d.run_min : undefined,
            firstTime: typeof d.first === 'string' ? d.first : undefined,
            lastTime: typeof d.last === 'string' ? d.last : undefined,
            stops,
          };
        })
        .filter((d): d is CachedRouteDirection => d !== null);

      if (directions.length > 0) {
        const record: CachedRouteRecord = {
          available: true,
          route: String(json.route || cand),
          fetchedAt: Date.now(),
          directions,
        };
        if (routeInfoCache.size >= MAX_ROUTE_CACHE) {
          const oldestKey = routeInfoCache.keys().next().value;
          if (oldestKey) routeInfoCache.delete(oldestKey);
        }
        routeInfoCache.set(key, record);
        return record;
      }
    } catch {
      // Try next candidate
    } finally {
      clearTimeout(timer);
    }
  }

  const miss: CachedRouteRecord = {
    available: false,
    route: rawRouteId,
    fetchedAt: Date.now(),
    directions: [],
  };
  routeInfoCache.set(key, miss);
  return miss;
}

function enrichLiveVehicleFromCache(v: LiveVehicle): LiveVehicle {
  if (!v.rawRouteId) return v;
  const cached = routeInfoCache.get(getRouteCacheKey(v.sourceFeed, v.rawRouteId));
  if (!cached || !cached.available || cached.directions.length === 0) return v;
  const dir = pickBestDirection(cached.directions, v.lat, v.lng);
  if (!dir) return v;
  const cleanRouteNum =
    cached.route && cached.route.length <= 10 && /\d/.test(cached.route)
      ? cached.route.toUpperCase()
      : v.routeNumber;
  return {
    ...v,
    routeNumber: cleanRouteNum ?? v.routeNumber,
    originName: dir.originName,
    destinationName: dir.destinationName,
    stopsCount: dir.stopsCount,
    corridorLabel: `${dir.originName} → ${dir.destinationName}`,
  };
}

let routeWarmupRunning = false;
function scheduleBackgroundRouteWarmup(vehicles: LiveVehicle[]): void {
  if (routeWarmupRunning) return;
  // Group uncached routes by feed so warmup interleaves round-robin across every city/state
  const byFeed = new Map<string, Array<{ feedId: string; routeId: string }>>();
  const seen = new Set<string>();
  for (const v of vehicles) {
    if (!v.rawRouteId || !FEED_TO_RECLAIM_SYSTEM[v.sourceFeed]) continue;
    if (isKnownUnresolvableRoute(v.sourceFeed, v.rawRouteId)) continue;
    const key = getRouteCacheKey(v.sourceFeed, v.rawRouteId);
    if (seen.has(key) || routeInfoCache.has(key)) continue;
    seen.add(key);
    let list = byFeed.get(v.sourceFeed);
    if (!list) {
      list = [];
      byFeed.set(v.sourceFeed, list);
    }
    list.push({ feedId: v.sourceFeed, routeId: v.rawRouteId });
  }

  const todo: Array<{ feedId: string; routeId: string }> = [];
  const queues = Array.from(byFeed.values());
  let round = 0;
  while (todo.length < 120) {
    let added = false;
    for (const q of queues) {
      if (round < q.length) {
        todo.push(q[round]);
        added = true;
        if (todo.length >= 120) break;
      }
    }
    if (!added) break;
    round++;
  }
  if (todo.length === 0) return;

  routeWarmupRunning = true;
  void (async () => {
    try {
      let processed = 0;
      for (const item of todo) {
        await fetchAndCacheRouteInfo(item.feedId, item.routeId);
        processed++;
        if (processed % 10 === 0) {
          cachedNationalSample = cachedNationalSample
            .filter((v) => sponsorships.has(v.id) || !isRouteNegativeCached(v.sourceFeed, v.rawRouteId))
            .map(enrichLiveVehicleFromCache);
        }
        // Gentle spacing (~550ms ≈ 109 req/min) to stay safely under reclaim.city's 120 req/min limit
        await new Promise((resolve) => setTimeout(resolve, 550));
      }
      // Rebuild national sample & prune any newly discovered unresolvable routes
      const nextSample: LiveVehicle[] = [];
      for (const cfg of PUBLIC_GTFS_FEEDS) {
        const list = liveByFeed.get(cfg.id);
        if (!list || list.length === 0) continue;
        nextSample.push(...pickSample(list, cfg.sampleLimit).map(enrichLiveVehicleFromCache));
      }
      if (nextSample.length > 0) {
        cachedNationalSample = nextSample;
      }
    } finally {
      routeWarmupRunning = false;
    }
  })();
}

interface FeedStatusItem {
  id: string;
  label: string;
  region: string;
  tier?: 'live_gps' | 'schedule_estimated' | 'rider_confirmed';
  configured: boolean;
  connected: boolean;
  vehicleCount: number;
  movingCount?: number;
  lastUpdatedAt: number | null;
  error?: string;
}

interface PublicGtfsFeedConfig {
  id: string;
  url: string;
  operatorCode: string;
  operatorName: string;
  serviceKind: 'city' | 'intercity';
  cityId?: string;
  cityName?: string;
  corridorId: string;
  corridorLabel: string;
  highway: string;
  region: Region;
  /** Number of vehicles included in zoomed-out All-India sample */
  sampleLimit: number;
  /** Optional bounding boxes to classify statewide vehicles into city networks */
  cityZones?: Array<{
    cityId: string;
    cityName: string;
    south: number;
    west: number;
    north: number;
    east: number;
  }>;
}

// 11 real, unauthenticated live GTFS-Realtime feeds covering ~31,000+ Indian buses
const PUBLIC_GTFS_FEEDS: PublicGtfsFeedConfig[] = [
  {
    id: 'apsrtc',
    url: 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.pb',
    operatorCode: 'APSRTC',
    operatorName: 'APSRTC Live GPS',
    serviceKind: 'intercity',
    corridorId: 'apsrtc-live',
    corridorLabel: 'Andhra Pradesh Statewide Network',
    highway: 'AP Highways & City',
    region: 'South',
    sampleLimit: 48,
    cityZones: [
      { cityId: 'vijayawada', cityName: 'Vijayawada', south: 16.45, west: 80.52, north: 16.6, east: 80.82 },
    ],
  },
  {
    id: 'tgsrtc',
    url: 'https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.pb',
    operatorCode: 'TGSRTC',
    operatorName: 'TGSRTC Live GPS',
    serviceKind: 'intercity',
    corridorId: 'tgsrtc-live',
    corridorLabel: 'Telangana Statewide Network',
    highway: 'TG Highways & City',
    region: 'South',
    sampleLimit: 48,
    cityZones: [
      { cityId: 'hyderabad', cityName: 'Hyderabad', south: 17.24, west: 78.24, north: 17.56, east: 78.62 },
    ],
  },
  {
    id: 'delhi',
    url: 'https://maps.reclaim.city/delhi/rt/vehicle_positions.pb',
    operatorCode: 'DTC',
    operatorName: 'Delhi DTC / Cluster',
    serviceKind: 'city',
    cityId: 'delhi',
    cityName: 'Delhi',
    corridorId: 'delhi-live',
    corridorLabel: 'Delhi Live City Network',
    highway: 'Delhi NCR',
    region: 'North',
    sampleLimit: 36,
  },
  {
    id: 'bengaluru',
    url: 'https://maps.reclaim.city/bengaluru/rt/vehicle_positions.pb',
    operatorCode: 'BMTC',
    operatorName: 'Bengaluru BMTC',
    serviceKind: 'city',
    cityId: 'bengaluru',
    cityName: 'Bengaluru',
    corridorId: 'bmtc-live',
    corridorLabel: 'Bengaluru Live City Network',
    highway: 'Bengaluru City',
    region: 'South',
    sampleLimit: 36,
  },
  {
    id: 'mtc',
    url: 'https://maps.reclaim.city/mapsv2/rt/vehicle_positions.pb',
    operatorCode: 'MTC',
    operatorName: 'Chennai MTC',
    serviceKind: 'city',
    cityId: 'chennai',
    cityName: 'Chennai',
    corridorId: 'mtc-live',
    corridorLabel: 'Chennai Live City Network',
    highway: 'Chennai City',
    region: 'South',
    sampleLimit: 32,
  },
  {
    id: 'mumbai',
    url: 'https://maps.reclaim.city/mumbai/rt/vehicle_positions.pb',
    operatorCode: 'BEST',
    operatorName: 'Mumbai BEST / Region',
    serviceKind: 'city',
    cityId: 'mumbai',
    cityName: 'Mumbai',
    corridorId: 'mumbai-live',
    corridorLabel: 'Mumbai Live Region Network',
    highway: 'Mumbai MMR',
    region: 'West',
    sampleLimit: 32,
  },
  {
    id: 'amts',
    url: 'https://maps.reclaim.city/amts/rt/vehicle_positions.pb',
    operatorCode: 'AMTS',
    operatorName: 'Ahmedabad AMTS / BRTS',
    serviceKind: 'city',
    cityId: 'ahmedabad',
    cityName: 'Ahmedabad',
    corridorId: 'amts-live',
    corridorLabel: 'Ahmedabad Live City Network',
    highway: 'Ahmedabad / Gandhinagar',
    region: 'West',
    sampleLimit: 24,
  },
  {
    id: 'tricity',
    url: 'https://maps.reclaim.city/tricity/rt/vehicle_positions.pb',
    operatorCode: 'CTU',
    operatorName: 'Chandigarh CTU Tricity',
    serviceKind: 'city',
    cityId: 'chandigarh',
    cityName: 'Chandigarh',
    corridorId: 'ctu-live',
    corridorLabel: 'Chandigarh Tricity Network',
    highway: 'Chandigarh / Mohali',
    region: 'North',
    sampleLimit: 18,
  },
  {
    id: 'osrtc',
    url: 'https://maps.reclaim.city/osrtc/rt/vehicle_positions.pb',
    operatorCode: 'OSRTC',
    operatorName: 'Odisha OSRTC',
    serviceKind: 'intercity',
    corridorId: 'osrtc-live',
    corridorLabel: 'Odisha Statewide Network',
    highway: 'Odisha Highways',
    region: 'East',
    sampleLimit: 30,
    cityZones: [
      { cityId: 'bhubaneswar', cityName: 'Bhubaneswar', south: 20.19, west: 85.72, north: 20.38, east: 85.92 },
    ],
  },
  {
    id: 'hr',
    url: 'https://maps.reclaim.city/hr/rt/vehicle_positions.pb',
    operatorCode: 'HR',
    operatorName: 'Haryana Roadways',
    serviceKind: 'intercity',
    corridorId: 'hr-live',
    corridorLabel: 'Haryana Statewide Network',
    highway: 'Haryana Highways',
    region: 'North',
    sampleLimit: 26,
  },
  {
    id: 'gurugram',
    url: 'https://maps.reclaim.city/gurugram/rt/vehicle_positions.pb',
    operatorCode: 'GMCBL',
    operatorName: 'Gurugram GMCBL',
    serviceKind: 'city',
    cityId: 'delhi',
    cityName: 'Delhi',
    corridorId: 'gurugram-live',
    corridorLabel: 'Gurugram City Network',
    highway: 'Gurugram NCR',
    region: 'North',
    sampleLimit: 14,
  },
];

const checkIns = new Map<string, StoredCheckIn>();
const sponsorships = new Map<string, StoredSponsor>();
const bidHistory: BidHistoryEvent[] = [];
const MAX_BID_HISTORY = 100;

// Simple per-IP rate limiter for write routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function isRateLimited(ip: string, maxPerMin = 25): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  if (bucket.count >= maxPerMin) return true;
  bucket.count++;
  return false;
}

// ── SSRF-safe URL validator for optional custom GTFS-RT URL ────────────────
function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host)) {
      if (
        host === '::1' ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        host.startsWith('0.')
      ) {
        return false;
      }
      const parts = host.split('.').map(Number);
      if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function titleCaseWord(word: string): string {
  if (!word) return '';
  if (word.length <= 3 && /^(bs|it|isbt|jbs|ap|tg|tn|dl|ka|mh|gj|od|hr|nh|ac)$/i.test(word)) {
    return word.toUpperCase();
  }
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}

const SERVICE_CLASS_SLUG_RE = /^(?:tgc-|gm-|bmtc:)|(?:lahari|super-luxury|seater|sleeper|pallevelugu|garuda|rajdhani|express|deluxe|volvo|ac-seater)/i;

function humanizeRouteId(raw: string, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/^(BMTC-API:|BEST_|DTC_)/i, '')
    .replace(/^[a-z]\d{3,}-/i, '')
    .replace(/-\d+$/, '')
    .trim();
  if (!cleaned) return fallback;
  if (SERVICE_CLASS_SLUG_RE.test(cleaned)) {
    return fallback;
  }
  if (cleaned.includes('-') && cleaned.length > 14) {
    const words = cleaned.split('-').filter(Boolean).map(titleCaseWord);
    return words.join(' ').slice(0, 56);
  }
  return cleaned.slice(0, 42);
}

function extractRouteNumber(feedId: string, rawRoute: string): string | undefined {
  if (!rawRoute) return undefined;
  const trimmed = rawRoute.trim();
  // Skip opaque hash/uuid route identifiers (e.g. BMTC:ce5f23347450, gm-gfHDGfWH)
  if (/^BMTC:/i.test(trimmed) || /^gm-[a-zA-Z0-9]{6,}$/i.test(trimmed)) return undefined;
  // Strip known feed prefixes
  let cleaned = trimmed
    .replace(/^(BMTC-API:|BEST_|DTC_)/i, '')
    .trim();
  if (feedId === 'tricity') {
    cleaned = cleaned.replace(/^r(?=\d)/i, '');
  }
  // If formatted like "vj22-kadapa-vijayawada" or "222-pnbs-gannavaram", take leading route token
  if (cleaned.includes('-')) {
    const first = cleaned.split('-')[0].trim();
    if (/^[a-zA-Z0-9]{1,6}$/.test(first) && /\d/.test(first)) {
      return first.toUpperCase();
    }
    return undefined;
  }
  // Direct short route numbers like "578", "500", "170CE", "20A", "5G", "222", "1316"
  if (/^[a-zA-Z0-9/]{1,8}$/.test(cleaned) && /\d/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  return undefined;
}

const CITY_SEARCH_ALIASES: Record<string, string> = {
  vja: 'vijayawada',
  bza: 'vijayawada',
  vizag: 'visakhapatnam',
  vskp: 'visakhapatnam',
  hyd: 'hyderabad',
  blr: 'bengaluru',
  bangalore: 'bengaluru',
  bom: 'mumbai',
  bombay: 'mumbai',
  del: 'delhi',
  maa: 'chennai',
  madras: 'chennai',
  pnq: 'pune',
  cok: 'kochi',
  cochin: 'kochi',
  ccu: 'kolkata',
  calcutta: 'kolkata',
  jai: 'jaipur',
  amd: 'ahmedabad',
  lko: 'lucknow',
  bbi: 'bhubaneswar',
  gau: 'guwahati',
  elr: 'eluru',
};

function normalizePlaceToken(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  return CITY_SEARCH_ALIASES[cleaned] ?? cleaned;
}

function parseServerOriginDest(rawQ: string): { origin: string; destination: string } | null {
  const parts = rawQ
    .replace(/\bfrom\b/gi, ' ')
    .split(/\s+(?:to|towards|toward|via)\s+|\s*(?:->|→|–|—|>)\s*|\s+-\s+/i)
    .map((p) => normalizePlaceToken(p))
    .filter((p) => p.length >= 2);
  if (parts.length === 2) {
    return { origin: parts[0], destination: parts[1] };
  }
  return null;
}

// ── Live GTFS-RT (Tier 1) + Static GTFS Schedule-Estimated (Tier 2) State ───
const CATALOG_REFRESH_MS = 12 * 60 * 60 * 1000;
const liveByFeed = new Map<string, LiveVehicle[]>();
const gtfsDatasets = new Map<string, GtfsFeedDataset>();
let gtfsCatalog: IndiaGtfsCatalog | null = null;
let configuredScheduleFeeds: ScheduleFeedConfig[] = resolveConfiguredScheduleFeeds(null);
let scheduleFeedStatuses: FeedStatusItem[] = [];
let scheduleLoadInFlight: Promise<void> | null = null;
let lastCatalogRefreshAt = 0;

let cachedAllVehicles: LiveVehicle[] = [];
let cachedNationalSample: LiveVehicle[] = [];
let cachedFeedStatuses: FeedStatusItem[] = [];
let cachedCityCounts: Record<string, number> = {};
let cachedServiceKindCounts: { intercity: number; city: number } = { intercity: 0, city: 0 };
let lastFeedRefreshAt = 0;
let refreshInFlight: Promise<void> | null = null;
let totalIndexedVehicles = 0;
let totalMovingVehicles = 0;

async function refreshIndiaGtfsCatalogAndSchedules(): Promise<void> {
  if (scheduleLoadInFlight) return scheduleLoadInFlight;
  scheduleLoadInFlight = (async () => {
    try {
      // 1. Fetch India_GTFS catalog feeds.json (allowlisted HTTPS only)
      for (const catalogUrl of INDIA_GTFS_CATALOG_URLS) {
        if (!isAllowedGtfsUrl(catalogUrl)) continue;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(catalogUrl, {
            headers: { 'User-Agent': 'BusRadarIndia/1.0' },
            signal: controller.signal,
          });
          if (!res.ok) continue;
          if (res.url && !isAllowedGtfsUrl(res.url)) continue;
          const parsed = (await res.json()) as IndiaGtfsCatalog;
          if (Array.isArray(parsed?.feeds) && parsed.feeds.length > 0) {
            gtfsCatalog = parsed;
            lastCatalogRefreshAt = Date.now();
            break;
          }
        } catch {
          // Try next mirror URL
        } finally {
          clearTimeout(timer);
        }
      }

      // 2. Resolve configured Tier 2 static GTFS feeds (defaults: KSRTC, GSRTC + GTFS_EXTRA_FEEDS)
      configuredScheduleFeeds = resolveConfiguredScheduleFeeds(gtfsCatalog);
      const nextStatuses: FeedStatusItem[] = [];

      for (const cfg of configuredScheduleFeeds) {
        try {
          const ds = await loadAndCacheGtfsFeed(cfg, gtfsCatalog);
          if (ds && ds.trips.length > 0) {
            gtfsDatasets.set(cfg.id, ds);
            const activeNow = computeActiveGtfsVehicles(ds, Date.now());
            nextStatuses.push({
              id: `gtfs-${cfg.id}`,
              label: `${cfg.operatorName} (GTFS Timetable)`,
              region: cfg.region,
              tier: 'schedule_estimated',
              configured: true,
              connected: true,
              vehicleCount: activeNow.length,
              movingCount: activeNow.filter((v) => v.speedKmh > 0).length,
              lastUpdatedAt: Date.now(),
            });
          } else {
            nextStatuses.push({
              id: `gtfs-${cfg.id}`,
              label: `${cfg.operatorName} (GTFS Timetable)`,
              region: cfg.region,
              tier: 'schedule_estimated',
              configured: true,
              connected: false,
              vehicleCount: 0,
              lastUpdatedAt: null,
              error: 'Timetable zip unavailable',
            });
          }
        } catch (err) {
          nextStatuses.push({
            id: `gtfs-${cfg.id}`,
            label: `${cfg.operatorName} (GTFS Timetable)`,
            region: cfg.region,
            tier: 'schedule_estimated',
            configured: true,
            connected: false,
            vehicleCount: 0,
            lastUpdatedAt: null,
            error: err instanceof Error ? err.message : 'GTFS parse failed',
          });
        }
      }
      scheduleFeedStatuses = nextStatuses;
    } finally {
      scheduleLoadInFlight = null;
    }
  })();
  return scheduleLoadInFlight;
}

function computeAllActiveScheduleVehicles(
  nowMs: number,
  bbox?: { minLat: number; maxLat: number; minLng: number; maxLng: number }
): LiveVehicle[] {
  const all: LiveVehicle[] = [];
  for (const ds of gtfsDatasets.values()) {
    const computed = computeActiveGtfsVehicles(ds, nowMs, bbox);
    for (let i = 0; i < computed.length; i++) {
      all.push(computed[i]);
    }
  }
  return all;
}

function getCombinedCountsAndStatuses(nowMs: number) {
  let scheduleTotal = 0;
  let scheduleMoving = 0;
  let scheduleIntercity = 0;
  let scheduleCity = 0;
  const combinedCityCounts: Record<string, number> = { ...cachedCityCounts };
  const freshScheduleStatuses: FeedStatusItem[] = [];
  for (const cfg of configuredScheduleFeeds) {
    const ds = gtfsDatasets.get(cfg.id);
    if (!ds) {
      const fallback = scheduleFeedStatuses.find((s) => s.id === `gtfs-${cfg.id}`);
      if (fallback) freshScheduleStatuses.push(fallback);
      continue;
    }
    const active = computeActiveGtfsVehicles(ds, nowMs);
    const moving = active.filter((v) => v.speedKmh > 0).length;
    scheduleTotal += active.length;
    scheduleMoving += moving;
    if (ds.serviceKind === 'city') {
      scheduleCity += active.length;
      if (ds.cityId) {
        combinedCityCounts[ds.cityId] = (combinedCityCounts[ds.cityId] ?? 0) + active.length;
      }
    } else {
      scheduleIntercity += active.length;
    }
    freshScheduleStatuses.push({
      id: `gtfs-${cfg.id}`,
      label: `${cfg.operatorName} (GTFS)`,
      region: cfg.region,
      tier: 'schedule_estimated',
      configured: true,
      connected: true,
      vehicleCount: active.length,
      movingCount: moving,
      lastUpdatedAt: nowMs,
    });
  }

  return {
    totalLiveGpsVehicles: totalIndexedVehicles,
    totalScheduleEstimatedVehicles: scheduleTotal,
    totalIndexedVehicles: totalIndexedVehicles + scheduleTotal,
    totalMovingVehicles: totalMovingVehicles + scheduleMoving,
    liveServiceKindCounts: {
      intercity: cachedServiceKindCounts.intercity + scheduleIntercity,
      city: cachedServiceKindCounts.city + scheduleCity,
    },
    liveCityCounts: combinedCityCounts,
    feeds: [...cachedFeedStatuses, ...freshScheduleStatuses],
    catalogCount: gtfsCatalog?.feeds.length ?? 0,
    scheduleFeedCount: gtfsDatasets.size,
  };
}

function pickSample(vehicles: LiveVehicle[], limit: number): LiveVehicle[] {
  const valid = vehicles.filter(
    (v) => sponsorships.has(v.id) || !isRouteNegativeCached(v.sourceFeed, v.rawRouteId)
  );
  if (valid.length === 0) return [];
  // Strongly prefer verified routes with real start/end points & stops from upstream cache
  const verified = valid.filter((v) => isRoutePositiveCached(v.sourceFeed, v.rawRouteId));
  const verifiedMoving = verified.filter((v) => v.speedKmh >= 4);
  const moving = valid.filter((v) => v.speedKmh >= 4);

  // For feeds with only partial upstream route coverage (osrtc, hr), only show verified buses in national sample
  const isPartialFeed = PARTIAL_UPSTREAM_FEEDS.has(valid[0].sourceFeed);
  let pool: LiveVehicle[];
  if (isPartialFeed) {
    pool = verifiedMoving.length >= Math.min(limit, 4) ? verifiedMoving : verified;
    if (pool.length === 0) {
      // Seed a few candidates only internally so warmup can discover valid routes; not shown unless verified
      return [];
    }
  } else if (verifiedMoving.length >= limit) {
    pool = verifiedMoving;
  } else if (verified.length >= limit) {
    pool = verified;
  } else if (verified.length > 0) {
    const seen = new Set(verified.map((v) => v.id));
    pool = [...verified, ...moving.filter((v) => !seen.has(v.id))];
    if (pool.length < limit) {
      const seen2 = new Set(pool.map((v) => v.id));
      pool = [...pool, ...valid.filter((v) => !seen2.has(v.id))];
    }
  } else {
    pool = moving.length >= Math.min(limit, 8) ? moving : valid;
  }

  if (pool.length <= limit) return pool;
  const step = pool.length / limit;
  const out: LiveVehicle[] = [];
  for (let i = 0; i < limit; i++) {
    out.push(pool[Math.floor(i * step)]);
  }
  return out;
}

async function fetchOneGtfsFeed(
  feedId: string,
  url: string,
  headers: Record<string, string>,
  config: Omit<PublicGtfsFeedConfig, 'id' | 'url'>
): Promise<{ vehicles: LiveVehicle[]; sample: LiveVehicle[]; status: FeedStatusItem }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FEED_FETCH_TIMEOUT_MS);
  try {
    const [res, infoMap] = await Promise.all([
      fetch(url, { headers, signal: controller.signal }),
      feedId === 'custom-gtfs' ? Promise.resolve({} as Record<string, VehicleInfoEntry>) : fetchVehiclesInfoMap(feedId),
    ]);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buf);
    const now = Date.now();
    const headerTsMs = feed.header?.timestamp ? Number(feed.header.timestamp) * 1000 : now;
    const vehicles: LiveVehicle[] = [];
    let movingCount = 0;

    for (let i = 0; i < feed.entity.length; i++) {
      const entity = feed.entity[i];
      const vp = entity.vehicle;
      const pos = vp?.position;
      if (!pos || typeof pos.latitude !== 'number' || typeof pos.longitude !== 'number') continue;
      if (pos.latitude < 6 || pos.latitude > 38 || pos.longitude < 67 || pos.longitude > 98) continue;

      const rawVidRaw = String(vp?.vehicle?.id || entity.id || i);
      const rawVid = rawVidRaw.replace(/[^a-zA-Z0-9_-]/g, '');
      const vehicleId = `live-${feedId}-${rawVid.slice(0, 48)}`;
      const info = infoMap[rawVidRaw] ?? infoMap[vp?.vehicle?.label ?? ''];
      const rawRoute = vp?.trip?.routeId ? String(vp.trip.routeId).trim() : '';
      const infoRoute = info?.route ? String(info.route).trim() : '';
      const effectiveRouteId = rawRoute || infoRoute;

      // Skip unrouted, depot/no_trip, and known-unresolvable buses (e.g. TGSRTC tgc-*, Gurugram, negative-cached routes)
      // so every bus displayed has real route/start/end/stops data (preserve actively sponsored buses).
      if (!sponsorships.has(vehicleId)) {
        if (!effectiveRouteId) continue;
        if (info?.status === 'in_depot' || info?.status === 'no_trip') continue;
        if (isRouteNegativeCached(feedId, effectiveRouteId)) continue;
      }

      const vehicleLabel = (vp?.vehicle?.label || vp?.vehicle?.licensePlate || info?.plate || rawVid).trim().slice(0, 24);
      const speedKmh =
        typeof pos.speed === 'number' && Number.isFinite(pos.speed)
          ? Math.max(0, Math.min(125, Math.round(pos.speed * 3.6)))
          : 0;
      if (speedKmh >= 4) movingCount++;

      const headingDeg =
        typeof pos.bearing === 'number' && Number.isFinite(pos.bearing)
          ? ((pos.bearing % 360) + 360) % 360
          : 0;

      // Classify statewide vehicles inside major city bounding boxes as city buses for cleaner zoom UX
      let serviceKind = config.serviceKind;
      let cityId = config.cityId;
      let cityName = config.cityName;
      if (config.cityZones) {
        for (const z of config.cityZones) {
          if (pos.latitude >= z.south && pos.latitude <= z.north && pos.longitude >= z.west && pos.longitude <= z.east) {
            serviceKind = 'city';
            cityId = z.cityId;
            cityName = z.cityName;
            break;
          }
        }
      }

      const routeNumber =
        extractRouteNumber(feedId, infoRoute) ??
        extractRouteNumber(feedId, rawRoute);
      const isPlate = /^[A-Z]{2}[- ]?\d{2}/i.test(vehicleLabel);
      // Prioritize real city bus route numbers (e.g. 222, 5G, 20A, 170CE) over raw license plates
      const serviceNumber =
        serviceKind === 'city' && routeNumber
          ? `${config.operatorCode} ${routeNumber}`
          : isPlate
            ? vehicleLabel.toUpperCase()
            : routeNumber
              ? `${config.operatorCode} ${routeNumber}`
              : `${config.operatorCode} ${vehicleLabel}`.slice(0, 22);

      const corridorLabel = rawRoute
        ? humanizeRouteId(rawRoute, config.corridorLabel)
        : infoRoute
          ? infoRoute
          : config.corridorLabel;

      const parsedEndpoints = null as string[] | null;

      const realBusClass = info?.service
        ? info.ac && !/ac/i.test(info.service)
          ? `${info.service} AC`
          : info.service
        : info?.electric
          ? 'Electric Bus · Live'
          : 'Live GTFS-RT';

      const entityTsMs = vp?.timestamp ? Number(vp.timestamp) * 1000 : headerTsMs;

      const vehicle: LiveVehicle = {
        id: vehicleId,
        serviceKind,
        serviceNumber,
        routeNumber,
        rawRouteId: effectiveRouteId || undefined,
        vehicleLabel,
        originName: parsedEndpoints?.[0] || undefined,
        destinationName: parsedEndpoints?.[1] || undefined,
        depot: info?.depot || undefined,
        operatorCode: config.operatorCode,
        operatorName: config.operatorName,
        busClass: realBusClass,
        cityId,
        cityName,
        corridorId: config.corridorId,
        corridorLabel,
        highway: config.highway,
        region: config.region,
        lat: pos.latitude,
        lng: pos.longitude,
        speedKmh,
        headingDeg,
        timestamp: Number.isFinite(entityTsMs) && entityTsMs > 1e12 ? entityTsMs : now,
        sourceFeed: feedId,
        tier: 'live_gps',
      };
      vehicles.push(enrichLiveVehicleFromCache(vehicle));
    }

    return {
      vehicles,
      sample: pickSample(vehicles, config.sampleLimit),
      status: {
        id: feedId,
        label: config.operatorName,
        region: config.region,
        tier: 'live_gps',
        configured: true,
        connected: true,
        vehicleCount: vehicles.length,
        movingCount,
        lastUpdatedAt: Number.isFinite(headerTsMs) && headerTsMs > 1e12 ? headerTsMs : now,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Feed unavailable';
    const prev = liveByFeed.get(feedId) ?? [];
    return {
      vehicles: prev,
      sample: pickSample(prev, config.sampleLimit),
      status: {
        id: feedId,
        label: config.operatorName,
        region: config.region,
        configured: true,
        connected: prev.length > 0,
        vehicleCount: prev.length,
        lastUpdatedAt: prev.length > 0 ? lastFeedRefreshAt : null,
        error: msg,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

function pruneExpiredCheckIns(): void {
  const now = Date.now();
  for (const [id, ci] of checkIns.entries()) {
    if (now - ci.lastReportedAt > CHECKIN_TTL_MS) {
      checkIns.delete(id);
    }
  }
}

async function refreshAllLiveFeeds(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      pruneExpiredCheckIns();

      const tasks: Array<Promise<{ id: string; vehicles: LiveVehicle[]; sample: LiveVehicle[]; status: FeedStatusItem }>> = [];

      // Optional official Delhi OTD override if user configured DELHI_OTD_API_KEY
      const delhiKey = process.env.DELHI_OTD_API_KEY?.trim();

      for (const cfg of PUBLIC_GTFS_FEEDS) {
        const useOfficialDelhi = cfg.id === 'delhi' && Boolean(delhiKey);
        const url = useOfficialDelhi
          ? `https://otd.delhi.gov.in/api/realtime/VehiclePositions.pb?key=${encodeURIComponent(delhiKey!)}`
          : cfg.url;
        const label = useOfficialDelhi ? 'Delhi OTD (Official Key)' : cfg.operatorName;
        tasks.push(
          fetchOneGtfsFeed(cfg.id, url, {}, {
            ...cfg,
            operatorName: label,
          }).then((r) => ({ id: cfg.id, ...r }))
        );
      }

      // Optional SSRF-guarded custom operator GTFS-RT feed
      const customUrl = process.env.CUSTOM_GTFS_RT_URL?.trim();
      if (customUrl) {
        if (isSafeExternalHttpsUrl(customUrl)) {
          const headers: Record<string, string> = {};
          const customKey = process.env.CUSTOM_GTFS_RT_API_KEY?.trim();
          if (customKey) headers['x-api-key'] = customKey;
          tasks.push(
            fetchOneGtfsFeed('custom-gtfs', customUrl, headers, {
              operatorCode: 'PRIVATE',
              operatorName: 'Connected Operator GTFS-RT',
              serviceKind: 'intercity',
              corridorId: 'custom-live-gtfs',
              corridorLabel: 'Live Operator Fleet',
              highway: 'National Highway',
              region: 'Central',
              sampleLimit: 40,
            }).then((r) => ({ id: 'custom-gtfs', ...r }))
          );
        }
      }

      const settled = await Promise.allSettled(tasks);
      const nextAll: LiveVehicle[] = [];
      const nextSample: LiveVehicle[] = [];
      const nextStatuses: FeedStatusItem[] = [];
      let movingTotal = 0;

      for (const item of settled) {
        if (item.status === 'fulfilled') {
          const { id, vehicles, sample, status } = item.value;
          liveByFeed.set(id, vehicles);
          nextAll.push(...vehicles);
          nextSample.push(...sample);
          nextStatuses.push(status);
          movingTotal += status.movingCount ?? 0;
        }
      }

      if (customUrl && !isSafeExternalHttpsUrl(customUrl)) {
        nextStatuses.push({
          id: 'custom-gtfs',
          label: 'Connected Operator GTFS-RT',
          region: 'All India',
          configured: true,
          connected: false,
          vehicleCount: 0,
          lastUpdatedAt: null,
          error: 'Invalid URL (HTTPS public host required)',
        });
      }

      // Crowdsourced Rider Check-Ins (always live)
      nextStatuses.push({
        id: 'crowdsourced',
        label: 'Rider GPS Check-Ins',
        region: 'All India',
        tier: 'rider_confirmed',
        configured: true,
        connected: true,
        vehicleCount: checkIns.size,
        lastUpdatedAt: Date.now(),
      });

      const nextCityCounts: Record<string, number> = {};
      let intercityCount = 0;
      let cityCount = 0;
      for (let i = 0; i < nextAll.length; i++) {
        const v = nextAll[i];
        if (v.serviceKind === 'city') cityCount++;
        else intercityCount++;
        if (v.cityId) {
          nextCityCounts[v.cityId] = (nextCityCounts[v.cityId] ?? 0) + 1;
        }
      }

      cachedAllVehicles = nextAll;
      cachedNationalSample = nextSample;
      cachedFeedStatuses = nextStatuses;
      cachedCityCounts = nextCityCounts;
      cachedServiceKindCounts = { intercity: intercityCount, city: cityCount };
      totalIndexedVehicles = nextAll.length;
      totalMovingVehicles = movingTotal;
      lastFeedRefreshAt = Date.now();
      // Feed the full indexed fleet (round-robin interleaved) into background route warmup
      scheduleBackgroundRouteWarmup(nextAll);
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function triggerRefreshIfStale(): void {
  if (Date.now() - lastFeedRefreshAt >= FEED_CACHE_MS && !refreshInFlight) {
    void refreshAllLiveFeeds();
  }
}

function queryVehiclesInBbox(south: number, west: number, north: number, east: number, limit = 220): LiveVehicle[] {
  const verifiedMoving: LiveVehicle[] = [];
  const verifiedIdle: LiveVehicle[] = [];
  const movingWithRoute: LiveVehicle[] = [];
  const movingInside: LiveVehicle[] = [];
  const inside: LiveVehicle[] = [];
  for (let i = 0; i < cachedAllVehicles.length; i++) {
    const v = cachedAllVehicles[i];
    if (v.lat < south || v.lat > north || v.lng < west || v.lng > east) continue;
    if (!sponsorships.has(v.id) && isRouteNegativeCached(v.sourceFeed, v.rawRouteId)) continue;
    const isVerified = isRoutePositiveCached(v.sourceFeed, v.rawRouteId);
    if (PARTIAL_UPSTREAM_FEEDS.has(v.sourceFeed) && !isVerified && !sponsorships.has(v.id)) continue;
    if (isVerified && v.speedKmh >= 4) verifiedMoving.push(v);
    else if (isVerified) verifiedIdle.push(v);
    else if (v.speedKmh >= 4 && v.routeNumber) movingWithRoute.push(v);
    else if (v.speedKmh >= 4) movingInside.push(v);
    else inside.push(v);
  }
  const combined =
    verifiedMoving.length >= limit
      ? verifiedMoving
      : [...verifiedMoving, ...verifiedIdle, ...movingWithRoute, ...movingInside, ...inside];
  if (combined.length <= limit) return combined;
  const step = combined.length / limit;
  const out: LiveVehicle[] = [];
  for (let i = 0; i < limit; i++) {
    out.push(combined[Math.floor(i * step)]);
  }
  return out;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  // Baseline security headers (omit X-Frame-Options so AI Studio preview iframe works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Warm up Tier 1 Live GTFS-RT feeds + Tier 2 India_GTFS timetable feeds without blocking boot
  void refreshAllLiveFeeds();
  void refreshIndiaGtfsCatalogAndSchedules();
  setInterval(() => {
    triggerRefreshIfStale();
    if (Date.now() - lastCatalogRefreshAt >= CATALOG_REFRESH_MS && !scheduleLoadInFlight) {
      void refreshIndiaGtfsCatalogAndSchedules();
    }
  }, FEED_CACHE_MS).unref();

  app.get('/api/health', (_req, res) => {
    triggerRefreshIfStale();
    const summary = getCombinedCountsAndStatuses(Date.now());
    res.json({
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      connectedFeeds: summary.feeds.filter((f) => f.connected).length,
      liveFeedCount: PUBLIC_GTFS_FEEDS.length,
      scheduleFeedCount: summary.scheduleFeedCount,
      catalogCount: summary.catalogCount,
      totalIndexedVehicles: summary.totalIndexedVehicles,
      totalLiveGpsVehicles: summary.totalLiveGpsVehicles,
      totalScheduleEstimatedVehicles: summary.totalScheduleEstimatedVehicles,
      totalMovingVehicles: summary.totalMovingVehicles,
      nationalSampleCount: cachedNationalSample.length,
      riderCheckInCount: checkIns.size,
      lastFeedRefreshAt: lastFeedRefreshAt || null,
    });
  });

  app.get('/api/live/feeds', (_req, res) => {
    triggerRefreshIfStale();
    const summary = getCombinedCountsAndStatuses(Date.now());
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTime: Date.now(),
      ...summary,
      liveCityCounts: cachedCityCounts,
    });
  });

  app.get('/api/live/search', (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const lowerQ = rawQ.toLowerCase();
    if (lowerQ.length < 2 || lowerQ.length > 80) {
      return res.json({ matches: [] });
    }
    const od = parseServerOriginDest(rawQ);
    const matches: LiveVehicle[] = [];
    const seenIds = new Set<string>();

    const testAndPush = (v: LiveVehicle): boolean => {
      if (seenIds.has(v.id)) return false;
      if (od) {
        const label = [
          v.originName && v.destinationName ? `${v.originName} -> ${v.destinationName}` : '',
          v.prevStopName && v.nextStopName ? `${v.prevStopName} -> ${v.nextStopName}` : '',
          v.corridorLabel,
        ]
          .join(' ')
          .toLowerCase();
        const oIdx = label.indexOf(od.origin);
        const dIdx = label.indexOf(od.destination);
        if (oIdx !== -1 && dIdx !== -1 && oIdx < dIdx) {
          seenIds.add(v.id);
          matches.push(v);
        }
        return matches.length >= 24;
      }
      if (
        v.serviceNumber.toLowerCase().includes(lowerQ) ||
        (v.routeNumber && v.routeNumber.toLowerCase().includes(lowerQ)) ||
        (v.vehicleLabel && v.vehicleLabel.toLowerCase().includes(lowerQ)) ||
        (v.originName && v.originName.toLowerCase().includes(lowerQ)) ||
        (v.destinationName && v.destinationName.toLowerCase().includes(lowerQ)) ||
        (v.prevStopName && v.prevStopName.toLowerCase().includes(lowerQ)) ||
        (v.nextStopName && v.nextStopName.toLowerCase().includes(lowerQ)) ||
        (v.depot && v.depot.toLowerCase().includes(lowerQ)) ||
        v.operatorName.toLowerCase().includes(lowerQ) ||
        v.operatorCode.toLowerCase().includes(lowerQ) ||
        v.corridorLabel.toLowerCase().includes(lowerQ) ||
        (v.cityName && v.cityName.toLowerCase().includes(lowerQ))
      ) {
        seenIds.add(v.id);
        matches.push(v);
      }
      return matches.length >= 24;
    };

    // Search Tier 1 Live GPS vehicles first
    for (let i = 0; i < cachedAllVehicles.length; i++) {
      const raw = cachedAllVehicles[i];
      if (!sponsorships.has(raw.id) && isRouteNegativeCached(raw.sourceFeed, raw.rawRouteId)) continue;
      if (testAndPush(enrichLiveVehicleFromCache(raw))) break;
    }

    // Then search Tier 2 active GTFS Schedule-Estimated trips
    if (matches.length < 24) {
      const schedNow = computeAllActiveScheduleVehicles(Date.now());
      for (let i = 0; i < schedNow.length; i++) {
        if (testAndPush(schedNow[i])) break;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({ matches });
  });

  // Real route start/end + stop-by-stop list + thinned shape from GTFS or reclaim.city transit API
  app.get('/api/live/route-info', async (req, res) => {
    const feedId = typeof req.query.feed === 'string' ? req.query.feed.trim().toLowerCase() : '';
    const rawRouteId = typeof req.query.route === 'string' ? req.query.route.trim() : '';
    const tripId = typeof req.query.trip === 'string' ? req.query.trip.trim() : '';

    // Tier 2 local GTFS dataset lookup (returns real stops + road shapePoints)
    const gtfsDs = gtfsDatasets.get(feedId);
    if (gtfsDs) {
      const info = getGtfsTripRouteInfo(gtfsDs, tripId || rawRouteId);
      if (info) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.json(info);
      }
      return res.json({
        available: false,
        route: rawRouteId || tripId,
        originName: '',
        destinationName: '',
        stopsCount: 0,
        stops: [],
      });
    }

    if (!feedId || !FEED_TO_RECLAIM_SYSTEM[feedId] || !rawRouteId || rawRouteId.length > 120) {
      return res.json({
        available: false,
        route: rawRouteId,
        originName: '',
        destinationName: '',
        stopsCount: 0,
        stops: [],
      });
    }
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const record = await fetchAndCacheRouteInfo(feedId, rawRouteId);
    if (!record.available || record.directions.length === 0) {
      return res.json({
        available: false,
        route: rawRouteId,
        originName: '',
        destinationName: '',
        stopsCount: 0,
        stops: [],
      });
    }
    const dir = pickBestDirection(record.directions, lat, lng) ?? record.directions[0];
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json({
      available: true,
      route: record.route,
      originName: dir.originName,
      destinationName: dir.destinationName,
      stopsCount: dir.stopsCount,
      runMin: dir.runMin,
      firstTime: dir.firstTime,
      lastTime: dir.lastTime,
      stops: dir.stops,
    });
  });

  // ── Live 3D Surroundings (OpenStreetMap Overpass) & Weather (Open-Meteo) ───
  const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;
  const SURROUNDINGS_CACHE_TTL_MS = 10 * 60 * 1000;
  const MAX_GEO_CACHE = 400;
  const weatherCache = new Map<string, { fetchedAt: number; data: Record<string, unknown> }>();
  const surroundingsCache = new Map<string, { fetchedAt: number; data: Record<string, unknown> }>();

  function estimateBuildingHeightM(tags: Record<string, string>): { heightM: number; levels?: number } {
    const rawH = tags.height ? parseFloat(tags.height.replace(/[^0-9.]/g, '')) : NaN;
    if (Number.isFinite(rawH) && rawH >= 2.5 && rawH <= 220) {
      return { heightM: Math.round(rawH * 10) / 10 };
    }
    const rawLvl = tags['building:levels'] ? parseInt(tags['building:levels'], 10) : NaN;
    if (Number.isFinite(rawLvl) && rawLvl >= 1 && rawLvl <= 70) {
      return { heightM: Math.round(rawLvl * 3.4 * 10) / 10, levels: rawLvl };
    }
    const kind = (tags.building || 'yes').toLowerCase();
    if (kind === 'apartments' || kind === 'residential') return { heightM: 13.5 };
    if (kind === 'commercial' || kind === 'office' || kind === 'hotel') return { heightM: 18.0 };
    if (kind === 'hospital' || kind === 'university' || kind === 'college') return { heightM: 15.0 };
    if (kind === 'retail' || kind === 'supermarket') return { heightM: 8.0 };
    if (kind === 'house' || kind === 'detached' || kind === 'bungalow') return { heightM: 6.2 };
    if (kind === 'industrial' || kind === 'warehouse' || kind === 'shed') return { heightM: 8.5 };
    if (kind === 'roof' || kind === 'canopy') return { heightM: 4.5 };
    return { heightM: 9.8 };
  }

  function roadWidthFromHighway(highway: string): number {
    switch (highway) {
      case 'motorway': return 16.5;
      case 'trunk': return 14.0;
      case 'primary': return 12.2;
      case 'secondary': return 10.2;
      case 'tertiary': return 8.6;
      case 'residential':
      case 'unclassified': return 6.6;
      case 'living_street': return 5.4;
      case 'service': return 4.6;
      default: return 6.4;
    }
  }

  function wmoLabel(code: number): string {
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

  function latLngToLocalEN(
    baseLat: number,
    baseLng: number,
    lat: number,
    lng: number
  ): [number, number] {
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((baseLat * Math.PI) / 180);
    return [
      Math.round((lng - baseLng) * metersPerDegLng * 100) / 100,
      Math.round((lat - baseLat) * metersPerDegLat * 100) / 100,
    ];
  }

  async function fetchLiveWeather(lat: number, lng: number): Promise<Record<string, unknown> | null> {
    const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    const cached = weatherCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) {
      return cached.data;
    }
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,precipitation,rain,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,is_day&timezone=auto`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        current?: {
          time?: string;
          temperature_2m?: number;
          precipitation?: number;
          rain?: number;
          weather_code?: number;
          cloud_cover?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          is_day?: number;
        };
      };
      const c = json.current;
      if (!c || typeof c.temperature_2m !== 'number') return null;
      const code = typeof c.weather_code === 'number' ? c.weather_code : 0;
      const data = {
        lat,
        lng,
        tempC: c.temperature_2m,
        precipitationMm: typeof c.precipitation === 'number' ? c.precipitation : 0,
        rainMm: typeof c.rain === 'number' ? c.rain : 0,
        weatherCode: code,
        conditionLabel: wmoLabel(code),
        cloudCoverPct: typeof c.cloud_cover === 'number' ? c.cloud_cover : 0,
        windSpeedKmh: typeof c.wind_speed_10m === 'number' ? c.wind_speed_10m : 0,
        windDirDeg: typeof c.wind_direction_10m === 'number' ? c.wind_direction_10m : 0,
        isDay: c.is_day === 1,
        localTime: c.time,
        fetchedAt: Date.now(),
      };
      if (weatherCache.size >= MAX_GEO_CACHE) {
        const oldest = weatherCache.keys().next().value;
        if (oldest) weatherCache.delete(oldest);
      }
      weatherCache.set(key, { fetchedAt: Date.now(), data });
      return data;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const satTileCache = new Map<string, { fetchedAt: number; buf: Buffer; contentType: string }>();
  const SAT_TILE_CACHE_TTL_MS = 60 * 60 * 1000;
  const MAX_SAT_TILE_CACHE = 400;

  app.get('/api/3d/sat-tile', async (req, res) => {
    const z = Number(req.query.z);
    const x = Number(req.query.x);
    const y = Number(req.query.y);
    if (
      !Number.isInteger(z) ||
      z < 12 ||
      z > 18 ||
      !Number.isInteger(x) ||
      !Number.isInteger(y)
    ) {
      return res.status(400).send('Invalid tile parameters');
    }
    const maxCoord = (1 << z) - 1;
    if (x < 0 || x > maxCoord || y < 0 || y > maxCoord) {
      return res.status(400).send('Tile coordinates out of range');
    }
    const key = `${z}/${y}/${x}`;
    const cached = satTileCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < SAT_TILE_CACHE_TTL_MS) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(cached.buf);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const upstream = await fetch(
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        {
          headers: { 'User-Agent': 'BusRadarIndia/1.0' },
          signal: controller.signal,
        }
      );
      if (!upstream.ok) {
        return res.status(502).send('Upstream tile error');
      }
      const arr = await upstream.arrayBuffer();
      const buf = Buffer.from(arr);
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (satTileCache.size >= MAX_SAT_TILE_CACHE) {
        const oldest = satTileCache.keys().next().value;
        if (oldest) satTileCache.delete(oldest);
      }
      satTileCache.set(key, { fetchedAt: Date.now(), buf, contentType });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(buf);
    } catch {
      return res.status(504).send('Tile timeout');
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/3d/weather', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6 || lat > 38 || lng < 67 || lng > 98) {
      return res.status(400).json({ error: 'Valid Indian latitude/longitude required.' });
    }
    const data = await fetchLiveWeather(lat, lng);
    res.setHeader('Cache-Control', 'public, max-age=180');
    return res.json({ available: Boolean(data), weather: data });
  });

  app.get('/api/3d/surroundings', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6 || lat > 38 || lng < 67 || lng > 98) {
      return res.status(400).json({ error: 'Valid Indian latitude/longitude required.' });
    }
    const radiusM = 260;
    const key = `${(Math.round(lat * 2000) / 2000).toFixed(4)},${(Math.round(lng * 2000) / 2000).toFixed(4)}`;
    const cached = surroundingsCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < SURROUNDINGS_CACHE_TTL_MS) {
      const freshWeather = await fetchLiveWeather(lat, lng);
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ ...cached.data, weather: freshWeather ?? cached.data.weather });
    }

    const poiRadiusM = 300;
    const q = `[out:json][timeout:10];(way["building"](around:${radiusM},${lat.toFixed(5)},${lng.toFixed(5)});way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street)$"](around:${radiusM + 40},${lat.toFixed(5)},${lng.toFixed(5)});node["highway"="bus_stop"](around:${poiRadiusM},${lat.toFixed(5)},${lng.toFixed(5)});node["amenity"~"^(fuel|hospital|clinic|pharmacy|school|college|university|bank|atm|restaurant|cafe|fast_food|bakery|parking|place_of_worship|bus_station)$"](around:${poiRadiusM},${lat.toFixed(5)},${lng.toFixed(5)});node["shop"~"^(jewelry|jewellery|bakery|supermarket|department_store|mall|clothes|electronics|car|motorcycle|convenience)$"](around:${poiRadiusM - 30},${lat.toFixed(5)},${lng.toFixed(5)});node["tourism"~"^(attraction|hotel|museum|viewpoint)$"](around:${poiRadiusM},${lat.toFixed(5)},${lng.toFixed(5)});way["leisure"="park"]["name"](around:${poiRadiusM},${lat.toFixed(5)},${lng.toFixed(5)}););out center geom 280;`;

    const classifyPoi = (tags: Record<string, string>): { kind: 'bus_stop' | 'amenity' | 'landmark'; category: string; defaultName?: string } | null => {
      if (tags.highway === 'bus_stop' || tags.amenity === 'bus_station') {
        return { kind: 'bus_stop', category: 'bus_stop', defaultName: 'Bus Stop' };
      }
      if (
        tags.amenity === 'restaurant' ||
        tags.amenity === 'cafe' ||
        tags.amenity === 'fast_food' ||
        tags.amenity === 'bakery' ||
        tags.shop === 'bakery'
      ) {
        return { kind: 'amenity', category: 'food' };
      }
      if (tags.shop) {
        return { kind: 'amenity', category: 'shop' };
      }
      if (tags.amenity === 'school' || tags.amenity === 'college' || tags.amenity === 'university') {
        return { kind: 'landmark', category: 'education' };
      }
      if (tags.amenity === 'hospital' || tags.amenity === 'clinic' || tags.amenity === 'pharmacy') {
        return { kind: 'amenity', category: 'hospital' };
      }
      if (tags.amenity === 'parking') {
        return { kind: 'amenity', category: 'parking', defaultName: 'Parking' };
      }
      if (tags.amenity === 'bank' || tags.amenity === 'atm') {
        return { kind: 'amenity', category: 'bank', defaultName: tags.amenity === 'atm' ? 'ATM' : 'Bank' };
      }
      if (tags.amenity === 'fuel') {
        return { kind: 'amenity', category: 'fuel', defaultName: 'Fuel' };
      }
      if (tags.amenity === 'place_of_worship') {
        return { kind: 'landmark', category: 'worship' };
      }
      if (tags.leisure === 'park') {
        return { kind: 'landmark', category: 'park' };
      }
      if (tags.tourism) {
        return { kind: 'landmark', category: 'landmark' };
      }
      return null;
    };

    const fetchOverpass = async (): Promise<Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
      geometry?: Array<{ lat: number; lon: number }>;
    }> | null> => {
      const mirrors = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
      ];
      const controllers = mirrors.map(() => new AbortController());
      const timers = controllers.map((c) => setTimeout(() => c.abort(), 11000));
      try {
        return await Promise.any(
          mirrors.map(async (mirror, idx) => {
            const r = await fetch(mirror, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'BusRadarIndia/1.0',
              },
              body: 'data=' + encodeURIComponent(q),
              signal: controllers[idx].signal,
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const json = (await r.json()) as {
              elements?: Array<{
                type: string;
                id: number;
                lat?: number;
                lon?: number;
                center?: { lat: number; lon: number };
                tags?: Record<string, string>;
                geometry?: Array<{ lat: number; lon: number }>;
              }>;
            };
            if (!Array.isArray(json.elements)) throw new Error('Invalid Overpass payload');
            // Cancel losing mirrors once one succeeds
            controllers.forEach((c, j) => {
              if (j !== idx) c.abort();
            });
            return json.elements;
          })
        );
      } catch {
        return null;
      } finally {
        timers.forEach((t) => clearTimeout(t));
      }
    };

    const [weather, elements] = await Promise.all([fetchLiveWeather(lat, lng), fetchOverpass()]);
    if (!elements) {
      return res.json({
        available: false,
        lat,
        lng,
        radiusM,
        buildings: [],
        roads: [],
        trees: [],
        pois: [],
        areas: [],
        weather,
        source: 'OpenStreetMap Overpass + Open-Meteo',
        error: 'Live map geometry temporarily unavailable for this coordinate.',
        fetchedAt: Date.now(),
      });
    }

    const buildings: Array<Record<string, unknown>> = [];
    const roads: Array<Record<string, unknown>> = [];
    const trees: Array<{ eastM: number; northM: number }> = [];
    const pois: Array<Record<string, unknown>> = [];
    const seenPoiNames = new Set<string>();
    const areas: Array<Record<string, unknown>> = [];
    let closestRoadName: string | undefined;
    let closestRoadDist2 = Infinity;

    for (const el of elements) {
      const tags = el.tags ?? {};
      if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
        const pts = el.geometry.map((g) => latLngToLocalEN(lat, lng, g.lat, g.lon));
        if (tags.building && pts.length >= 3) {
          const { heightM, levels } = estimateBuildingHeightM(tags);
          buildings.push({
            id: `b-${el.id}`,
            ...(tags.name ? { name: tags.name } : {}),
            kind: tags.building,
            heightM,
            ...(levels ? { levels } : {}),
            points: pts,
          });
        } else if (tags.highway) {
          roads.push({
            id: `r-${el.id}`,
            ...(tags.name ? { name: tags.name } : {}),
            ...(tags.ref ? { ref: tags.ref.split(';')[0].trim() } : {}),
            highway: tags.highway,
            widthM: roadWidthFromHighway(tags.highway),
            points: pts,
          });
          if (tags.name) {
            for (const [ex, nz] of pts) {
              const d2 = ex * ex + nz * nz;
              if (d2 < closestRoadDist2) {
                closestRoadDist2 = d2;
                closestRoadName = tags.name;
              }
            }
          }
        } else if (tags.leisure === 'park' && pts.length >= 3) {
          areas.push({
            id: `a-${el.id}`,
            kind: 'park',
            ...(tags.name ? { name: tags.name } : {}),
            points: pts,
          });
          if (tags.name && el.center && !seenPoiNames.has(tags.name.toLowerCase())) {
            seenPoiNames.add(tags.name.toLowerCase());
            const [eastM, northM] = latLngToLocalEN(lat, lng, el.center.lat, el.center.lon);
            pois.push({
              id: `p-way-${el.id}`,
              name: tags.name,
              kind: 'landmark',
              category: 'park',
              eastM,
              northM,
              lat: el.center.lat,
              lng: el.center.lon,
            });
          }
        }
      } else if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
        const [eastM, northM] = latLngToLocalEN(lat, lng, el.lat, el.lon);
        const cls = classifyPoi(tags);
        if (cls) {
          const name = (tags.name || cls.defaultName || '').trim();
          if (name && (!seenPoiNames.has(name.toLowerCase()) || cls.category === 'bus_stop')) {
            seenPoiNames.add(name.toLowerCase());
            pois.push({
              id: `p-${el.id}`,
              name,
              kind: cls.kind,
              category: cls.category,
              eastM,
              northM,
              lat: el.lat,
              lng: el.lon,
            });
          }
        }
      }
    }

    // Prioritize bus stops & named landmarks closest to the bus
    const priorityRank = (cat: unknown): number => {
      if (cat === 'bus_stop') return 0;
      if (cat === 'education' || cat === 'hospital' || cat === 'landmark' || cat === 'worship') return 1;
      if (cat === 'food' || cat === 'shop' || cat === 'park') return 2;
      return 3;
    };
    pois.sort((a, b) => {
      const pa = priorityRank(a.category);
      const pb = priorityRank(b.category);
      if (pa !== pb) return pa - pb;
      const da = Number(a.eastM) * Number(a.eastM) + Number(a.northM) * Number(a.northM);
      const db = Number(b.eastM) * Number(b.eastM) + Number(b.northM) * Number(b.northM);
      return da - db;
    });

    const payload = {
      available: true,
      lat,
      lng,
      radiusM,
      ...(closestRoadName ? { streetName: closestRoadName } : {}),
      buildings: buildings.slice(0, 140),
      roads: roads.slice(0, 80),
      trees: trees.slice(0, 40),
      pois: pois.slice(0, 36),
      areas: areas.slice(0, 24),
      weather,
      source: 'OpenStreetMap Overpass + Open-Meteo',
      fetchedAt: Date.now(),
    };
    if (surroundingsCache.size >= MAX_GEO_CACHE) {
      const oldest = surroundingsCache.keys().next().value;
      if (oldest) surroundingsCache.delete(oldest);
    }
    surroundingsCache.set(key, { fetchedAt: Date.now(), data: payload });
    res.setHeader('Cache-Control', 'public, max-age=180');
    return res.json(payload);
  });

  function queryCombinedViewportBuses(opts: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    type: 'all' | 'city' | 'intercity';
    source: string;
    limit: number;
    nowMs: number;
  }): LiveVehicle[] {
    const { minLat, maxLat, minLng, maxLng, type, source, limit, nowMs } = opts;
    const matchesFilters = (v: LiveVehicle): boolean => {
      if (type !== 'all' && v.serviceKind !== type) return false;
      if (source === 'sponsored') return sponsorships.has(v.id);
      if (source === 'operator_gps' || source === 'live_gps') return v.tier === 'live_gps';
      if (source === 'schedule_estimated') return v.tier === 'schedule_estimated';
      if (source === 'rider_confirmed') return (checkIns.get(v.id)?.count ?? 0) > 0;
      return true;
    };

    const bbox = { minLat, maxLat, minLng, maxLng };
    const isNationalView = maxLat - minLat > 14 || maxLng - minLng > 14;

    const sponsoredPool: LiveVehicle[] = [];
    const seen = new Set<string>();
    const pushUnique = (target: LiveVehicle[], v: LiveVehicle) => {
      if (seen.has(v.id)) return;
      seen.add(v.id);
      target.push(v);
    };

    // Tier 1 Live GPS inside viewport (or national sample when zoomed all the way out)
    const liveCandidates = isNationalView
      ? [...cachedNationalSample, ...queryVehiclesInBbox(minLat, minLng, maxLat, maxLng, Math.min(limit, 180))]
      : queryVehiclesInBbox(minLat, minLng, maxLat, maxLng, limit);
    const livePool: LiveVehicle[] = [];
    for (const v of liveCandidates) {
      if (!matchesFilters(v)) continue;
      if (sponsorships.has(v.id)) pushUnique(sponsoredPool, v);
      else pushUnique(livePool, v);
    }

    // Tier 2 real GTFS Schedule-Estimated buses inside viewport (computed fresh for current IST time)
    const schedCandidates = computeAllActiveScheduleVehicles(nowMs, bbox);
    const schedPool: LiveVehicle[] = [];
    for (const v of schedCandidates) {
      if (!matchesFilters(v)) continue;
      if (sponsorships.has(v.id)) pushUnique(sponsoredPool, v);
      else pushUnique(schedPool, v);
    }

    // Ensure actively sponsored buses are always surfaced when matching type/source filter
    if (sponsorships.size > 0) {
      for (const v of cachedAllVehicles) {
        if (sponsorships.has(v.id) && matchesFilters(v)) pushUnique(sponsoredPool, v);
      }
      if (schedCandidates.length === 0 || isNationalView) {
        for (const v of computeAllActiveScheduleVehicles(nowMs)) {
          if (sponsorships.has(v.id) && matchesFilters(v)) pushUnique(sponsoredPool, v);
        }
      }
    }

    const hashId = (id: string): number => {
      let h = 2166136261;
      for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };

    const subsampleStable = (arr: LiveVehicle[], cap: number): LiveVehicle[] => {
      if (arr.length <= cap || cap <= 0) return cap <= 0 ? [] : arr;

      // Group by feed first so smaller regional states (J&K, Rajasthan, Bihar, WB, Assam, etc.)
      // always appear cleanly alongside giant feeds like KSRTC/GSRTC/MSRTC/APSRTC
      const byFeed = new Map<string, LiveVehicle[]>();
      for (const v of arr) {
        let list = byFeed.get(v.sourceFeed);
        if (!list) {
          list = [];
          byFeed.set(v.sourceFeed, list);
        }
        list.push(v);
      }
      for (const list of byFeed.values()) {
        list.sort((a, b) => hashId(a.id) - hashId(b.id));
      }

      const out: LiveVehicle[] = [];
      const seenOut = new Set<string>();
      const latSpan = Math.max(0.05, maxLat - minLat);
      const lngSpan = Math.max(0.05, maxLng - minLng);
      const cols = 14;
      const rows = 12;
      const cellCounts = new Map<number, number>();

      // Pass 1: true interleaved round-robin across feeds so smaller/newer states
      // (HP, Goa, UP, MP, Bihar, Sikkim, Manipur, Mizoram, J&K) are never starved
      const maxPerFeed = Math.min(18, Math.max(4, Math.ceil(cap / Math.max(1, byFeed.size))));
      const feedEntries = Array.from(byFeed.values());
      const feedCursors = new Array<number>(feedEntries.length).fill(0);
      for (let round = 0; round < maxPerFeed && out.length < cap; round++) {
        let pickedAny = false;
        for (let fi = 0; fi < feedEntries.length && out.length < cap; fi++) {
          const feedList = feedEntries[fi];
          let cursor = feedCursors[fi];
          while (cursor < feedList.length) {
            const v = feedList[cursor++];
            const r = Math.min(rows - 1, Math.max(0, Math.floor(((v.lat - minLat) / latSpan) * rows)));
            const c = Math.min(cols - 1, Math.max(0, Math.floor(((v.lng - minLng) / lngSpan) * cols)));
            const cell = r * cols + c;
            const used = cellCounts.get(cell) ?? 0;
            if (used >= 2 && feedList.length > 6 && cursor < feedList.length) continue;
            cellCounts.set(cell, used + 1);
            seenOut.add(v.id);
            out.push(v);
            pickedAny = true;
            break;
          }
          feedCursors[fi] = cursor;
        }
        if (!pickedAny) break;
      }

      // Pass 2: fill remaining quota deterministically across spatial buckets
      if (out.length < cap) {
        const buckets = new Map<number, LiveVehicle[]>();
        for (const v of arr) {
          if (seenOut.has(v.id)) continue;
          const r = Math.min(rows - 1, Math.max(0, Math.floor(((v.lat - minLat) / latSpan) * rows)));
          const c = Math.min(cols - 1, Math.max(0, Math.floor(((v.lng - minLng) / lngSpan) * cols)));
          const key = r * cols + c;
          let list = buckets.get(key);
          if (!list) {
            list = [];
            buckets.set(key, list);
          }
          list.push(v);
        }
        for (const list of buckets.values()) {
          list.sort((a, b) => hashId(a.id) - hashId(b.id));
        }
        let round = 0;
        while (out.length < cap) {
          let addedAny = false;
          for (const list of buckets.values()) {
            if (round < list.length) {
              out.push(list[round]);
              addedAny = true;
              if (out.length >= cap) break;
            }
          }
          if (!addedAny) break;
          round++;
        }
      }

      return out;
    };

    const remaining = Math.max(0, limit - sponsoredPool.length);
    let selectedLive: LiveVehicle[];
    let selectedSched: LiveVehicle[];
    if (source === 'schedule_estimated') {
      selectedLive = [];
      selectedSched = subsampleStable(schedPool, remaining);
    } else if (source === 'operator_gps' || source === 'live_gps') {
      selectedLive = subsampleStable(livePool, remaining);
      selectedSched = [];
    } else {
      // Reserve generous pan-India representation so all 6 regions (Tier 1 GPS + Tier 2 GTFS) shine
      const targetSched = Math.min(schedPool.length, Math.max(Math.floor(remaining * 0.58), Math.min(180, schedPool.length)));
      const targetLive = Math.min(livePool.length, remaining - targetSched);
      selectedLive = subsampleStable(livePool, targetLive);
      selectedSched = subsampleStable(schedPool, remaining - selectedLive.length);
    }

    return [...sponsoredPool, ...selectedLive, ...selectedSched].map((v) =>
      v.tier === 'live_gps' ? enrichLiveVehicleFromCache(v) : v
    );
  }

  let cachedNetworkTracks: {
    generatedAt: number;
    feedCount: number;
    tracks: Array<{ id: string; feedId: string; tier: 'schedule_estimated' | 'live_gps'; color: string; points: [number, number][] }>;
  } = { generatedAt: 0, feedCount: -1, tracks: [] };

  // Compact real GTFS highway backbone tracks across all 6 Indian regions
  app.get('/api/live/tracks', (_req, res) => {
    const nowMs = Date.now();
    if (
      cachedNetworkTracks.tracks.length > 0 &&
      cachedNetworkTracks.feedCount === gtfsDatasets.size &&
      nowMs - cachedNetworkTracks.generatedAt < 10 * 60 * 1000
    ) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json({
        generatedAt: cachedNetworkTracks.generatedAt,
        tracks: cachedNetworkTracks.tracks,
      });
    }

    const tracks: Array<{
      id: string;
      feedId: string;
      tier: 'schedule_estimated' | 'live_gps';
      color: string;
      points: [number, number][];
    }> = [];

    for (const ds of gtfsDatasets.values()) {
      if (ds.serviceKind === 'city') continue;
      const isMajor = ds.feedId === 'ksrtc' || ds.feedId === 'gsrtc' || ds.feedId === 'msrtc' || ds.feedId === 'tnstc';
      const extracted = getGtfsNetworkTracks(ds, isMajor ? 16 : 10, 26);
      for (const t of extracted) {
        tracks.push({
          id: t.id,
          feedId: t.feedId,
          tier: 'schedule_estimated',
          color: '#f59e0b',
          points: t.points,
        });
      }
    }

    cachedNetworkTracks = {
      generatedAt: nowMs,
      feedCount: gtfsDatasets.size,
      tracks,
    };
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({ generatedAt: nowMs, tracks });
  });

  // Primary viewport-filtered two-tier API endpoint (prevents crashing browser memory)
  app.get('/api/buses', (req, res) => {
    triggerRefreshIfStale();
    pruneExpiredCheckIns();
    const nowMs = Date.now();

    const rawMinLat = Number(req.query.minLat ?? 6);
    const rawMaxLat = Number(req.query.maxLat ?? 38);
    const rawMinLng = Number(req.query.minLng ?? 67);
    const rawMaxLng = Number(req.query.maxLng ?? 98);
    const minLat = Number.isFinite(rawMinLat) ? Math.max(-90, Math.min(90, rawMinLat)) : 6;
    const maxLat = Number.isFinite(rawMaxLat) ? Math.max(-90, Math.min(90, rawMaxLat)) : 38;
    const minLng = Number.isFinite(rawMinLng) ? Math.max(-180, Math.min(180, rawMinLng)) : 67;
    const maxLng = Number.isFinite(rawMaxLng) ? Math.max(-180, Math.min(180, rawMaxLng)) : 98;
    const safeMinLat = Math.min(minLat, maxLat);
    const safeMaxLat = Math.max(minLat, maxLat);
    const safeMinLng = Math.min(minLng, maxLng);
    const safeMaxLng = Math.max(minLng, maxLng);

    const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'all';
    const type: 'all' | 'city' | 'intercity' =
      rawType === 'city' || rawType === 'intercity' ? rawType : 'all';
    const source = typeof req.query.source === 'string' ? req.query.source.trim().toLowerCase() : 'all';
    const rawLimit = Number(req.query.limit ?? 280);
    const limit = Number.isFinite(rawLimit) ? Math.max(10, Math.min(500, Math.round(rawLimit))) : 280;

    const buses = queryCombinedViewportBuses({
      minLat: safeMinLat,
      maxLat: safeMaxLat,
      minLng: safeMinLng,
      maxLng: safeMaxLng,
      type,
      source,
      limit,
      nowMs,
    });
    const summary = getCombinedCountsAndStatuses(nowMs);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTime: nowMs,
      ...summary,
      buses,
      liveVehicles: buses,
      checkIns: Object.fromEntries(checkIns.entries()),
      sponsorships: Object.fromEntries(sponsorships.entries()),
    });
  });

  // Backwards-compatible alias powered by the exact same two-tier engine
  app.get('/api/live/buses', (req, res) => {
    triggerRefreshIfStale();
    pruneExpiredCheckIns();
    const nowMs = Date.now();

    const south = Number(req.query.south);
    const west = Number(req.query.west);
    const north = Number(req.query.north);
    const east = Number(req.query.east);
    const hasValidBbox =
      req.query.south !== undefined &&
      Number.isFinite(south) &&
      Number.isFinite(west) &&
      Number.isFinite(north) &&
      Number.isFinite(east) &&
      north > south &&
      east > west &&
      south >= -90 &&
      north <= 90 &&
      west >= -180 &&
      east <= 180;

    const liveVehicles = queryCombinedViewportBuses({
      minLat: hasValidBbox ? south : 6,
      maxLat: hasValidBbox ? north : 38,
      minLng: hasValidBbox ? west : 67,
      maxLng: hasValidBbox ? east : 98,
      type: 'all',
      source: 'all',
      limit: 320,
      nowMs,
    });
    const summary = getCombinedCountsAndStatuses(nowMs);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTime: nowMs,
      ...summary,
      liveCityCounts: cachedCityCounts,
      liveVehicles,
      checkIns: Object.fromEntries(checkIns.entries()),
      sponsorships: Object.fromEntries(sponsorships.entries()),
    });
  });

  app.post('/api/checkins', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 25)) {
      return res.status(429).json({ error: 'Too many check-ins. Please wait a moment.' });
    }

    const body = req.body ?? {};
    const busId = typeof body.busId === 'string' ? body.busId.trim() : '';
    if (!VALID_ID_RE.test(busId)) {
      return res.status(400).json({ error: 'Invalid bus ID.' });
    }

    const lat =
      typeof body.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90
        ? body.lat
        : undefined;
    const lng =
      typeof body.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180
        ? body.lng
        : undefined;
    const speedKmh =
      typeof body.speedKmh === 'number' && Number.isFinite(body.speedKmh)
        ? Math.max(0, Math.min(140, Math.round(body.speedKmh)))
        : undefined;
    const headingDeg =
      typeof body.headingDeg === 'number' && Number.isFinite(body.headingDeg)
        ? ((body.headingDeg % 360) + 360) % 360
        : undefined;

    const existing = checkIns.get(busId);
    const updated: StoredCheckIn = {
      count: (existing?.count ?? 0) + 1,
      lastReportedAt: Date.now(),
      lat: lat ?? existing?.lat,
      lng: lng ?? existing?.lng,
      speedKmh: speedKmh ?? existing?.speedKmh,
      headingDeg: headingDeg ?? existing?.headingDeg,
    };
    checkIns.set(busId, updated);
    return res.status(201).json({ busId, checkIn: updated });
  });

  app.get('/api/payments/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      razorpayEnabled: Boolean(getRazorpayCredentials()),
      currency: 'INR',
    });
  });

  app.get('/api/sponsorships/market', (_req, res) => {
    let totalMarketValueInr = 0;
    for (const s of sponsorships.values()) {
      totalMarketValueInr += s.bidAmount;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverTime: Date.now(),
      totalOwnedBuses: sponsorships.size,
      totalMarketValueInr,
      baseBidInr: BASE_BID_INR,
      cityBaseBidInr: CITY_BASE_BID_INR,
      bidIncrementInr: BID_INCREMENT_INR,
      paymentsEnabled: Boolean(getRazorpayCredentials()),
      sponsorships: Object.fromEntries(sponsorships.entries()),
      history: bidHistory,
    });
  });

  // Upload latest company advertisement MP4 (validated by ftyp container header, stored in tmpdir)
  fs.mkdirSync(ADS_UPLOAD_DIR, { recursive: true });

  app.post(
    '/api/ads/upload',
    express.raw({
      type: ['video/mp4', 'application/octet-stream'],
      limit: MAX_AD_VIDEO_BYTES,
    }),
    (req, res) => {
      const ip = req.ip || 'unknown';
      if (isRateLimited(ip, 10)) {
        return res.status(429).json({ error: 'Too many uploads. Please wait a minute.' });
      }
      const buf = req.body as Buffer | undefined;
      if (!Buffer.isBuffer(buf) || buf.length < 16) {
        return res.status(400).json({ error: 'Please upload a valid MP4 video file.' });
      }
      if (buf.length > MAX_AD_VIDEO_BYTES) {
        return res.status(413).json({ error: 'MP4 video must be 10 MB or smaller.' });
      }
      // Verify ISO BMFF / MP4 container magic header ('ftyp' at byte offset 4)
      const boxType = buf.subarray(4, 8).toString('ascii');
      if (boxType !== 'ftyp') {
        return res.status(400).json({ error: 'Only valid MP4 video files are supported.' });
      }

      try {
        fs.mkdirSync(ADS_UPLOAD_DIR, { recursive: true });
        // Keep bounded disk usage
        const existingFiles = fs
          .readdirSync(ADS_UPLOAD_DIR)
          .filter((f) => AD_VIDEO_FILENAME_RE.test(f))
          .map((f) => ({
            name: f,
            mtimeMs: fs.statSync(path.join(ADS_UPLOAD_DIR, f)).mtimeMs,
          }))
          .sort((a, b) => a.mtimeMs - b.mtimeMs);
        const referenced = new Set<string>();
        for (const s of sponsorships.values()) {
          const m = s.adVideoUrl ? LOCAL_AD_VIDEO_RE.exec(s.adVideoUrl) : null;
          if (m) referenced.add(m[1]);
        }
        while (existingFiles.length >= MAX_STORED_AD_VIDEOS) {
          const oldestIdx = existingFiles.findIndex((item) => !referenced.has(item.name));
          if (oldestIdx === -1) break;
          const [removed] = existingFiles.splice(oldestIdx, 1);
          fs.rmSync(path.join(ADS_UPLOAD_DIR, removed.name), { force: true });
        }

        const filename = `${crypto.randomUUID()}.mp4`;
        fs.writeFileSync(path.join(ADS_UPLOAD_DIR, filename), buf);
        return res.status(201).json({
          adVideoUrl: `/api/ads/media/${filename}`,
          sizeBytes: buf.length,
        });
      } catch {
        return res.status(500).json({ error: 'Could not save MP4 advertisement.' });
      }
    }
  );

  app.get('/api/ads/media/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!AD_VIDEO_FILENAME_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid media ID.' });
    }
    const filePath = path.join(ADS_UPLOAD_DIR, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Advertisement video not found.' });
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
  });

  function resolveBaseBidForBusId(busId: string): number {
    if (busId.startsWith('city-')) return CITY_BASE_BID_INR;
    if (busId.startsWith('bus-')) return BASE_BID_INR;
    if (busId.startsWith('gtfs-')) {
      for (const [feedId, ds] of gtfsDatasets.entries()) {
        if (busId.startsWith(`gtfs-${feedId}-`)) {
          return ds.serviceKind === 'city' ? CITY_BASE_BID_INR : BASE_BID_INR;
        }
      }
      return BASE_BID_INR;
    }
    if (busId.startsWith('live-')) {
      const liveMatch = cachedAllVehicles.find((v) => v.id === busId);
      if (liveMatch) {
        return liveMatch.serviceKind === 'city' ? CITY_BASE_BID_INR : BASE_BID_INR;
      }
      const feedMatch = PUBLIC_GTFS_FEEDS.find((f) => busId.startsWith(`live-${f.id}-`));
      if (feedMatch) {
        return feedMatch.serviceKind === 'city' ? CITY_BASE_BID_INR : BASE_BID_INR;
      }
    }
    return BASE_BID_INR;
  }

  interface ValidatedSponsorshipInput {
    targetBusIds: string[];
    brandName: string;
    tagline: string;
    color: string;
    bidAmount: number;
    domain: string;
    websiteUrl: string;
    adVideoUrl?: string;
    highestCurrentBid: number;
    previousBrand?: string;
    maxBidCount: number;
    minRequired: number;
  }

  function validateSponsorshipBody(
    body: Record<string, unknown>
  ): { ok: true; data: ValidatedSponsorshipInput } | { ok: false; status: number; error: string; minRequired?: number } {
    const targetBusIds: unknown = body.targetBusIds;
    if (
      !Array.isArray(targetBusIds) ||
      targetBusIds.length === 0 ||
      targetBusIds.length > 30 ||
      !targetBusIds.every((id) => typeof id === 'string' && VALID_ID_RE.test(id))
    ) {
      return { ok: false, status: 400, error: 'Invalid target bus IDs.' };
    }

    const brandName = typeof body.brandName === 'string' ? body.brandName.trim() : '';
    const tagline = typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 100) : '';
    const color = typeof body.color === 'string' ? body.color.trim() : '';
    const rawDomain = typeof body.domain === 'string' && body.domain.trim() ? body.domain : body.websiteUrl;
    const domainInfo = sanitizeSafeDomainAndUrl(rawDomain);
    if (!domainInfo) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid company domain (e.g. yourcompany.com).',
      };
    }
    const rawVideo = typeof body.adVideoUrl === 'string' ? body.adVideoUrl.trim() : '';
    const adVideoUrl = sanitizeSafeVideoUrl(rawVideo);
    if (rawVideo && !adVideoUrl) {
      return {
        ok: false,
        status: 400,
        error: 'Upload an MP4 file or paste a valid public https:// .mp4 video URL.',
      };
    }
    const bidAmount =
      typeof body.bidAmount === 'number' && Number.isFinite(body.bidAmount)
        ? Math.round(body.bidAmount)
        : 0;

    if (brandName.length < 1 || brandName.length > 40) {
      return { ok: false, status: 400, error: 'Company name must be 1–40 characters.' };
    }
    if (!HEX_COLOR_RE.test(color)) {
      return { ok: false, status: 400, error: 'Color must be a 6-digit hex code.' };
    }

    const quote = quoteCurrentBidRequirement(targetBusIds);
    if (bidAmount < quote.minRequired || bidAmount > MAX_BID_INR) {
      return {
        ok: false,
        status: quote.highestCurrentBid > 0 ? 409 : 400,
        error:
          quote.highestCurrentBid > 0
            ? `Outbid required! Held by ${quote.previousBrand} at ₹${quote.highestCurrentBid.toLocaleString('en-IN')}. Minimum takeover bid is ₹${quote.minRequired.toLocaleString('en-IN')}.`
            : `Minimum opening bid is ₹${quote.minRequired.toLocaleString('en-IN')}.`,
        minRequired: quote.minRequired,
      };
    }

    return {
      ok: true,
      data: {
        targetBusIds: [...new Set(targetBusIds)],
        brandName,
        tagline,
        color,
        bidAmount,
        domain: domainInfo.domain,
        websiteUrl: domainInfo.websiteUrl,
        ...(adVideoUrl ? { adVideoUrl } : {}),
        ...quote,
      },
    };
  }

  function quoteCurrentBidRequirement(targetBusIds: string[]) {
    let highestCurrentBid = 0;
    let previousBrand: string | undefined;
    let maxBidCount = 0;
    let openingBaseBid = CITY_BASE_BID_INR;
    for (const id of targetBusIds) {
      const existing = sponsorships.get(id);
      if (existing) {
        if (existing.bidAmount >= highestCurrentBid) {
          highestCurrentBid = existing.bidAmount;
          previousBrand = existing.brandName;
        }
        if (existing.bidCount > maxBidCount) maxBidCount = existing.bidCount;
      }
      const busBaseBid = resolveBaseBidForBusId(id);
      if (busBaseBid > openingBaseBid) openingBaseBid = busBaseBid;
    }
    const minRequired = highestCurrentBid > 0 ? highestCurrentBid + BID_INCREMENT_INR : openingBaseBid;
    return { highestCurrentBid, previousBrand, maxBidCount, minRequired };
  }

  function commitSponsorshipEntry(
    payload: {
      targetBusIds: string[];
      brandName: string;
      tagline: string;
      color: string;
      bidAmount: number;
      domain: string;
      websiteUrl: string;
      adVideoUrl?: string;
    },
    quote: { highestCurrentBid: number; previousBrand?: string; maxBidCount: number },
    paymentId?: string
  ) {
    const now = Date.now();
    const action: 'claim' | 'outbid' = quote.highestCurrentBid > 0 ? 'outbid' : 'claim';
    const entry: StoredSponsor = {
      brandName: payload.brandName,
      tagline: payload.tagline,
      color: payload.color,
      appliedAt: now,
      bidAmount: payload.bidAmount,
      domain: payload.domain,
      websiteUrl: payload.websiteUrl,
      ...(payload.adVideoUrl ? { adVideoUrl: payload.adVideoUrl } : {}),
      bidCount: quote.maxBidCount + 1,
      previousBrand: quote.previousBrand,
      ...(paymentId ? { paymentId } : {}),
    };
    for (const id of payload.targetBusIds) {
      sponsorships.set(id, entry);
    }

    const event: BidHistoryEvent = {
      id: `bid-${now}-${Math.random().toString(36).slice(2, 8)}`,
      busIds: [...payload.targetBusIds],
      primaryBusId: payload.targetBusIds[0],
      brandName: payload.brandName,
      domain: payload.domain,
      ...(payload.adVideoUrl ? { adVideoUrl: payload.adVideoUrl } : {}),
      previousBrand: quote.previousBrand,
      color: payload.color,
      tagline: payload.tagline,
      bidAmount: payload.bidAmount,
      timestamp: now,
      action,
      ...(paymentId ? { paymentId } : {}),
    };
    bidHistory.unshift(event);
    if (bidHistory.length > MAX_BID_HISTORY) bidHistory.length = MAX_BID_HISTORY;

    return {
      appliedCount: payload.targetBusIds.length,
      sponsor: entry,
      event,
      action,
    };
  }

  app.post('/api/payments/razorpay/order', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 15)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }
    const creds = getRazorpayCredentials();
    if (!creds) {
      return res.status(503).json({
        error: 'Razorpay is not configured on the server yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
      });
    }

    const validated = validateSponsorshipBody((req.body ?? {}) as Record<string, unknown>);
    if (!validated.ok) {
      return res.status(validated.status).json({
        error: validated.error,
        ...(validated.minRequired !== undefined ? { minRequired: validated.minRequired } : {}),
      });
    }

    const { data } = validated;
    const amountPaise = inrToPaise(data.bidAmount);
    const receipt = `br_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`.slice(0, 40);
    const basicAuth = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FEED_FETCH_TIMEOUT_MS);
    try {
      const rpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            brand: data.brandName.slice(0, 40),
            domain: data.domain.slice(0, 60),
            buses: data.targetBusIds.slice(0, 6).join(',').slice(0, 200),
          },
        }),
        signal: controller.signal,
      });
      const rpJson = (await rpRes.json().catch(() => ({}))) as {
        id?: string;
        amount?: number;
        currency?: string;
        error?: { description?: string };
      };
      if (!rpRes.ok || !isValidRazorpayOrderId(rpJson.id)) {
        return res.status(502).json({
          error: rpJson.error?.description || 'Could not create Razorpay payment order.',
        });
      }

      prunePendingOrders();
      pendingRazorpayOrders.set(rpJson.id, {
        orderId: rpJson.id,
        targetBusIds: data.targetBusIds,
        brandName: data.brandName,
        tagline: data.tagline,
        color: data.color,
        bidAmount: data.bidAmount,
        amountPaise,
        domain: data.domain,
        websiteUrl: data.websiteUrl,
        ...(data.adVideoUrl ? { adVideoUrl: data.adVideoUrl } : {}),
        createdAt: Date.now(),
        consumed: false,
      });

      return res.status(201).json({
        orderId: rpJson.id,
        amount: amountPaise,
        currency: 'INR',
        keyId: creds.keyId,
        bidAmount: data.bidAmount,
        busCount: data.targetBusIds.length,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to reach Razorpay. Please try again.' });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/api/payments/razorpay/verify', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 20)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }
    const creds = getRazorpayCredentials();
    if (!creds) {
      return res.status(503).json({
        error: 'Razorpay is not configured on the server.',
      });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const orderId = body.razorpay_order_id;
    const paymentId = body.razorpay_payment_id;
    const signature = body.razorpay_signature;

    if (!isValidRazorpayOrderId(orderId) || !isValidRazorpayPaymentId(paymentId)) {
      return res.status(400).json({ error: 'Invalid payment confirmation identifiers.' });
    }
    if (!verifyRazorpaySignature(orderId, paymentId, signature, creds.keySecret)) {
      return res.status(400).json({ error: 'Payment signature verification failed.' });
    }

    prunePendingOrders();
    const pending = pendingRazorpayOrders.get(orderId);
    if (!pending) {
      return res.status(404).json({
        error: 'Payment order expired or was not found. Contact support with your payment ID.',
        paymentId,
      });
    }

    if (pending.consumed && pending.appliedResult) {
      return res.status(200).json(pending.appliedResult);
    }
    if (pending.consumed) {
      return res.status(409).json({
        error: 'This payment order has already been processed.',
        paymentId,
      });
    }

    const quote = quoteCurrentBidRequirement(pending.targetBusIds);
    if (pending.bidAmount < quote.minRequired) {
      pending.consumed = true;
      return res.status(409).json({
        error: `Another brand outbid this slot while checkout was open (new min ₹${quote.minRequired.toLocaleString('en-IN')}). Save payment ID ${paymentId} for refund support.`,
        paymentId,
        minRequired: quote.minRequired,
      });
    }

    const committed = commitSponsorshipEntry(pending, quote, paymentId);
    const result = { ...committed, paymentId };
    pending.consumed = true;
    pending.appliedResult = result;

    return res.status(201).json(result);
  });

  app.post('/api/sponsorships', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 15)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }

    return res.status(402).json({
      error: getRazorpayCredentials()
        ? 'Payment via Razorpay Checkout is required before an ad can be placed on a bus.'
        : 'Payment is required, but Razorpay keys are not configured on this server yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets (or Render Environment).',
    });
  });

  app.get('/api/download/project.zip', (_req, res) => {
    const candidates = [
      path.resolve(__dirname, 'public', 'busradar-india.zip'),
      path.resolve(__dirname, 'dist', 'busradar-india.zip'),
    ];
    const zipPath = candidates.find((p) => fs.existsSync(p));
    if (!zipPath) {
      return res.status(404).json({ error: 'Project archive not found.' });
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="busradar-india.zip"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(zipPath);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BusRadar India server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BusRadar India server:', err);
  process.exit(1);
});
