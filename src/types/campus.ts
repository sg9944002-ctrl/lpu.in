export type CampusCategory =
  | 'building'
  | 'road'
  | 'walkway'
  | 'parking'
  | 'sports'
  | 'green'
  | 'water'
  | 'campus';

export type GeoPosition = [number, number]; // [lon, lat]

export type GeoGeometry =
  | { type: 'Polygon'; coordinates: GeoPosition[][] }
  | { type: 'MultiPolygon'; coordinates: GeoPosition[][][] }
  | { type: 'LineString'; coordinates: GeoPosition[] };

export interface CampusFeatureProperties {
  osmId?: number;
  osmType?: 'way' | 'relation';
  category?: CampusCategory;
  name?: string;
  building?: string;
  'building:levels'?: string | number;
  height?: string | number;
  highway?: string;
  amenity?: string;
  leisure?: string;
  sport?: string;
  landuse?: string;
  natural?: string;
  waterway?: string;
  surface?: string;
  lanes?: string | number;
  width?: string | number;
  area?: string;
  [key: string]: unknown;
}

export interface CampusFeature {
  type: 'Feature';
  id?: string;
  properties: CampusFeatureProperties;
  geometry: GeoGeometry;
}

export interface CampusFeatureCollection {
  type: 'FeatureCollection';
  metadata?: {
    source?: string;
    bbox?: {
      south: number;
      west: number;
      north: number;
      east: number;
    };
    fetchedAt?: string;
    featureCount?: number;
  };
  features: CampusFeature[];
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface BuildingCollider {
  id: string;
  name: string;
  height: number;
  levels: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Outer footprint ring in local world XZ meters */
  polygon: Vec2[];
  /** Inner courtyard holes (if any) in local world XZ meters */
  holes: Vec2[][];
}

export interface MinimapBuilding {
  polygon: Vec2[];
  holes: Vec2[][];
  name: string;
}

export interface MinimapPath {
  points: Vec2[];
  width: number;
  kind: 'road' | 'walkway';
}

export interface MinimapArea {
  polygon: Vec2[];
  kind: 'sports' | 'green' | 'parking' | 'water';
}

export interface CampusWorldData {
  centerLon: number;
  centerLat: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  colliders: BuildingCollider[];
  minimapBuildings: MinimapBuilding[];
  minimapPaths: MinimapPath[];
  minimapAreas: MinimapArea[];
  stats: {
    buildings: number;
    roads: number;
    walkways: number;
    sports: number;
    green: number;
    parking: number;
    water: number;
  };
  spawnPoint: Vec2;
}

export type CameraMode = 'third-person' | 'first-person' | 'orbit';
