import type { GeoPosition, Vec2 } from '../types/campus';

const DEG_TO_RAD = Math.PI / 180;

export interface CampusProjection {
  centerLon: number;
  centerLat: number;
  metersPerDegLon: number;
  metersPerDegLat: number;
  toWorld(lon: number, lat: number): Vec2;
  toWorldCoords(coords: GeoPosition[]): Vec2[];
}

/**
 * Creates a tangent-plane metric projection centered at (centerLon, centerLat).
 * Three.js world axes: +X is East, -Z is North, +Y is Up.
 */
export function createCampusProjection(
  centerLon = 75.705,
  centerLat = 31.254
): CampusProjection {
  const latRad = centerLat * DEG_TO_RAD;
  const metersPerDegLat =
    111132.954 -
    559.822 * Math.cos(2 * latRad) +
    1.175 * Math.cos(4 * latRad);
  const metersPerDegLon =
    111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);

  const toWorld = (lon: number, lat: number): Vec2 => ({
    x: (lon - centerLon) * metersPerDegLon,
    z: -(lat - centerLat) * metersPerDegLat,
  });

  const toWorldCoords = (coords: GeoPosition[]): Vec2[] =>
    coords.map(([lon, lat]) => toWorld(lon, lat));

  return {
    centerLon,
    centerLat,
    metersPerDegLon,
    metersPerDegLat,
    toWorld,
    toWorldCoords,
  };
}

/**
 * Computes signed area of a 2D polygon ring in XZ space.
 */
export function polygonSignedArea(pts: Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area * 0.5;
}

/**
 * Removes duplicate closing vertex if present and tiny degenerate edges.
 */
export function cleanPolygonRing(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.05) {
      out.push(p);
    }
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 0.05) {
      out.pop();
    }
  }
  return out;
}
