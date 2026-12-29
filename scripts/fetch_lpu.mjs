import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'src', 'data', 'lpu_campus.geojson');

// LPU campus bounding box (south, west, north, east)
const BBOX = {
  south: 31.246,
  west: 75.696,
  north: 31.262,
  east: 75.714,
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const BBOX_STR = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;

const OVERPASS_QUERY = `
[out:json][timeout:60];
(
  way["building"](${BBOX_STR});
  relation["building"](${BBOX_STR});
  way["highway"](${BBOX_STR});
  way["amenity"="parking"](${BBOX_STR});
  relation["amenity"="parking"](${BBOX_STR});
  way["leisure"~"pitch|sports_centre|stadium|track|park|garden|playground|common"](${BBOX_STR});
  relation["leisure"~"pitch|sports_centre|stadium|track|park|garden|playground|common"](${BBOX_STR});
  way["sport"](${BBOX_STR});
  way["landuse"~"grass|meadow|forest|recreation_ground|village_green"](${BBOX_STR});
  relation["landuse"~"grass|meadow|forest|recreation_ground|village_green"](${BBOX_STR});
  way["natural"~"wood|grassland|scrub|water"](${BBOX_STR});
  relation["natural"~"wood|grassland|scrub|water"](${BBOX_STR});
  way["waterway"](${BBOX_STR});
  way["amenity"="university"](${BBOX_STR});
  relation["amenity"="university"](${BBOX_STR});
);
out body;
>;
out skel qt;
`.trim();

function isClosedRing(coords) {
  if (coords.length < 4) return false;
  const first = coords[0];
  const last = coords[coords.length - 1];
  return first[0] === last[0] && first[1] === last[1];
}

function classifyTags(tags = {}) {
  if (tags.building) return 'building';
  if (tags.amenity === 'parking') return 'parking';
  if (
    tags.sport ||
    ['pitch', 'sports_centre', 'stadium', 'track'].includes(tags.leisure)
  ) {
    return 'sports';
  }
  if (tags.natural === 'water' || tags.waterway) return 'water';
  if (
    ['park', 'garden', 'playground', 'common'].includes(tags.leisure) ||
    ['grass', 'meadow', 'forest', 'recreation_ground', 'village_green'].includes(
      tags.landuse
    ) ||
    ['wood', 'grassland', 'scrub'].includes(tags.natural)
  ) {
    return 'green';
  }
  if (tags.highway) {
    const hw = tags.highway;
    if (
      ['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'corridor'].includes(
        hw
      )
    ) {
      return 'walkway';
    }
    return 'road';
  }
  if (tags.amenity === 'university') return 'campus';
  return 'other';
}

function stitchWaySegments(segments) {
  const remaining = segments.map((s) => [...s]);
  const rings = [];

  while (remaining.length > 0) {
    let current = remaining.shift();
    let changed = true;
    while (changed && !isClosedRing(current)) {
      changed = false;
      const start = current[0];
      const end = current[current.length - 1];
      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        const segStart = seg[0];
        const segEnd = seg[seg.length - 1];
        if (end[0] === segStart[0] && end[1] === segStart[1]) {
          current.push(...seg.slice(1));
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (end[0] === segEnd[0] && end[1] === segEnd[1]) {
          current.push(...seg.slice(0, -1).reverse());
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (start[0] === segEnd[0] && start[1] === segEnd[1]) {
          current = [...seg.slice(0, -1), ...current];
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (start[0] === segStart[0] && start[1] === segStart[1]) {
          current = [...seg.slice(1).reverse(), ...current];
          remaining.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (current.length >= 4) {
      if (!isClosedRing(current)) {
        current.push([...current[0]]);
      }
      rings.push(current);
    }
  }
  return rings;
}

function osmToGeoJson(data) {
  const nodes = new Map();
  const ways = new Map();
  const relations = [];

  for (const el of data.elements || []) {
    if (el.type === 'node') {
      nodes.set(el.id, [el.lon, el.lat]);
    } else if (el.type === 'way') {
      ways.set(el.id, el);
    } else if (el.type === 'relation') {
      relations.push(el);
    }
  }

  const features = [];
  const relationMemberWayIds = new Set();

  for (const rel of relations) {
    if (!rel.tags || rel.tags.type !== 'multipolygon') continue;
    const category = classifyTags(rel.tags);
    if (category === 'other') continue;

    const outerSegs = [];
    const innerSegs = [];

    for (const member of rel.members || []) {
      if (member.type !== 'way') continue;
      const w = ways.get(member.ref);
      if (!w || !Array.isArray(w.nodes)) continue;
      const coords = w.nodes.map((nid) => nodes.get(nid)).filter(Boolean);
      if (coords.length < 2) continue;
      if (member.role === 'inner') {
        innerSegs.push(coords);
      } else {
        outerSegs.push(coords);
      }
      if (!w.tags || Object.keys(w.tags).length === 0) {
        relationMemberWayIds.add(w.id);
      }
    }

    const outerRings = stitchWaySegments(outerSegs);
    const innerRings = stitchWaySegments(innerSegs);

    if (outerRings.length === 0) continue;

    const geometry =
      outerRings.length === 1
        ? { type: 'Polygon', coordinates: [outerRings[0], ...innerRings] }
        : {
            type: 'MultiPolygon',
            coordinates: outerRings.map((ring, idx) =>
              idx === 0 ? [ring, ...innerRings] : [ring]
            ),
          };

    features.push({
      type: 'Feature',
      id: `relation/${rel.id}`,
      properties: {
        osmId: rel.id,
        osmType: 'relation',
        category,
        ...rel.tags,
      },
      geometry,
    });
  }

  for (const way of ways.values()) {
    if (relationMemberWayIds.has(way.id)) continue;
    if (!way.tags || Object.keys(way.tags).length === 0) continue;

    const category = classifyTags(way.tags);
    if (category === 'other') continue;

    const coords = (way.nodes || []).map((nid) => nodes.get(nid)).filter(Boolean);
    if (coords.length < 2) continue;

    const isAreaCategory =
      category === 'building' ||
      category === 'parking' ||
      category === 'sports' ||
      category === 'green' ||
      category === 'campus' ||
      (category === 'water' && way.tags.natural === 'water') ||
      way.tags.area === 'yes';

    let geometry;
    if (isAreaCategory && coords.length >= 3) {
      const ring = isClosedRing(coords) ? coords : [...coords, [...coords[0]]];
      geometry = {
        type: 'Polygon',
        coordinates: [ring],
      };
    } else {
      geometry = {
        type: 'LineString',
        coordinates: coords,
      };
    }

    features.push({
      type: 'Feature',
      id: `way/${way.id}`,
      properties: {
        osmId: way.id,
        osmType: 'way',
        category,
        ...way.tags,
      },
      geometry,
    });
  }

  return {
    type: 'FeatureCollection',
    metadata: {
      source: 'OpenStreetMap via Overpass API',
      bbox: BBOX,
      fetchedAt: new Date().toISOString(),
      featureCount: features.length,
    },
    features,
  };
}

async function fetchFromOverpass() {
  let lastError;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    console.log(`Querying Overpass API: ${endpoint}`);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 65000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'LPU-3D-Campus-Map/1.0',
        },
        body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const json = await res.json();
      if (!json || !Array.isArray(json.elements)) {
        throw new Error('Invalid Overpass response format');
      }
      return json;
    } catch (err) {
      lastError = err;
      console.warn(`Failed on ${endpoint}: ${err.message}`);
    }
  }
  throw lastError || new Error('All Overpass endpoints failed');
}

async function main() {
  try {
    const raw = await fetchFromOverpass();
    const geojson = osmToGeoJson(raw);

    await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
    await fs.writeFile(OUTPUT_PATH, JSON.stringify(geojson, null, 2), 'utf8');

    const counts = {};
    for (const f of geojson.features) {
      const cat = f.properties.category;
      counts[cat] = (counts[cat] || 0) + 1;
    }
    console.log(`Saved ${geojson.features.length} features to ${OUTPUT_PATH}`);
    console.log('Category counts:', counts);
  } catch (err) {
    console.error('Error fetching LPU campus data:', err.message);
    process.exitCode = 1;
  }
}

main();
