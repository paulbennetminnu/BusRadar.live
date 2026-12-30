import type { CorridorDefinition, CorridorRegion, NearbyCityOption, SponsorPreset } from '../types/bus';

export const REGION_VIEWS: { id: CorridorRegion | 'All'; label: string; center: [number, number]; zoom: number }[] = [
  { id: 'All', label: 'All India', center: [22.2, 79.8], zoom: 5 },
  { id: 'South', label: 'South', center: [14.2, 77.8], zoom: 6 },
  { id: 'West', label: 'West', center: [21.2, 72.8], zoom: 6 },
  { id: 'North', label: 'North', center: [29.4, 76.6], zoom: 6 },
  { id: 'Central', label: 'Central', center: [22.6, 79.4], zoom: 6 },
  { id: 'East', label: 'East', center: [20.6, 85.8], zoom: 7 },
  { id: 'Northeast', label: 'Northeast', center: [26.4, 88.2], zoom: 7 },
];

/**
 * All invented/hardcoded highway corridors have been removed.
 * Live routes, stops, and road shapes are sourced exclusively from India_GTFS
 * (real static GTFS zips + real-time GTFS-RT feeds via maps.reclaim.city).
 */
export const CORRIDOR_DEFINITIONS: CorridorDefinition[] = [];

export const DEMO_CITIES: NearbyCityOption[] = [
  { id: 'vijayawada', name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648, corridorHint: 'APSRTC Live GPS' },
  { id: 'hyderabad', name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, corridorHint: 'TGSRTC Live GPS' },
  { id: 'bengaluru', name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, corridorHint: 'BMTC Live GPS · KSRTC GTFS' },
  { id: 'mysuru', name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lng: 76.6394, corridorHint: 'KSRTC GTFS Schedule' },
  { id: 'chennai', name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, corridorHint: 'MTC Live GPS' },
  { id: 'mumbai', name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, corridorHint: 'BEST Live GPS' },
  { id: 'ahmedabad', name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, corridorHint: 'AMTS Live GPS · GSRTC GTFS' },
  { id: 'surat', name: 'Surat', state: 'Gujarat', lat: 21.1702, lng: 72.8311, corridorHint: 'GSRTC GTFS Schedule' },
  { id: 'rajkot', name: 'Rajkot', state: 'Gujarat', lat: 22.3039, lng: 70.8022, corridorHint: 'GSRTC GTFS Schedule' },
  { id: 'delhi', name: 'Delhi', state: 'NCR', lat: 28.6139, lng: 77.209, corridorHint: 'DTC Live GPS' },
  { id: 'gurugram', name: 'Gurugram', state: 'Haryana', lat: 28.4595, lng: 77.0266, corridorHint: 'HR · GMCBL Live GPS' },
  { id: 'chandigarh', name: 'Chandigarh', state: 'UT', lat: 30.7333, lng: 76.7794, corridorHint: 'CTU Tricity Live GPS' },
  { id: 'bhubaneswar', name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lng: 85.8245, corridorHint: 'OSRTC Live GPS' },
];

export const SPONSOR_PRESETS: SponsorPreset[] = [
  {
    id: 'godavari-coffee',
    brandName: 'Godavari Roasters',
    tagline: 'Fresh highway filter coffee at rest stops',
    color: '#f43f5e',
    category: 'Cafe Chain',
  },
  {
    id: 'deccan-ev',
    brandName: 'Deccan Charge',
    tagline: 'Fast EV charging plazas across national highways',
    color: '#e879f9',
    category: 'Mobility',
  },
  {
    id: 'spice-route',
    brandName: 'Kora Tiffins',
    tagline: 'Open 24×7 highway tiffins near bus stands',
    color: '#22d3ee',
    category: 'Dining',
  },
  {
    id: 'sahyadri-stays',
    brandName: 'Highway Express Inn',
    tagline: 'Clean transit lounges for overnight riders',
    color: '#facc15',
    category: 'Hospitality',
  },
];

export const DATA_SOURCE_META = {
  operator_gps: {
    label: 'Live GPS',
    shortLabel: 'Live GPS',
    color: '#10b981',
    bgClass: 'bg-emerald-500/12 border-emerald-400/35 text-emerald-300',
    description: 'Tier 1 real-time GPS vehicle positions from GTFS-Realtime operator feeds.',
  },
  rider_confirmed: {
    label: 'Rider-Confirmed',
    shortLabel: 'Rider',
    color: '#3b82f6',
    bgClass: 'bg-blue-500/12 border-blue-400/35 text-blue-300',
    description: 'Live position verified by checked-in onboard riders.',
  },
  schedule_estimated: {
    label: 'Schedule-Estimated',
    shortLabel: 'Schedule-Est.',
    color: '#f59e0b',
    bgClass: 'bg-amber-500/12 border-amber-400/35 text-amber-300',
    description: 'Tier 2 position interpolated from real India_GTFS timetables and road shapes using IST time.',
  },
} as const;
