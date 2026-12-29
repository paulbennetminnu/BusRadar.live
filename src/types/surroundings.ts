export interface LiveWeatherData {
  lat: number;
  lng: number;
  tempC: number;
  precipitationMm: number;
  rainMm: number;
  weatherCode: number;
  conditionLabel: string;
  cloudCoverPct: number;
  windSpeedKmh: number;
  windDirDeg: number;
  isDay: boolean;
  localTime?: string;
  fetchedAt: number;
}

export interface OsmBuilding {
  id: string;
  name?: string;
  kind: string;
  heightM: number;
  levels?: number;
  /** Local East (+X) / North (-Z mapped on client) offsets in meters from bus origin */
  points: Array<[number, number]>;
}

export interface OsmRoad {
  id: string;
  name?: string;
  ref?: string;
  highway: string;
  widthM: number;
  points: Array<[number, number]>;
}

export interface OsmTree {
  eastM: number;
  northM: number;
}

export type PoiCategory =
  | 'bus_stop'
  | 'food'
  | 'shop'
  | 'education'
  | 'hospital'
  | 'parking'
  | 'bank'
  | 'fuel'
  | 'worship'
  | 'park'
  | 'landmark';

export interface OsmPoi {
  id: string;
  name: string;
  kind: 'bus_stop' | 'amenity' | 'landmark';
  category?: PoiCategory;
  eastM: number;
  northM: number;
  lat?: number;
  lng?: number;
}

export interface OsmArea {
  id: string;
  kind: 'park' | 'water' | 'grass';
  name?: string;
  points: Array<[number, number]>;
}

export interface LiveSurroundingsResponse {
  available: boolean;
  lat: number;
  lng: number;
  radiusM: number;
  streetName?: string;
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  trees: OsmTree[];
  pois: OsmPoi[];
  areas: OsmArea[];
  weather: LiveWeatherData | null;
  source: string;
  error?: string;
  fetchedAt: number;
}
