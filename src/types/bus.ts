export type DataSource = 'operator_gps' | 'rider_confirmed' | 'schedule_estimated';

export type FilterSource = 'all' | DataSource | 'sponsored';

export type ServiceKind = 'intercity' | 'city';

export type ModeFilter = 'all' | 'intercity' | 'city';

export type CorridorRegion = 'South' | 'West' | 'North' | 'Central' | 'East' | 'Northeast';

export type CityNetworkId =
  | 'vijayawada'
  | 'hyderabad'
  | 'pune'
  | 'bengaluru'
  | 'delhi'
  | 'mumbai'
  | 'chennai'
  | 'kochi'
  | 'jaipur'
  | 'chandigarh'
  | 'lucknow'
  | 'ahmedabad'
  | 'surat'
  | 'indore'
  | 'nagpur'
  | 'kolkata'
  | 'bhubaneswar'
  | 'guwahati'
  | 'bhopal'
  | 'patna'
  | 'srinagar'
  | 'varanasi'
  | 'goa';

export type OperatorCode =
  | 'APSRTC'
  | 'TSRTC'
  | 'TGSRTC'
  | 'KSRTC'
  | 'TNSTC'
  | 'KER_RTC'
  | 'MSRTC'
  | 'GSRTC'
  | 'RSRTC'
  | 'UPSRTC'
  | 'HRTC'
  | 'PRTC'
  | 'JKSRTC'
  | 'WBTC'
  | 'OSRTC'
  | 'BSRTC'
  | 'ASTC'
  | 'PMPML'
  | 'BMTC'
  | 'DTC'
  | 'BEST'
  | 'MTC'
  | 'KMRL'
  | 'JCTSL'
  | 'CTU'
  | 'LCTSL'
  | 'AMTS'
  | 'SITILINK'
  | 'AICTSL'
  | 'AAPLI'
  | 'CRUT'
  | 'HR'
  | 'GMCBL'
  | 'UTC'
  | 'APSTS'
  | 'KTCL'
  | 'SNT'
  | 'MST'
  | 'BCLL'
  | 'VCTSL'
  | 'PRIVATE';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface CorridorStop {
  id: string;
  name: string;
  shortCode: string;
  lat: number;
  lng: number;
  /** Distance from route start in kilometers (computed from polyline projection) */
  kmFromStart: number;
  isMajorHub?: boolean;
}

export interface CorridorDefinition {
  id: string;
  name: string;
  highway: string;
  regionLabel: string;
  region: CorridorRegion;
  color: string;
  /** Ordered coordinates from origin hub to destination hub */
  points: [number, number][];
  stops: Omit<CorridorStop, 'kmFromStart'>[];
  /** Suggested center & zoom for quick focus */
  focusCenter: [number, number];
  focusZoom: number;
}

export interface ComputedCorridor extends Omit<CorridorDefinition, 'stops'> {
  stops: CorridorStop[];
  cumulativeKm: number[];
  totalKm: number;
}

export interface CityRouteTemplate {
  id: string;
  routeNumber: string;
  name: string;
  frequencyMin: number;
  points: [number, number][];
  stops: Omit<CorridorStop, 'kmFromStart'>[];
}

export interface CityNetworkDefinition {
  id: CityNetworkId;
  name: string;
  operatorCode: OperatorCode;
  operatorName: string;
  classes: string[];
  color: string;
  center: [number, number];
  focusZoom: number;
  busCount: number;
  speedRange: [number, number];
  routes: CityRouteTemplate[];
}

export interface ComputedCityRoute extends Omit<CityRouteTemplate, 'stops'> {
  cityId: CityNetworkId;
  cityName: string;
  color: string;
  stops: CorridorStop[];
  cumulativeKm: number[];
  totalKm: number;
}

export interface CityHubAnchor {
  id: CityNetworkId;
  name: string;
  operatorCode: OperatorCode;
  operatorName: string;
  color: string;
  center: [number, number];
  focusZoom: number;
}

export interface CityClusterSummary {
  id: CityNetworkId;
  name: string;
  operatorName: string;
  center: [number, number];
  focusZoom: number;
  color: string;
  count: number;
  sponsoredCount: number;
}

export interface ReliabilityMetrics {
  score: number; // 0 - 100
  avgDelayMin: number;
  etaConfidence: 'High' | 'Medium' | 'Low';
  verificationPct: number; // 0 - 100
}

export interface CrewProfile {
  optedIn: true;
  initials: string;
  experienceBadge: string;
  yearsExperience: number;
  riderRating: number;
  verifiedTrips: number;
  roleLabel: string;
}

export interface SponsorLivery {
  brandName: string;
  tagline: string;
  color: string;
  appliedAt: number;
  /** Current highest bid amount in INR (permanent until outbid) */
  bidAmount?: number;
  /** Normalized display domain (e.g. yourcompany.com) */
  domain?: string;
  /** Required HTTPS company landing URL */
  websiteUrl?: string;
  /** Latest company advertisement in MP4 format (uploaded or HTTPS URL) */
  adVideoUrl?: string;
  /** Total times this bus slot has been claimed/outbid */
  bidCount?: number;
  /** Previous holder brand name when outbid */
  previousBrand?: string;
  /** Verified Razorpay payment reference when paid live */
  paymentId?: string;
}

export interface AdBidEvent {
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

export interface AdMarketResponse {
  serverTime: number;
  totalOwnedBuses: number;
  totalMarketValueInr: number;
  baseBidInr: number;
  cityBaseBidInr?: number;
  bidIncrementInr: number;
  paymentsEnabled?: boolean;
  sponsorships: Record<string, SponsorLivery>;
  history: AdBidEvent[];
}

export interface BusState {
  id: string;
  serviceKind: ServiceKind;
  serviceNumber: string;
  operatorCode: OperatorCode;
  operatorName: string;
  busClass: string;
  corridorId: string;
  corridorLabel: string;
  highway: string;
  region: CorridorRegion;
  /** Present on city buses */
  cityId?: CityNetworkId;
  cityName?: string;
  routeFrequencyMin?: number;
  /** +1 forward along route points, -1 reverse */
  direction: 1 | -1;
  /** Current distance along forward route in km (0..totalKm) */
  distanceKm: number;
  /** Cruising speed in km/h */
  speedKmh: number;
  /** Current heading in degrees clockwise from north (0..360) */
  headingDeg: number;
  /** Current geographic coordinates */
  position: LatLng;
  /** Data source confidence badge */
  dataSource: DataSource;
  /** Number of simulated rider check-ins on this trip */
  checkInCount: number;
  /** Whether current user has checked in to this bus */
  userCheckedIn: boolean;
  /** Reliability score breakdown */
  reliability: ReliabilityMetrics;
  /** Strictly opt-in operator-submitted crew profile */
  crew: CrewProfile | null;
  /** Optional corridor/route sponsorship livery */
  sponsor: SponsorLivery | null;
  /** Scheduled delay offset in minutes (positive = late, negative = early) */
  delayMin: number;
  /** Timestamp (ms) of last live livery change for animation trigger */
  liveryUpdatedAt?: number;
  /** Real GTFS / GTFS-RT metadata when backed by a live or timetable operator feed */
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
  tier?: 'live_gps' | 'schedule_estimated';
  stopsCount?: number;
  depot?: string;
  lastUpdatedAt?: number;
  sourceFeed?: string;
}

export interface LiveRouteStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  minFromStart: number;
}

export interface LiveRouteInfoResponse {
  available: boolean;
  route: string;
  originName: string;
  destinationName: string;
  stopsCount: number;
  runMin?: number;
  firstTime?: string;
  lastTime?: string;
  stops: LiveRouteStop[];
  /** Optional thinned road polyline from GTFS shapes.txt */
  shapePoints?: [number, number][];
}

export interface TimelineStopStatus {
  stop: CorridorStop;
  status: 'completed' | 'current' | 'upcoming';
  distanceDeltaKm: number;
  etaMinutes: number;
  etaLabel: string;
}

export interface NearbyCityOption {
  id: string;
  name: string;
  state: string;
  lat: number;
  lng: number;
  corridorHint: string;
}

export interface NearbyBusMatch {
  bus: BusState;
  distanceKm: number;
  bearingFromUserDeg: number;
  cardinalDirection: string;
  busHeadingCardinal: string;
  etaMinutes: number;
  originName: string;
  destinationName: string;
  nextStopName: string;
}

export interface SponsorPreset {
  id: string;
  brandName: string;
  tagline: string;
  color: string;
  category: string;
}

export interface LiveFeedStatusItem {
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

export interface LiveVehicleRecord {
  id: string;
  serviceKind: ServiceKind;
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
  tier?: 'live_gps' | 'schedule_estimated';
  stopsCount?: number;
  depot?: string;
  operatorCode: OperatorCode;
  operatorName: string;
  busClass: string;
  cityId?: CityNetworkId;
  cityName?: string;
  corridorId: string;
  corridorLabel: string;
  highway: string;
  region: CorridorRegion;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  timestamp: number;
  sourceFeed: string;
}

export interface LiveFeedsResponse {
  serverTime: number;
  totalIndexedVehicles?: number;
  totalLiveGpsVehicles?: number;
  totalScheduleEstimatedVehicles?: number;
  totalMovingVehicles?: number;
  catalogCount?: number;
  scheduleFeedCount?: number;
  liveCityCounts?: Record<string, number>;
  liveServiceKindCounts?: { intercity: number; city: number };
  feeds: LiveFeedStatusItem[];
  liveVehicles: LiveVehicleRecord[];
  checkIns: Record<
    string,
    {
      count: number;
      lastReportedAt: number;
      lat?: number;
      lng?: number;
      speedKmh?: number;
      headingDeg?: number;
    }
  >;
  sponsorships: Record<string, SponsorLivery>;
}

export interface BusesViewportResponse extends Omit<LiveFeedsResponse, 'liveVehicles'> {
  buses: LiveVehicleRecord[];
  liveVehicles?: LiveVehicleRecord[];
}

export interface NetworkTrackItem {
  id: string;
  feedId: string;
  tier: 'schedule_estimated' | 'live_gps';
  color: string;
  points: [number, number][];
}

export interface NetworkTracksResponse {
  generatedAt: number;
  tracks: NetworkTrackItem[];
}

