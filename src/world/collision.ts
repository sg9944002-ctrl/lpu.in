import type { BuildingCollider, Vec2 } from '../types/campus';

/**
 * Ray-casting point-in-polygon test in XZ plane.
 */
export function isPointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;

    const intersects =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Finds the closest point on segment AB to point P in XZ plane.
 */
function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): Vec2 {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-10) return { x: ax, z: az };
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return { x: ax + t * abx, z: az + t * abz };
}

function closestPointOnRing(
  px: number,
  pz: number,
  ring: Vec2[]
): { point: Vec2; distSq: number } {
  let bestDistSq = Infinity;
  let bestPoint: Vec2 = { x: px, z: pz };

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cp = closestPointOnSegment(px, pz, a.x, a.z, b.x, b.z);
    const dx = px - cp.x;
    const dz = pz - cp.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPoint = cp;
    }
  }

  return { point: bestPoint, distSq: bestDistSq };
}

function isInsideColliderFootprint(
  x: number,
  z: number,
  b: BuildingCollider
): boolean {
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  if (!isPointInPolygon(x, z, b.polygon)) return false;
  for (let h = 0; h < b.holes.length; h++) {
    if (isPointInPolygon(x, z, b.holes[h])) return false;
  }
  return true;
}

/**
 * Returns the highest rooftop elevation at (x, z) if standing over an OSM building, or null.
 */
export function getBuildingRoofAt(
  x: number,
  z: number,
  colliders: BuildingCollider[]
): number | null {
  let maxH: number | null = null;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (isInsideColliderFootprint(x, z, b)) {
      if (maxH === null || b.height > maxH) {
        maxH = b.height;
      }
    }
  }
  return maxH;
}

export interface WallClimbContact {
  nx: number;
  nz: number;
  topY: number;
  wallPoint: Vec2;
  buildingName: string;
}

/**
 * Detects if the player is adjacent to an exterior building wall for Spider-Man climbing.
 */
export function findExteriorWallContact(
  x: number,
  y: number,
  z: number,
  reach: number,
  colliders: BuildingCollider[]
): WallClimbContact | null {
  let bestDistSq = reach * reach;
  let best: WallClimbContact | null = null;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (y >= b.height - 0.15) continue;
    if (
      x + reach < b.minX ||
      x - reach > b.maxX ||
      z + reach < b.minZ ||
      z - reach > b.maxZ
    ) {
      continue;
    }

    let closest = closestPointOnRing(x, z, b.polygon);
    for (let h = 0; h < b.holes.length; h++) {
      const holeClosest = closestPointOnRing(x, z, b.holes[h]);
      if (holeClosest.distSq < closest.distSq) {
        closest = holeClosest;
      }
    }

    if (closest.distSq < bestDistSq) {
      const dx = x - closest.point.x;
      const dz = z - closest.point.z;
      const dist = Math.sqrt(closest.distSq);
      if (dist > 1e-5) {
        bestDistSq = closest.distSq;
        best = {
          nx: dx / dist,
          nz: dz / dist,
          topY: b.height,
          wallPoint: closest.point,
          buildingName: b.name,
        };
      }
    }
  }

  return best;
}

/**
 * Finds a web-zip anchor point on a building ahead of the player in look direction (dirX, dirZ).
 */
export function findWebAnchor(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  colliders: BuildingCollider[],
  extraZones: Array<{
    name: string;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    roofY: number;
  }> = []
): { x: number; y: number; z: number; label: string } | null {
  const maxDist = 140;
  const minDist = 8;
  let bestScore = -Infinity;
  let bestTarget: { x: number; y: number; z: number; label: string } | null =
    null;

  const hLen = Math.hypot(dirX, dirZ) || 1;
  const lookHx = dirX / hLen;
  const lookHz = dirZ / hLen;

  const evalCandidate = (
    cx: number,
    cy: number,
    cz: number,
    label: string
  ) => {
    const dx = cx - originX;
    const dy = cy - originY;
    const dz = cz - originZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < minDist || dist > maxDist) return;

    const hDist = Math.hypot(dx, dz) || 1;
    const alignH = (dx / hDist) * lookHx + (dz / hDist) * lookHz;
    if (alignH < 0.55) return;

    // Prefer targets closely aligned with aim and moderately distanced
    const fullDot = (dx * dirX + dy * dirY + dz * dirZ) / dist;
    const score = fullDot * 2.5 + alignH - dist / maxDist;
    if (score > bestScore) {
      bestScore = score;
      bestTarget = { x: cx, y: cy, z: cz, label };
    }
  };

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    if (Math.hypot(cx - originX, cz - originZ) > maxDist + 45) continue;

    const closest = closestPointOnRing(originX, originZ, b.polygon);
    const anchorY = Math.max(originY + 3, b.height);
    evalCandidate(closest.point.x, anchorY, closest.point.z, b.name);
  }

  for (const ez of extraZones) {
    const clX = Math.max(ez.minX, Math.min(originX, ez.maxX));
    const clZ = Math.max(ez.minZ, Math.min(originZ, ez.maxZ));
    evalCandidate(clX, Math.max(originY + 3, ez.roofY), clZ, ez.name);
  }

  return bestTarget;
}

/**
 * Resolves circle-vs-polygon collisions against all building footprints.
 * Buildings whose rooftop is at or below playerY - 0.45 are not collided horizontally
 * so the player can walk and leap across building roofs.
 */
export function resolvePlayerCollisions(
  pos: Vec2,
  radius: number,
  colliders: BuildingCollider[],
  playerY = 0
): Vec2 {
  let x = pos.x;
  let z = pos.z;
  const rSq = radius * radius;

  // Two passes stabilize corners where two building faces meet
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (playerY >= b.height - 0.45) {
        continue;
      }
      if (
        x + radius < b.minX ||
        x - radius > b.maxX ||
        z + radius < b.minZ ||
        z - radius > b.maxZ
      ) {
        continue;
      }

      const inOuter = isPointInPolygon(x, z, b.polygon);
      let inHole = false;
      for (let h = 0; h < b.holes.length; h++) {
        if (isPointInPolygon(x, z, b.holes[h])) {
          inHole = true;
          break;
        }
      }

      const insideSolid = inOuter && !inHole;

      // Check closest point on outer ring and any hole rings
      let closest = closestPointOnRing(x, z, b.polygon);
      for (let h = 0; h < b.holes.length; h++) {
        const holeClosest = closestPointOnRing(x, z, b.holes[h]);
        if (holeClosest.distSq < closest.distSq) {
          closest = holeClosest;
        }
      }

      if (insideSolid) {
        const dx = closest.point.x - x;
        const dz = closest.point.z - z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-6) {
          const nx = dx / dist;
          const nz = dz / dist;
          x = closest.point.x + nx * radius;
          z = closest.point.z + nz * radius;
        } else {
          x += radius;
        }
      } else if (closest.distSq < rSq) {
        const dist = Math.sqrt(closest.distSq);
        if (dist > 1e-6) {
          const push = radius - dist;
          x += ((x - closest.point.x) / dist) * push;
          z += ((z - closest.point.z) / dist) * push;
        } else {
          x += radius;
        }
      }
    }
  }

  return { x, z };
}

/**
 * Returns the nearest named building within maxDistance meters of (x, z).
 */
export function findNearestBuilding(
  x: number,
  z: number,
  colliders: BuildingCollider[],
  maxDistance = 30
): BuildingCollider | null {
  let best: BuildingCollider | null = null;
  let bestDistSq = maxDistance * maxDistance;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (!b.name || b.name === 'Campus Building') continue;
    if (
      x + maxDistance < b.minX ||
      x - maxDistance > b.maxX ||
      z + maxDistance < b.minZ ||
      z - maxDistance > b.maxZ
    ) {
      continue;
    }
    const { distSq } = closestPointOnRing(x, z, b.polygon);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = b;
    }
  }

  return best;
}
