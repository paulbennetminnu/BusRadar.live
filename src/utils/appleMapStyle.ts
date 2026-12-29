import type { StyleSpecification } from 'maplibre-gl';
import type { PoiCategory } from '../types/surroundings';

export type FlyoverCameraMode = 'follow' | 'overview' | 'flat';

export interface CameraTargetSpec {
  pitch: number;
  zoom: number;
  bearing: number;
}

export interface PoiBadgeVisual {
  bg: string;
  ring: string;
  textColor: string;
  symbol:
    | 'bus'
    | 'utensils'
    | 'bag'
    | 'cap'
    | 'cross'
    | 'parking'
    | 'bank'
    | 'fuel'
    | 'temple'
    | 'tree'
    | 'pin';
}

export const ESRI_SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const AWS_TERRARIUM_TILE_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export const OPENFREEMAP_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const OPENFREEMAP_SPRITE_URL = 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm';

export function buildAppleStyleMapSpec(options?: {
  show3DBuildings?: boolean;
  enableTerrain?: boolean;
}): StyleSpecification {
  const show3DBuildings = options?.show3DBuildings ?? true;
  const enableTerrain = options?.enableTerrain ?? true;

  const sources: StyleSpecification['sources'] = {
    esri_satellite: {
      type: 'raster',
      tiles: [ESRI_SATELLITE_TILE_URL],
      tileSize: 256,
      maxzoom: 16,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    openmaptiles: {
      type: 'vector',
      url: OPENFREEMAP_TILEJSON_URL,
      attribution: '© OpenStreetMap · OpenFreeMap',
    },
  };

  if (enableTerrain) {
    sources.aws_terrain = {
      type: 'raster-dem',
      tiles: [AWS_TERRARIUM_TILE_URL],
      tileSize: 256,
      maxzoom: 14,
      encoding: 'terrarium',
    };
  }

  return {
    version: 8,
    name: 'BusRadar Apple-Style 3D Satellite',
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sprite: OPENFREEMAP_SPRITE_URL,
    sources,
    ...(enableTerrain
      ? {
          terrain: {
            source: 'aws_terrain',
            exaggeration: 1.25,
          },
        }
      : {}),
    sky: {
      'sky-color': '#5b8bc9',
      'horizon-color': '#cfe0f3',
      'fog-color': '#dbe7f5',
      'sky-horizon-blend': 0.55,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.85,
    },
    light: {
      anchor: 'viewport',
      color: '#fff6e8',
      intensity: 0.42,
      position: [1.2, 200, 38],
    },
    layers: [
      {
        id: 'satellite-base',
        type: 'raster',
        source: 'esri_satellite',
        paint: {
          'raster-saturation': 0.06,
          'raster-contrast': 0.08,
          'raster-brightness-min': 0.02,
          'raster-fade-duration': 200,
        },
      },
      // Subtle translucent road centerline highlight for clear navigation context without covering satellite asphalt
      {
        id: 'road-subtle-highlight-major',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13,
        filter: [
          'all',
          ['==', '$type', 'LineString'],
          ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.20)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 16, 4, 19, 8],
        },
      },
      // Crisp one-way directional arrows on roads (Apple Maps style)
      {
        id: 'road-one-way-arrows',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.5,
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'oneway'], 1]],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 125,
          'icon-image': 'arrow',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.72, 18, 1.0],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': false,
        },
        paint: {
          'icon-opacity': 0.82,
        },
      },
      // Subtle translucent 3D building massing matching real OSM footprints
      {
        id: 'building-3d-extrusion',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14.5,
        filter: ['!', ['has', 'hide_3d']],
        layout: {
          visibility: show3DBuildings ? 'visible' : 'none',
        },
        paint: {
          'fill-extrusion-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'render_height'], 8],
            0,
            '#dce4ee',
            18,
            '#cfd8e4',
            45,
            '#bcc8d8',
          ],
          'fill-extrusion-height': [
            'interpolate',
            ['linear'],
            ['zoom'],
            14.5,
            0,
            15.2,
            ['coalesce', ['get', 'render_height'], 7],
          ],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.52,
          'fill-extrusion-vertical-gradient': true,
        },
      },
      // Minor street names with crisp dark halo matching Apple Maps 3D satellite
      {
        id: 'street-label-minor',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary', 'street']]],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name'], ''],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 18, 12.5],
          'text-letter-spacing': 0.04,
          'text-max-angle': 30,
          'text-pitch-alignment': 'map',
          'text-rotation-alignment': 'map',
        },
        paint: {
          'text-color': '#f8fafc',
          'text-halo-color': 'rgba(15, 23, 42, 0.90)',
          'text-halo-width': 1.7,
        },
      },
      // Major avenue / highway names (uppercased, bold, crisp halo like BANDAR ROAD / RANIGARI THOTA ROAD)
      {
        id: 'street-label-major',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 11.5,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['upcase', ['coalesce', ['get', 'name:en'], ['get', 'name'], '']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 15, 12.5, 18, 14.5],
          'text-letter-spacing': 0.08,
          'text-max-angle': 28,
          'text-pitch-alignment': 'map',
          'text-rotation-alignment': 'map',
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(10, 16, 26, 0.94)',
          'text-halo-width': 2.0,
        },
      },
      // Apple Maps-style highway shields (NH 16, NH 65, SH codes) using OpenFreeMap road_1..road_6 sprites
      {
        id: 'highway-shield-india',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 9,
        filter: [
          'all',
          ['has', 'ref'],
          ['>', ['get', 'ref_length'], 0],
          ['<=', ['get', 'ref_length'], 6],
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        ],
        layout: {
          'symbol-placement': ['step', ['zoom'], 'point', 11, 'line'],
          'symbol-spacing': 240,
          'icon-image': ['concat', 'road_', ['to-string', ['get', 'ref_length']]],
          'icon-size': 1.15,
          'icon-rotation-alignment': 'viewport',
          'text-field': ['to-string', ['get', 'ref']],
          'text-font': ['Noto Sans Bold'],
          'text-size': 10.5,
          'text-rotation-alignment': 'viewport',
          'icon-allow-overlap': false,
        },
        paint: {
          'text-color': '#1e293b',
        },
      },
      // Place labels (neighbourhoods, towns, cities)
      {
        id: 'place-label-suburb',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 12.5,
        filter: ['in', 'class', 'suburb', 'neighbourhood', 'quarter', 'village'],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 11, 15, 13],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.08,
          'text-max-width': 8,
        },
        paint: {
          'text-color': 'rgba(241, 245, 249, 0.94)',
          'text-halo-color': 'rgba(9, 13, 22, 0.88)',
          'text-halo-width': 1.8,
        },
      },
      {
        id: 'place-label-city',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 5,
        filter: ['in', 'class', 'city', 'town'],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 12, 16, 16, 18],
          'text-max-width': 8,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(9, 13, 22, 0.9)',
          'text-halo-width': 2.0,
        },
      },
    ],
  };
}

export function getCameraTargetForMode(
  mode: FlyoverCameraMode,
  headingDeg: number,
  isMobile: boolean
): CameraTargetSpec {
  const normalizedHeading = ((headingDeg % 360) + 360) % 360;
  if (mode === 'flat') {
    return {
      pitch: 0,
      zoom: isMobile ? 16.0 : 16.6,
      bearing: 0,
    };
  }
  if (mode === 'overview') {
    return {
      pitch: 52,
      zoom: isMobile ? 15.2 : 15.8,
      bearing: normalizedHeading,
    };
  }
  return {
    pitch: 62,
    zoom: isMobile ? 16.8 : 17.4,
    bearing: normalizedHeading,
  };
}

export function getPoiBadgeVisual(category?: PoiCategory): PoiBadgeVisual {
  switch (category) {
    case 'bus_stop':
      return { bg: '#2563eb', ring: '#bfdbfe', textColor: '#7dd3fc', symbol: 'bus' };
    case 'food':
      return { bg: '#ea580c', ring: '#fed7aa', textColor: '#fdba74', symbol: 'utensils' };
    case 'shop':
      return { bg: '#ca8a04', ring: '#fef08a', textColor: '#fde047', symbol: 'bag' };
    case 'education':
      return { bg: '#7c5333', ring: '#e7d5c3', textColor: '#f3d9b1', symbol: 'cap' };
    case 'hospital':
      return { bg: '#dc2626', ring: '#fecaca', textColor: '#fca5a5', symbol: 'cross' };
    case 'parking':
      return { bg: '#1d4ed8', ring: '#bfdbfe', textColor: '#93c5fd', symbol: 'parking' };
    case 'bank':
      return { bg: '#475569', ring: '#cbd5e1', textColor: '#e2e8f0', symbol: 'bank' };
    case 'fuel':
      return { bg: '#0891b2', ring: '#a5f3fc', textColor: '#67e8f9', symbol: 'fuel' };
    case 'worship':
      return { bg: '#7c3aed', ring: '#ddd6fe', textColor: '#c4b5fd', symbol: 'temple' };
    case 'park':
      return { bg: '#16a34a', ring: '#bbf7d0', textColor: '#86efac', symbol: 'tree' };
    default:
      return { bg: '#64748b', ring: '#e2e8f0', textColor: '#f1f5f9', symbol: 'pin' };
  }
}

export function getCompassCardinal(bearingDeg: number): string {
  const b = ((bearingDeg % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(b / 45) % 8];
}

export function computeBusArrowRotation(busHeadingDeg: number, mapBearingDeg: number): number {
  return busHeadingDeg - mapBearingDeg;
}
