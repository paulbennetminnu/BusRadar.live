import type { CorridorRegion, OperatorCode, ServiceKind } from '../types/bus';

export const INDIA_GTFS_CATALOG_URLS = [
  'https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/feeds.json',
  'https://maps.reclaim.city/gtfs/feeds.json',
] as const;

export const ALLOWED_GTFS_HOSTS = new Set([
  'maps.reclaim.city',
  'raw.githubusercontent.com',
]);

export function isAllowedGtfsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_GTFS_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface IndiaGtfsCatalogEntry {
  id: string;
  name: string;
  state: string;
  path?: string;
  download?: string;
  mirror?: string;
  modes?: string[];
  agencies?: string[];
  routes?: number;
  stops?: number;
  trips?: number;
  shapes?: number;
  service_start?: string;
  service_end?: string;
  bytes?: number | null;
  realtime?: {
    vehicle_positions?: string;
    trip_updates?: string;
    status?: string;
  };
}

export interface IndiaGtfsCatalog {
  generated?: string;
  repository?: string;
  feeds: IndiaGtfsCatalogEntry[];
}

export interface ScheduleFeedConfig {
  id: string;
  operatorCode: OperatorCode;
  operatorName: string;
  serviceKind: ServiceKind;
  region: CorridorRegion;
  highwayLabel: string;
  cityId?: string;
  cityName?: string;
  /** Default fallback mirror URL if catalog fetch is temporarily unavailable */
  fallbackZipUrl?: string;
  /** Max bytes accepted for zip download (prevents OOM on huge archives) */
  maxZipBytes: number;
  /** Max number of simultaneous active trips returned per feed in viewport queries */
  sampleLimit: number;
}

/**
 * Default real static GTFS feeds ingested from India_GTFS for Tier 2
 * (Schedule-Estimated, TrainRadar-style IST road-shape interpolation).
 *
 * The core 5 requested networks (APSRTC, Bengaluru BMTC, Delhi DTC, KSRTC, GSRTC)
 * are split cleanly by capability:
 * - APSRTC, Bengaluru BMTC, Delhi DTC stream Tier 1 Live GPS via GTFS-Realtime.
 * - KSRTC (Karnataka) and GSRTC (Gujarat) have no public GTFS-RT feed, so we run
 *   real Tier 2 schedule interpolation from their India_GTFS trips/stop_times/shapes.
 *
 * Adding more states from India_GTFS is as simple as adding their feed ID to
 * EXTRA_SCHEDULE_FEED_IDS or setting the GTFS_EXTRA_FEEDS env var (comma-separated).
 */
export const DEFAULT_SCHEDULE_FEEDS: ScheduleFeedConfig[] = [
  // South
  {
    id: 'ksrtc',
    operatorCode: 'KSRTC',
    operatorName: 'Karnataka KSRTC',
    serviceKind: 'intercity',
    region: 'South',
    highwayLabel: 'Karnataka Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/ksrtc.zip',
    maxZipBytes: 15 * 1024 * 1024,
    sampleLimit: 45,
  },
  {
    id: 'tnstc',
    operatorCode: 'TNSTC',
    operatorName: 'Tamil Nadu TNSTC',
    serviceKind: 'intercity',
    region: 'South',
    highwayLabel: 'Tamil Nadu Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/tnstc.zip',
    maxZipBytes: 12 * 1024 * 1024,
    sampleLimit: 40,
  },
  {
    id: 'kochi',
    operatorCode: 'KMRL',
    operatorName: 'Kochi City',
    serviceKind: 'city',
    region: 'South',
    highwayLabel: 'Kochi City Network',
    cityId: 'kochi',
    cityName: 'Kochi',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/kochi.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  // West
  {
    id: 'gsrtc',
    operatorCode: 'GSRTC',
    operatorName: 'Gujarat GSRTC',
    serviceKind: 'intercity',
    region: 'West',
    highwayLabel: 'Gujarat Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/gsrtc.zip',
    maxZipBytes: 15 * 1024 * 1024,
    sampleLimit: 45,
  },
  {
    id: 'msrtc',
    operatorCode: 'MSRTC',
    operatorName: 'Maharashtra MSRTC',
    serviceKind: 'intercity',
    region: 'West',
    highwayLabel: 'Maharashtra Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/msrtc.zip',
    maxZipBytes: 12 * 1024 * 1024,
    sampleLimit: 45,
  },
  // North
  {
    id: 'jksrtc',
    operatorCode: 'JKSRTC',
    operatorName: 'J&K JKRTC',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'J&K Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/jksrtc.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'utc',
    operatorCode: 'UTC',
    operatorName: 'Uttarakhand UTC',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'Uttarakhand Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/utc.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'rjrtc',
    operatorCode: 'RSRTC',
    operatorName: 'Rajasthan RSRTC',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'Rajasthan Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/rjrtc.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'punbus',
    operatorCode: 'PRTC',
    operatorName: 'Punjab PUNBUS',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'Punjab Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/punbus.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'jaipur',
    operatorCode: 'JCTSL',
    operatorName: 'Jaipur JCTSL',
    serviceKind: 'city',
    region: 'North',
    highwayLabel: 'Jaipur City Network',
    cityId: 'jaipur',
    cityName: 'Jaipur',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/jaipur.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'lucknow',
    operatorCode: 'LCTSL',
    operatorName: 'Lucknow LCTSL',
    serviceKind: 'city',
    region: 'North',
    highwayLabel: 'Lucknow City Network',
    cityId: 'lucknow',
    cityName: 'Lucknow',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/lucknow.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 20,
  },
  // Central
  {
    id: 'indore',
    operatorCode: 'AICTSL',
    operatorName: 'Indore AICTSL',
    serviceKind: 'city',
    region: 'Central',
    highwayLabel: 'Indore City Network',
    cityId: 'indore',
    cityName: 'Indore',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/indore.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 20,
  },
  // East
  {
    id: 'bsrtc',
    operatorCode: 'BSRTC',
    operatorName: 'Bihar BSRTC',
    serviceKind: 'intercity',
    region: 'East',
    highwayLabel: 'Bihar Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/bsrtc.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'wbtc',
    operatorCode: 'WBTC',
    operatorName: 'West Bengal WBTC',
    serviceKind: 'intercity',
    region: 'East',
    highwayLabel: 'West Bengal Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/wbtc.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 25,
  },
  // Northeast
  {
    id: 'astc',
    operatorCode: 'ASTC',
    operatorName: 'Assam ASTC',
    serviceKind: 'intercity',
    region: 'Northeast',
    highwayLabel: 'Assam Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/astc.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'apsts',
    operatorCode: 'APSTS',
    operatorName: 'Arunachal APSTS',
    serviceKind: 'intercity',
    region: 'Northeast',
    highwayLabel: 'Northeast Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/apsts.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 25,
  },
  {
    id: 'guwahati',
    operatorCode: 'ASTC',
    operatorName: 'Guwahati City',
    serviceKind: 'city',
    region: 'Northeast',
    highwayLabel: 'Guwahati City Network',
    cityId: 'guwahati',
    cityName: 'Guwahati',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/guwahati.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 20,
  },
  // Additional state & regional feeds to eliminate empty states across India
  {
    id: 'hrtc',
    operatorCode: 'HRTC',
    operatorName: 'Himachal HRTC',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'Himachal Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/hrtc.zip',
    maxZipBytes: 10 * 1024 * 1024,
    sampleLimit: 30,
  },
  {
    id: 'pepsu',
    operatorCode: 'PRTC',
    operatorName: 'Punjab PRTC',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'Punjab Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/pepsu.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'srinagar',
    operatorCode: 'JKSRTC',
    operatorName: 'Srinagar Smart City',
    serviceKind: 'city',
    region: 'North',
    highwayLabel: 'Srinagar City Network',
    cityId: 'srinagar',
    cityName: 'Srinagar',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/srinagar.zip',
    maxZipBytes: 6 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'goa',
    operatorCode: 'KTCL',
    operatorName: 'Goa Kadamba',
    serviceKind: 'intercity',
    region: 'West',
    highwayLabel: 'Goa Konkan Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/goa.zip',
    maxZipBytes: 10 * 1024 * 1024,
    sampleLimit: 30,
  },
  {
    id: 'nagpur',
    operatorCode: 'AAPLI',
    operatorName: 'Nagpur Aapli Bus',
    serviceKind: 'city',
    region: 'West',
    highwayLabel: 'Nagpur City Network',
    cityId: 'nagpur',
    cityName: 'Nagpur',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/nagpur.zip',
    maxZipBytes: 8 * 1024 * 1024,
    sampleLimit: 24,
  },
  {
    id: 'bhopal',
    operatorCode: 'BCLL',
    operatorName: 'Bhopal BCLL',
    serviceKind: 'city',
    region: 'Central',
    highwayLabel: 'Bhopal City Network',
    cityId: 'bhopal',
    cityName: 'Bhopal',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/bhopal.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'jabalpur',
    operatorCode: 'PRIVATE',
    operatorName: 'Jabalpur City Bus',
    serviceKind: 'intercity',
    region: 'Central',
    highwayLabel: 'MP Central Routes',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/jabalpur.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'varanasi',
    operatorCode: 'VCTSL',
    operatorName: 'Varanasi City Bus',
    serviceKind: 'city',
    region: 'North',
    highwayLabel: 'Varanasi City Network',
    cityId: 'varanasi',
    cityName: 'Varanasi',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/varanasi.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'kanpur',
    operatorCode: 'UPSRTC',
    operatorName: 'Kanpur City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Kanpur Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/kanpur.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
  {
    id: 'agra',
    operatorCode: 'UPSRTC',
    operatorName: 'Agra City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Agra Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/agra.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
  {
    id: 'prayagraj',
    operatorCode: 'UPSRTC',
    operatorName: 'Prayagraj City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Prayagraj Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/prayagraj.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
  {
    id: 'jhansi',
    operatorCode: 'UPSRTC',
    operatorName: 'Jhansi City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Jhansi Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/jhansi.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 14,
  },
  {
    id: 'ayodhya',
    operatorCode: 'UPSRTC',
    operatorName: 'Ayodhya City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Ayodhya Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/ayodhya.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 14,
  },
  {
    id: 'gorakhpur',
    operatorCode: 'UPSRTC',
    operatorName: 'Gorakhpur City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'UP Gorakhpur Corridor',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/gorakhpur.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 14,
  },
  {
    id: 'patna',
    operatorCode: 'BSRTC',
    operatorName: 'Patna City Bus',
    serviceKind: 'city',
    region: 'East',
    highwayLabel: 'Patna City Network',
    cityId: 'patna',
    cityName: 'Patna',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/patna.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 20,
  },
  {
    id: 'udaipur',
    operatorCode: 'RSRTC',
    operatorName: 'Udaipur City Bus',
    serviceKind: 'intercity',
    region: 'North',
    highwayLabel: 'South Rajasthan Routes',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/udaipur.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
  {
    id: 'rourkela',
    operatorCode: 'OSRTC',
    operatorName: 'Rourkela City Bus',
    serviceKind: 'intercity',
    region: 'East',
    highwayLabel: 'NW Odisha Routes',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/rourkela.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 18,
  },
  {
    id: 'snt',
    operatorCode: 'SNT',
    operatorName: 'Sikkim SNT',
    serviceKind: 'intercity',
    region: 'Northeast',
    highwayLabel: 'Sikkim Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/snt.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 18,
  },
  {
    id: 'manipur-mst',
    operatorCode: 'MST',
    operatorName: 'Manipur MST',
    serviceKind: 'intercity',
    region: 'Northeast',
    highwayLabel: 'Manipur Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/manipur-mst.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
  {
    id: 'mizoram-mst',
    operatorCode: 'MST',
    operatorName: 'Mizoram MST',
    serviceKind: 'intercity',
    region: 'Northeast',
    highwayLabel: 'Mizoram Highways',
    fallbackZipUrl: 'https://maps.reclaim.city/gtfs/mizoram-mst.zip',
    maxZipBytes: 4 * 1024 * 1024,
    sampleLimit: 16,
  },
];

export const CORE_NETWORK_IDS = [
  'apsrtc',
  'bengaluru',
  'delhi',
  'ksrtc',
  'gsrtc',
  'msrtc',
  'tnstc',
  'bsrtc',
  'wbtc',
  'astc',
  'jksrtc',
  'utc',
  'rjrtc',
] as const;

const STATE_TO_REGION: Record<string, CorridorRegion> = {
  'Andhra Pradesh': 'South',
  Telangana: 'South',
  Karnataka: 'South',
  'Tamil Nadu': 'South',
  Kerala: 'South',
  Puducherry: 'South',
  Maharashtra: 'West',
  Gujarat: 'West',
  Goa: 'West',
  Rajasthan: 'North',
  Delhi: 'North',
  Haryana: 'North',
  Punjab: 'North',
  Chandigarh: 'North',
  'Himachal Pradesh': 'North',
  'Jammu and Kashmir': 'North',
  Ladakh: 'North',
  Uttarakhand: 'North',
  'Uttar Pradesh': 'North',
  'Madhya Pradesh': 'Central',
  Chhattisgarh: 'Central',
  'West Bengal': 'East',
  Odisha: 'East',
  Bihar: 'East',
  Jharkhand: 'East',
  Assam: 'Northeast',
  'Arunachal Pradesh': 'Northeast',
  Manipur: 'Northeast',
  Meghalaya: 'Northeast',
  Mizoram: 'Northeast',
  Nagaland: 'Northeast',
  Sikkim: 'Northeast',
  Tripura: 'Northeast',
};

export function inferRegionFromState(state?: string): CorridorRegion {
  if (!state) return 'Central';
  return STATE_TO_REGION[state.trim()] ?? 'Central';
}

export function inferOperatorCodeFromFeedId(feedId: string): OperatorCode {
  const lower = feedId.toLowerCase();
  if (lower.includes('apsrtc')) return 'APSRTC';
  if (lower.includes('tgsrtc')) return 'TGSRTC';
  if (lower.includes('ksrtc') && !lower.includes('kerala')) return 'KSRTC';
  if (lower.includes('kerala')) return 'KER_RTC';
  if (lower.includes('gsrtc')) return 'GSRTC';
  if (lower.includes('jksrtc')) return 'JKSRTC';
  if (lower.includes('msrtc')) return 'MSRTC';
  if (lower.includes('rsrtc')) return 'RSRTC';
  if (lower.includes('upsrtc')) return 'UPSRTC';
  if (lower.includes('hrtc')) return 'HRTC';
  if (lower.includes('prtc')) return 'PRTC';
  if (lower.includes('osrtc')) return 'OSRTC';
  if (lower.includes('bsrtc')) return 'BSRTC';
  if (lower.includes('astc')) return 'ASTC';
  if (lower.includes('wbtc')) return 'WBTC';
  if (lower.includes('bengaluru') || lower.includes('bmtc')) return 'BMTC';
  if (lower.includes('delhi') || lower.includes('dtc')) return 'DTC';
  if (lower.includes('mtc')) return 'MTC';
  if (lower.includes('mumbai') || lower.includes('best')) return 'BEST';
  if (lower.includes('amts') || lower.includes('ahmedabad')) return 'AMTS';
  if (lower.includes('tricity') || lower.includes('ctu')) return 'CTU';
  if (lower.includes('hr')) return 'HR';
  if (lower.includes('gurugram')) return 'GMCBL';
  return 'PRIVATE';
}

export function resolveConfiguredScheduleFeeds(
  catalog: IndiaGtfsCatalog | null,
  extraEnv = process.env.GTFS_EXTRA_FEEDS
): ScheduleFeedConfig[] {
  const configs: ScheduleFeedConfig[] = [...DEFAULT_SCHEDULE_FEEDS];
  const seen = new Set(configs.map((c) => c.id));
  const extraIds = (extraEnv || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9_-]{2,40}$/.test(s));

  for (const id of extraIds) {
    if (seen.has(id)) continue;
    const entry = catalog?.feeds.find((f) => f.id.toLowerCase() === id);
    if (!entry) continue;
    if (entry.modes && !entry.modes.includes('bus')) continue;
    if (typeof entry.bytes === 'number' && entry.bytes > 20 * 1024 * 1024) continue;
    const zipUrl =
      entry.mirror && isAllowedGtfsUrl(entry.mirror)
        ? entry.mirror
        : entry.download && isAllowedGtfsUrl(entry.download)
          ? entry.download
          : undefined;
    if (!zipUrl) continue;
    seen.add(id);
    configs.push({
      id: entry.id,
      operatorCode: inferOperatorCodeFromFeedId(entry.id),
      operatorName: entry.name.split('(')[0].trim().slice(0, 36),
      serviceKind: /statewide|rtc|sts|roadways/i.test(entry.name) ? 'intercity' : 'city',
      region: inferRegionFromState(entry.state),
      highwayLabel: `${entry.state} GTFS`,
      fallbackZipUrl: zipUrl,
      maxZipBytes: 20 * 1024 * 1024,
      sampleLimit: 32,
    });
  }
  return configs;
}

export function resolveCatalogZipUrl(
  config: ScheduleFeedConfig,
  catalog: IndiaGtfsCatalog | null
): string | null {
  const entry = catalog?.feeds.find((f) => f.id === config.id);
  const candidates = [entry?.mirror, entry?.download, config.fallbackZipUrl];
  for (const c of candidates) {
    if (typeof c === 'string' && isAllowedGtfsUrl(c)) return c;
  }
  return null;
}

/** Parses one RFC-4180 CSV line (handles quoted commas and escaped quotes). */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else if (ch !== '\r') {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** Parses GTFS HH:MM:SS time (supports values >= 24:00:00 for overnight trips). */
export function parseGtfsTimeSec(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = match[3] ? Number(match[3]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s) || m > 59 || s > 59) {
    return null;
  }
  return h * 3600 + m * 60 + s;
}

export function formatSecToClock(totalSec: number): string {
  const normalized = ((Math.floor(totalSec) % 86400) + 86400) % 86400;
  const h = Math.floor(normalized / 3600);
  const m = Math.floor((normalized % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface IstTimeParts {
  /** YYYYMMDD in Asia/Kolkata (UTC+05:30) */
  dateYmd: string;
  /** Previous day YYYYMMDD for overnight (>24:00:00) GTFS trips */
  prevDateYmd: string;
  /** 0 = Sunday .. 6 = Saturday */
  dayIndex: number;
  /** 0 = Sunday .. 6 = Saturday for previous day */
  prevDayIndex: number;
  /** Seconds since midnight IST (0..86399) */
  secondsSinceMidnight: number;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function formatUtcYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

/** Computes exact Asia/Kolkata (IST, UTC+5:30) wall-clock date and seconds since midnight. */
export function getIstNowParts(nowMs = Date.now()): IstTimeParts {
  const istDate = new Date(nowMs + IST_OFFSET_MS);
  const prevIstDate = new Date(nowMs + IST_OFFSET_MS - 86_400_000);
  const secondsSinceMidnight =
    istDate.getUTCHours() * 3600 +
    istDate.getUTCMinutes() * 60 +
    istDate.getUTCSeconds();
  return {
    dateYmd: formatUtcYmd(istDate),
    prevDateYmd: formatUtcYmd(prevIstDate),
    dayIndex: istDate.getUTCDay(),
    prevDayIndex: prevIstDate.getUTCDay(),
    secondsSinceMidnight,
  };
}
