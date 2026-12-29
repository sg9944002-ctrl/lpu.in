import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import campusDataUrl from '../data/lpu_campus.geojson?url';
import type {
  BuildingCollider,
  CampusFeature,
  CampusFeatureCollection,
  CampusWorldData,
  GeoPosition,
  MinimapArea,
  MinimapBuilding,
  MinimapPath,
  Vec2,
} from '../types/campus';
import { resolvePlayerCollisions } from './collision';
import { createLinearReflectorShader } from './planarReflections';
import { cleanPolygonRing, createCampusProjection } from './projection';
import type { CampusTextures } from './textures';

const FLOOR_HEIGHT_METERS = 3.5;
const DEFAULT_FLOORS = 4;

export async function loadCampusGeoJson(): Promise<CampusFeatureCollection> {
  const response = await fetch(campusDataUrl);
  if (!response.ok) {
    throw new Error(
      `Failed to load local campus GeoJSON (${response.status} ${response.statusText})`
    );
  }
  const data = (await response.json()) as CampusFeatureCollection;
  if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('Invalid GeoJSON format in src/data/lpu_campus.geojson');
  }
  return data;
}

function parseMeters(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const match = val.trim().match(/^(\d+(?:\.\d+)?)/);
    if (match) {
      const parsed = parseFloat(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

function resolveBuildingDimensions(feature: CampusFeature): {
  height: number;
  levels: number;
} {
  const props = feature.properties || {};
  const explicitHeight = parseMeters(props.height);
  const explicitLevels = parseMeters(props['building:levels']);

  if (explicitHeight !== null) {
    const clampedHeight = Math.max(3.0, Math.min(120, explicitHeight));
    const levels =
      explicitLevels ?? Math.max(1, Math.round(clampedHeight / FLOOR_HEIGHT_METERS));
    return { height: clampedHeight, levels };
  }

  if (explicitLevels !== null) {
    const clampedLevels = Math.max(1, Math.min(35, explicitLevels));
    return {
      height: clampedLevels * FLOOR_HEIGHT_METERS,
      levels: clampedLevels,
    };
  }

  return {
    height: DEFAULT_FLOORS * FLOOR_HEIGHT_METERS,
    levels: DEFAULT_FLOORS,
  };
}

function getRoadWidth(highway?: string): {
  width: number;
  yOffset: number;
  kind: 'road' | 'walkway';
} {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return { width: 13.0, yOffset: 0.135, kind: 'road' };
    case 'primary':
      return { width: 11.0, yOffset: 0.13, kind: 'road' };
    case 'secondary':
      return { width: 9.0, yOffset: 0.12, kind: 'road' };
    case 'tertiary':
      return { width: 7.5, yOffset: 0.112, kind: 'road' };
    case 'residential':
    case 'unclassified':
      return { width: 6.0, yOffset: 0.104, kind: 'road' };
    case 'service':
    case 'track':
    case 'living_street':
      return { width: 4.5, yOffset: 0.096, kind: 'road' };
    case 'pedestrian':
      return { width: 4.0, yOffset: 0.148, kind: 'walkway' };
    case 'cycleway':
      return { width: 2.6, yOffset: 0.146, kind: 'walkway' };
    case 'footway':
    case 'steps':
    case 'corridor':
      return { width: 2.3, yOffset: 0.145, kind: 'walkway' };
    case 'path':
    default:
      return { width: 1.9, yOffset: 0.142, kind: 'walkway' };
  }
}

/**
 * Ensures ring winding matches Three.js Shape expectation (outer = CCW, hole = CW)
 * in Shape (x, y) coordinates where y = -z.
 */
function toShapePoints(ring: Vec2[], clockwise: boolean): THREE.Vector2[] {
  const pts = ring.map((p) => new THREE.Vector2(p.x, -p.z));
  const isCW = THREE.ShapeUtils.isClockWise(pts);
  if (isCW !== clockwise) {
    pts.reverse();
  }
  return pts;
}

function createShapeFromRings(outer: Vec2[], holes: Vec2[][]): THREE.Shape | null {
  if (outer.length < 3) return null;
  const outerPts = toShapePoints(outer, false);
  const shape = new THREE.Shape(outerPts);
  for (const hole of holes) {
    if (hole.length < 3) continue;
    const holePts = toShapePoints(hole, true);
    shape.holes.push(new THREE.Path(holePts));
  }
  return shape;
}

/**
 * Builds a flat ShapeGeometry in the XZ plane at y = yOffset with real-world UVs.
 */
function buildFlatPolygonGeometry(
  outer: Vec2[],
  holes: Vec2[][],
  yOffset: number,
  uvScaleMeters: number
): THREE.BufferGeometry | null {
  const shape = createShapeFromRings(outer, holes);
  if (!shape) return null;

  const geo = new THREE.ShapeGeometry(shape, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yOffset, 0);

  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();

  const pos = nonIndexed.getAttribute('position');
  const uv = nonIndexed.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, x / uvScaleMeters, z / uvScaleMeters);
  }
  uv.needsUpdate = true;
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

/**
 * Builds a continuous mitered ribbon geometry in XZ plane along a polyline.
 * Guarantees no self-overlap z-fighting at bends.
 */
function buildRibbonGeometry(
  points: Vec2[],
  width: number,
  yOffset: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;

  // Deduplicate adjacent nearly-identical points
  const pts: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].z - prev.z) > 0.2) {
      pts.push(points[i]);
    }
  }
  if (pts.length < 2) return null;

  const halfW = width * 0.5;
  const leftVerts: Vec2[] = [];
  const rightVerts: Vec2[] = [];
  const dists: number[] = [0];

  for (let i = 1; i < pts.length; i++) {
    dists.push(
      dists[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
    );
  }

  const segNormal = (a: Vec2, b: Vec2): Vec2 => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: -dz / len, z: dx / len };
  };

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    let nx = 0;
    let nz = 0;
    let scale = halfW;

    if (i === 0) {
      const n = segNormal(pts[0], pts[1]);
      nx = n.x;
      nz = n.z;
    } else if (i === pts.length - 1) {
      const n = segNormal(pts[i - 1], pts[i]);
      nx = n.x;
      nz = n.z;
    } else {
      const n1 = segNormal(pts[i - 1], pts[i]);
      const n2 = segNormal(pts[i], pts[i + 1]);
      const mx = n1.x + n2.x;
      const mz = n1.z + n2.z;
      const mLen = Math.hypot(mx, mz);
      if (mLen < 0.01) {
        nx = n1.x;
        nz = n1.z;
      } else {
        nx = mx / mLen;
        nz = mz / mLen;
        const dot = Math.max(0.45, nx * n1.x + nz * n1.z);
        scale = Math.min(halfW * 1.8, halfW / dot);
      }
    }

    leftVerts.push({ x: p.x + nx * scale, z: p.z + nz * scale });
    rightVerts.push({ x: p.x - nx * scale, z: p.z - nz * scale });
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const pushVert = (v: Vec2, uCoord: number, vCoord: number) => {
    positions.push(v.x, yOffset, v.z);
    normals.push(0, 1, 0);
    uvs.push(uCoord, vCoord);
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const l0 = leftVerts[i];
    const r0 = rightVerts[i];
    const l1 = leftVerts[i + 1];
    const r1 = rightVerts[i + 1];
    const v0 = dists[i] / width;
    const v1 = dists[i + 1] / width;

    // Counter-clockwise when viewed from +Y (above)
    pushVert(l0, 0, v0);
    pushVert(l1, 0, v1);
    pushVert(r0, 1, v0);

    pushVert(r0, 1, v0);
    pushVert(l1, 0, v1);
    pushVert(r1, 1, v1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Splits an extruded building geometry into separate roof-cap and wall-side BufferGeometries
 * with clean world-scale UVs (3.5m per floor, 4 floors per facade tile).
 */
function buildBuildingParts(
  outer: Vec2[],
  holes: Vec2[][],
  height: number
): { roof: THREE.BufferGeometry; walls: THREE.BufferGeometry } | null {
  const shape = createShapeFromRings(outer, holes);
  if (!shape) return null;

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  extrude.rotateX(-Math.PI / 2);

  const posAttr = extrude.getAttribute('position');
  const normAttr = extrude.getAttribute('normal');

  const roofPos: number[] = [];
  const roofNorm: number[] = [];
  const roofUv: number[] = [];

  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];

  const tileSize = DEFAULT_FLOORS * FLOOR_HEIGHT_METERS; // 14m = 4 floors
  const roofTileSize = 18;

  const groups = extrude.groups;
  for (const group of groups) {
    const start = group.start;
    const end = group.start + group.count;

    if (group.materialIndex === 0) {
      // Top & bottom caps: keep only upward-facing roof triangles (y > 0.5)
      for (let i = start; i < end; i += 3) {
        const y0 = posAttr.getY(i);
        const ny = normAttr.getY(i);
        if (ny < 0.5 || y0 < 0.1) continue;
        for (let k = 0; k < 3; k++) {
          const idx = i + k;
          const vx = posAttr.getX(idx);
          const vy = posAttr.getY(idx);
          const vz = posAttr.getZ(idx);
          roofPos.push(vx, vy, vz);
          roofNorm.push(
            normAttr.getX(idx),
            normAttr.getY(idx),
            normAttr.getZ(idx)
          );
          roofUv.push(vx / roofTileSize, vz / roofTileSize);
        }
      }
    } else {
      // Side walls: project horizontal coordinate onto wall tangent so UV never stretches
      for (let i = start; i < end; i += 3) {
        const nx = normAttr.getX(i);
        const nz = normAttr.getZ(i);
        const len = Math.hypot(nx, nz) || 1;
        // Tangent along wall horizontally
        const tx = -nz / len;
        const tz = nx / len;

        for (let k = 0; k < 3; k++) {
          const idx = i + k;
          const vx = posAttr.getX(idx);
          const vy = posAttr.getY(idx);
          const vz = posAttr.getZ(idx);
          wallPos.push(vx, vy, vz);
          wallNorm.push(
            normAttr.getX(idx),
            normAttr.getY(idx),
            normAttr.getZ(idx)
          );
          const u = (vx * tx + vz * tz) / tileSize;
          const v = vy / tileSize;
          wallUv.push(u, v);
        }
      }
    }
  }

  extrude.dispose();

  if (roofPos.length === 0 || wallPos.length === 0) return null;

  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roof.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(roofUv, 2));

  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  walls.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));

  return { roof, walls };
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  if (geos.length === 1) return geos[0];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

function computeRingBounds(ring: Vec2[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

function extractPolygons(feature: CampusFeature): GeoPosition[][][] {
  if (feature.geometry.type === 'Polygon') {
    return [feature.geometry.coordinates];
  }
  if (feature.geometry.type === 'MultiPolygon') {
    return feature.geometry.coordinates;
  }
  return [];
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildCampusWorld(
  geojson: CampusFeatureCollection,
  textures: CampusTextures,
  excludedOsmIds?: Set<string>
): {
  group: THREE.Group;
  worldData: CampusWorldData;
  waterReflectors: Reflector[];
} {
  const bbox = geojson.metadata?.bbox;
  const centerLon = bbox ? (bbox.west + bbox.east) * 0.5 : 75.705;
  const centerLat = bbox ? (bbox.south + bbox.north) * 0.5 : 31.254;
  const proj = createCampusProjection(centerLon, centerLat);

  const group = new THREE.Group();
  group.name = 'LPUCampusWorld';

  // Base terrain plane (PBR grass with bump & roughness maps)
  const groundTex = textures.grass.map.clone();
  groundTex.needsUpdate = true;
  groundTex.repeat.set(160, 160);
  const groundRough = textures.grass.roughnessMap.clone();
  groundRough.needsUpdate = true;
  groundRough.repeat.set(160, 160);
  const groundBump = textures.grass.bumpMap.clone();
  groundBump.needsUpdate = true;
  groundBump.repeat.set(160, 160);
  const groundGeo = new THREE.PlaneGeometry(3400, 3400);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x6c8759,
    map: groundTex,
    roughnessMap: groundRough,
    bumpMap: groundBump,
    bumpScale: 0.08,
    roughness: 1.0,
    metalness: 0.0,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.y = 0;
  groundMesh.receiveShadow = true;
  groundMesh.name = 'CampusGround';
  group.add(groundMesh);

  const roofGeos: THREE.BufferGeometry[] = [];
  const wallGeosByPalette: THREE.BufferGeometry[][] = textures.facades.map(
    () => []
  );
  const roadGeos: THREE.BufferGeometry[] = [];
  const walkwayGeos: THREE.BufferGeometry[] = [];
  const greenGeos: THREE.BufferGeometry[] = [];
  const waterGeos: THREE.BufferGeometry[] = [];
  const waterXYGeos: THREE.BufferGeometry[] = [];
  const waterReflectors: Reflector[] = [];
  const parkingGeos: THREE.BufferGeometry[] = [];
  const sportsTurfGeos: THREE.BufferGeometry[] = [];
  const sportsCourtGeos: THREE.BufferGeometry[] = [];

  const colliders: BuildingCollider[] = [];
  const minimapBuildings: MinimapBuilding[] = [];
  const minimapPaths: MinimapPath[] = [];
  const minimapAreas: MinimapArea[] = [];

  const stats = {
    buildings: 0,
    roads: 0,
    walkways: 0,
    sports: 0,
    green: 0,
    parking: 0,
    water: 0,
  };

  let worldMinX = Infinity;
  let worldMaxX = -Infinity;
  let worldMinZ = Infinity;
  let worldMaxZ = -Infinity;
  const expandWorldBounds = (pts: Vec2[]) => {
    for (const p of pts) {
      if (p.x < worldMinX) worldMinX = p.x;
      if (p.x > worldMaxX) worldMaxX = p.x;
      if (p.z < worldMinZ) worldMinZ = p.z;
      if (p.z > worldMaxZ) worldMaxZ = p.z;
    }
  };

  const candidateSpawns: Vec2[] = [];

  for (const feature of geojson.features) {
    const props = feature.properties || {};
    const category = props.category;

    if (category === 'building') {
      if (feature.id && excludedOsmIds?.has(feature.id)) {
        stats.buildings++;
        continue;
      }
      const polygons = extractPolygons(feature);
      const baseDims = resolveBuildingDimensions(feature);
      const buildingName =
        typeof props.name === 'string' && props.name.trim()
          ? props.name.trim()
          : 'Campus Building';
      const idHash = hashString(
        String(feature.id ?? props.osmId ?? buildingName)
      );
      // Small deterministic height jitter (0..1.44m) prevents coplanar roof z-fighting
      // on overlapping OSM building footprints
      const height = baseDims.height + (idHash % 97) * 0.015;
      const levels = baseDims.levels;
      const paletteIdx = idHash % textures.facades.length;

      for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
        const rings = polygons[pIdx];
        if (rings.length === 0) continue;
        const outer = cleanPolygonRing(proj.toWorldCoords(rings[0]));
        if (outer.length < 3) continue;
        const holes = rings
          .slice(1)
          .map((r) => cleanPolygonRing(proj.toWorldCoords(r)))
          .filter((r) => r.length >= 3);

        const parts = buildBuildingParts(outer, holes, height);
        if (!parts) continue;

        roofGeos.push(parts.roof);
        wallGeosByPalette[paletteIdx].push(parts.walls);

        const bBounds = computeRingBounds(outer);
        expandWorldBounds(outer);

        colliders.push({
          id: `${feature.id || 'bldg'}_${pIdx}`,
          name: buildingName,
          height,
          levels,
          ...bBounds,
          polygon: outer,
          holes,
        });

        minimapBuildings.push({
          polygon: outer,
          holes,
          name: buildingName,
        });
      }
      stats.buildings++;
    } else if (category === 'road' || category === 'walkway') {
      if (feature.geometry.type === 'LineString') {
        const pts = proj.toWorldCoords(feature.geometry.coordinates);
        if (pts.length >= 2) {
          const { width, yOffset, kind } = getRoadWidth(props.highway);
          const ribbon = buildRibbonGeometry(pts, width, yOffset);
          if (ribbon) {
            if (kind === 'road') {
              roadGeos.push(ribbon);
              stats.roads++;
              // Record central road points as clean spawn candidates
              for (const pt of pts) {
                if (Math.hypot(pt.x, pt.z) < 280) {
                  candidateSpawns.push(pt);
                }
              }
            } else {
              walkwayGeos.push(ribbon);
              stats.walkways++;
            }
            expandWorldBounds(pts);
            minimapPaths.push({ points: pts, width, kind });
          }
        }
      }
    } else if (category === 'green') {
      const polygons = extractPolygons(feature);
      for (const rings of polygons) {
        if (rings.length === 0) continue;
        const outer = cleanPolygonRing(proj.toWorldCoords(rings[0]));
        if (outer.length < 3) continue;
        const holes = rings
          .slice(1)
          .map((r) => cleanPolygonRing(proj.toWorldCoords(r)))
          .filter((r) => r.length >= 3);
        const geo = buildFlatPolygonGeometry(outer, holes, 0.02, 16);
        if (geo) {
          greenGeos.push(geo);
          expandWorldBounds(outer);
          minimapAreas.push({ polygon: outer, kind: 'green' });
        }
      }
      stats.green++;
    } else if (category === 'water') {
      if (feature.geometry.type === 'LineString') {
        const pts = proj.toWorldCoords(feature.geometry.coordinates);
        const ribbon = buildRibbonGeometry(pts, 4.0, 0.04);
        if (ribbon) {
          waterGeos.push(ribbon);
          expandWorldBounds(pts);
        }
      } else {
        const polygons = extractPolygons(feature);
        for (const rings of polygons) {
          if (rings.length === 0) continue;
          const outer = cleanPolygonRing(proj.toWorldCoords(rings[0]));
          if (outer.length < 3) continue;
          const holes = rings
            .slice(1)
            .map((r) => cleanPolygonRing(proj.toWorldCoords(r)))
            .filter((r) => r.length >= 3);
          const geo = buildFlatPolygonGeometry(outer, holes, 0.04, 12);
          if (geo) {
            waterGeos.push(geo);
            expandWorldBounds(outer);
            minimapAreas.push({ polygon: outer, kind: 'water' });
          }
          const shape = createShapeFromRings(outer, holes);
          if (shape) {
            const sg = new THREE.ShapeGeometry(shape, 1);
            const nonIdx = sg.index ? sg.toNonIndexed() : sg;
            if (nonIdx !== sg) sg.dispose();
            waterXYGeos.push(nonIdx);
          }
        }
      }
      stats.water++;
    } else if (category === 'parking') {
      const polygons = extractPolygons(feature);
      for (const rings of polygons) {
        if (rings.length === 0) continue;
        const outer = cleanPolygonRing(proj.toWorldCoords(rings[0]));
        if (outer.length < 3) continue;
        const holes = rings
          .slice(1)
          .map((r) => cleanPolygonRing(proj.toWorldCoords(r)))
          .filter((r) => r.length >= 3);
        const geo = buildFlatPolygonGeometry(outer, holes, 0.055, 14);
        if (geo) {
          parkingGeos.push(geo);
          expandWorldBounds(outer);
          minimapAreas.push({ polygon: outer, kind: 'parking' });
        }
      }
      stats.parking++;
    } else if (category === 'sports') {
      const sportTag = String(props.sport || '').toLowerCase();
      const isCourt =
        /basketball|tennis|volleyball|badminton|handball|netball/.test(sportTag);
      const polygons = extractPolygons(feature);
      for (const rings of polygons) {
        if (rings.length === 0) continue;
        const outer = cleanPolygonRing(proj.toWorldCoords(rings[0]));
        if (outer.length < 3) continue;
        const holes = rings
          .slice(1)
          .map((r) => cleanPolygonRing(proj.toWorldCoords(r)))
          .filter((r) => r.length >= 3);
        const geo = buildFlatPolygonGeometry(
          outer,
          holes,
          0.075,
          isCourt ? 22 : 28
        );
        if (geo) {
          if (isCourt) sportsCourtGeos.push(geo);
          else sportsTurfGeos.push(geo);
          expandWorldBounds(outer);
          minimapAreas.push({ polygon: outer, kind: 'sports' });
        }
      }
      stats.sports++;
    }
  }

  // Merge and mount layers
  const flatMaterialOpts = {
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  };

  const addMergedLayer = (
    geos: THREE.BufferGeometry[],
    material: THREE.Material,
    name: string,
    castShadow = false,
    receiveShadow = true
  ) => {
    const merged = safeMerge(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };

  addMergedLayer(
    greenGeos,
    new THREE.MeshStandardMaterial({
      map: textures.grass.map,
      roughnessMap: textures.grass.roughnessMap,
      bumpMap: textures.grass.bumpMap,
      bumpScale: 0.07,
      color: 0x90be6d,
      roughness: 1.0,
      metalness: 0.0,
      ...flatMaterialOpts,
    }),
    'GreenSpaces'
  );

  addMergedLayer(
    waterGeos,
    new THREE.MeshPhysicalMaterial({
      color: 0x1d7cb5,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.333,
      reflectivity: 0.92,
      bumpMap: textures.waterBump,
      bumpScale: 0.05,
      envMapIntensity: 1.55,
      ...flatMaterialOpts,
    }),
    'WaterFeatures'
  );

  const mergedWaterXY = safeMerge(waterXYGeos);
  if (mergedWaterXY) {
    const waterReflector = new Reflector(mergedWaterXY, {
      color: 0x1e6fa3,
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.003,
      multisample: 2,
      shader: createLinearReflectorShader(0.28),
    });
    waterReflector.rotation.x = -Math.PI / 2;
    waterReflector.position.y = 0.045;
    waterReflector.name = 'CampusWaterPlanarReflector';
    group.add(waterReflector);
    waterReflectors.push(waterReflector);
  }

  addMergedLayer(
    parkingGeos,
    new THREE.MeshStandardMaterial({
      map: textures.parking.map,
      roughnessMap: textures.parking.roughnessMap,
      bumpMap: textures.parking.bumpMap,
      bumpScale: 0.05,
      roughness: 1.0,
      metalness: 0.02,
      ...flatMaterialOpts,
    }),
    'ParkingAreas'
  );

  addMergedLayer(
    sportsTurfGeos,
    new THREE.MeshStandardMaterial({
      map: textures.sportsTurf.map,
      roughnessMap: textures.sportsTurf.roughnessMap,
      bumpMap: textures.sportsTurf.bumpMap,
      bumpScale: 0.06,
      roughness: 1.0,
      metalness: 0.0,
      ...flatMaterialOpts,
    }),
    'SportsGrounds'
  );

  addMergedLayer(
    sportsCourtGeos,
    new THREE.MeshPhysicalMaterial({
      map: textures.sportsCourt.map,
      roughnessMap: textures.sportsCourt.roughnessMap,
      bumpMap: textures.sportsCourt.bumpMap,
      bumpScale: 0.03,
      roughness: 1.0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
      ...flatMaterialOpts,
    }),
    'SportsCourts'
  );

  addMergedLayer(
    roadGeos,
    new THREE.MeshStandardMaterial({
      map: textures.asphalt.map,
      roughnessMap: textures.asphalt.roughnessMap,
      bumpMap: textures.asphalt.bumpMap,
      bumpScale: 0.06,
      roughness: 1.0,
      metalness: 0.04,
      ...flatMaterialOpts,
    }),
    'Roads'
  );

  addMergedLayer(
    walkwayGeos,
    new THREE.MeshStandardMaterial({
      map: textures.walkway.map,
      roughnessMap: textures.walkway.roughnessMap,
      bumpMap: textures.walkway.bumpMap,
      bumpScale: 0.09,
      roughness: 1.0,
      metalness: 0.0,
      ...flatMaterialOpts,
    }),
    'Walkways'
  );

  addMergedLayer(
    roofGeos,
    new THREE.MeshStandardMaterial({
      map: textures.roof.map,
      roughnessMap: textures.roof.roughnessMap,
      bumpMap: textures.roof.bumpMap,
      bumpScale: 0.08,
      roughness: 1.0,
      metalness: 0.05,
    }),
    'BuildingRoofs',
    true,
    true
  );

  wallGeosByPalette.forEach((geos, idx) => {
    const fMaps = textures.facades[idx];
    const facadeMat = new THREE.MeshPhysicalMaterial({
      map: fMaps.map,
      roughnessMap: fMaps.roughnessMap,
      metalnessMap: fMaps.metalnessMap,
      bumpMap: fMaps.bumpMap,
      bumpScale: 0.1,
      emissive: 0xffffff,
      emissiveMap: fMaps.emissiveMap,
      emissiveIntensity: 0.35,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.35,
    });
    facadeMat.userData.isCampusFacade = true;
    addMergedLayer(
      geos,
      facadeMat,
      `BuildingFacades_${idx}`,
      true,
      true
    );
  });

  // Pick a clear road spawn point nearest to campus center
  let spawnPoint: Vec2 = { x: 0, z: 0 };
  if (candidateSpawns.length > 0) {
    candidateSpawns.sort(
      (a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z)
    );
    for (const cand of candidateSpawns) {
      const resolved = resolvePlayerCollisions(cand, 1.0, colliders);
      if (Math.hypot(resolved.x - cand.x, resolved.z - cand.z) < 0.05) {
        spawnPoint = cand;
        break;
      }
    }
  } else {
    spawnPoint = resolvePlayerCollisions({ x: 0, z: 0 }, 1.2, colliders);
  }

  if (!Number.isFinite(worldMinX)) {
    worldMinX = -900;
    worldMaxX = 900;
    worldMinZ = -900;
    worldMaxZ = 900;
  }

  return {
    group,
    worldData: {
      centerLon,
      centerLat,
      bounds: {
        minX: worldMinX,
        maxX: worldMaxX,
        minZ: worldMinZ,
        maxZ: worldMaxZ,
      },
      colliders,
      minimapBuildings,
      minimapPaths,
      minimapAreas,
      stats,
      spawnPoint,
    },
    waterReflectors,
  };
}
