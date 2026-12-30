/**
 * All hand-drawn dummy highway and city polylines have been removed.
 * Selected bus routes now render real road-snapped shapes from India_GTFS shapes.txt
 * or live stop sequences fetched from /api/live/route-info.
 */
export const ROAD_CORRIDOR_POLYLINES: Record<string, [number, number][]> = {};
export const ROAD_CITY_POLYLINES: Record<string, [number, number][]> = {};
