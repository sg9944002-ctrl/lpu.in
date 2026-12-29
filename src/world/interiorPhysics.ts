import * as THREE from 'three';
import type { BuildingCollider, Vec2 } from '../types/campus';
import type {
  ElevatorUnit,
  InteriorWorldSystem,
  LightSwitchUnit,
  WallBoxCollider,
} from '../types/interior';
import { getBuildingRoofAt, type WallClimbContact } from './collision';

/**
 * Resolves 2D circle-vs-AABB wall collisions for walls overlapping player's vertical height.
 */
export function resolveWallBoxCollisions(
  pos: Vec2,
  playerY: number,
  radius: number,
  walls: WallBoxCollider[]
): Vec2 {
  let x = pos.x;
  let z = pos.z;
  const footY = playerY + 0.2;
  const headY = playerY + 1.65;

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (headY < w.minY || footY > w.maxY) continue;

      const closestX = Math.max(w.minX, Math.min(x, w.maxX));
      const closestZ = Math.max(w.minZ, Math.min(z, w.maxZ));
      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= radius * radius) continue;

      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      } else {
        // Inside AABB: push out along nearest face
        const dLeft = Math.abs(x - w.minX);
        const dRight = Math.abs(w.maxX - x);
        const dTop = Math.abs(z - w.minZ);
        const dBottom = Math.abs(w.maxZ - z);
        const minD = Math.min(dLeft, dRight, dTop, dBottom);
        if (minD === dLeft) x = w.minX - radius;
        else if (minD === dRight) x = w.maxX + radius;
        else if (minD === dTop) z = w.minZ - radius;
        else z = w.maxZ + radius;
      }
    }
  }

  return { x, z };
}

/**
 * Detects an enterable-building wall adjacent to (x, y, z) for climbing.
 */
export function findInteriorWallContact(
  x: number,
  y: number,
  z: number,
  reach: number,
  walls: WallBoxCollider[],
  zones: InteriorWorldSystem['buildingZones']
): WallClimbContact | null {
  let bestDistSq = reach * reach;
  let best: WallClimbContact | null = null;

  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (y >= w.maxY - 0.15 || y + 1.6 < w.minY) continue;
    const closestX = Math.max(w.minX, Math.min(x, w.maxX));
    const closestZ = Math.max(w.minZ, Math.min(z, w.maxZ));
    const dx = x - closestX;
    const dz = z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq && distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      let topY = w.maxY;
      let name = 'Campus Building';
      for (const bz of zones) {
        if (
          x >= bz.minX - 2 &&
          x <= bz.maxX + 2 &&
          z >= bz.minZ - 2 &&
          z <= bz.maxZ + 2
        ) {
          topY = bz.roofY;
          name = bz.name;
          break;
        }
      }
      bestDistSq = distSq;
      best = {
        nx: dx / dist,
        nz: dz / dist,
        topY,
        wallPoint: { x: closestX, z: closestZ },
        buildingName: name,
      };
    }
  }

  return best;
}

/**
 * Determines the highest walkable floor, stair, elevator, or rooftop elevation
 * below or slightly above currentY (up to +1.05m step-up).
 */
export function resolveVerticalSupport(
  x: number,
  z: number,
  currentY: number,
  system?: InteriorWorldSystem,
  colliders?: BuildingCollider[]
): { y: number; activeElevator: ElevatorUnit | null } {
  let highestY = 0;
  const maxStepUp = currentY + 1.05;

  if (system) {
    // 1. Check if standing inside an elevator cabin
    for (const el of system.elevators) {
      if (
        x >= el.minX &&
        x <= el.maxX &&
        z >= el.minZ &&
        z <= el.maxZ &&
        Math.abs(currentY - el.currentY) < 2.2
      ) {
        return { y: el.currentY, activeElevator: el };
      }
    }

    // 2. Check stair ramps
    for (const ramp of system.stairRamps) {
      if (x < ramp.minX || x > ramp.maxX || z < ramp.minZ || z > ramp.maxZ) {
        continue;
      }
      const coord = ramp.axis === 'z' ? z : x;
      const t = Math.max(
        0,
        Math.min(1, (coord - ramp.startCoord) / (ramp.endCoord - ramp.startCoord))
      );
      const rampY = ramp.startY + t * (ramp.endY - ramp.startY);
      if (rampY <= maxStepUp && rampY > highestY) {
        highestY = rampY;
      }
    }

    // 3. Check solid floor slabs (excluding stairwell/elevator cutouts)
    for (const slab of system.floorSlabs) {
      if (x < slab.minX || x > slab.maxX || z < slab.minZ || z > slab.maxZ) {
        continue;
      }
      let inCutout = false;
      for (const cut of slab.cutouts) {
        if (x > cut.minX && x < cut.maxX && z > cut.minZ && z < cut.maxZ) {
          inCutout = true;
          break;
        }
      }
      if (inCutout) continue;

      if (slab.y <= maxStepUp && slab.y > highestY) {
        highestY = slab.y;
      }
    }

    // 4. Enterable building rooftops
    for (const bz of system.buildingZones) {
      if (
        x >= bz.minX - 0.3 &&
        x <= bz.maxX + 0.3 &&
        z >= bz.minZ - 0.3 &&
        z <= bz.maxZ + 0.3
      ) {
        if (bz.roofY <= maxStepUp && bz.roofY > highestY) {
          highestY = bz.roofY;
        }
      }
    }
  }

  // 5. Exterior OSM building rooftops
  if (colliders) {
    const roofY = getBuildingRoofAt(x, z, colliders);
    if (roofY !== null && roofY <= maxStepUp && roofY > highestY) {
      highestY = roofY;
    }
  }

  return { y: highestY, activeElevator: null };
}

export function findNearestLightSwitch(
  x: number,
  y: number,
  z: number,
  switches: LightSwitchUnit[],
  maxDist = 2.6
): LightSwitchUnit | null {
  let best: LightSwitchUnit | null = null;
  let bestD = maxDist;
  for (const sw of switches) {
    if (Math.abs(sw.y - (y + 1.3)) > 1.8) continue;
    const d = Math.hypot(sw.x - x, sw.z - z);
    if (d < bestD) {
      bestD = d;
      best = sw;
    }
  }
  return best;
}

export function findNearestElevator(
  x: number,
  y: number,
  z: number,
  elevators: ElevatorUnit[],
  maxDist = 3.2
): ElevatorUnit | null {
  for (const el of elevators) {
    const cx = (el.minX + el.maxX) * 0.5;
    const cz = (el.minZ + el.maxZ) * 0.5;
    const d = Math.hypot(cx - x, cz - z);
    if (d < maxDist && Math.abs(el.currentY - y) < 2.2) {
      return el;
    }
  }
  return null;
}

const LED_ON_COLOR = new THREE.Color().setRGB(1.85, 1.75, 1.45);
const LED_OFF_COLOR = new THREE.Color(0x283240);

export function toggleLightSwitch(sw: LightSwitchUnit): boolean {
  sw.isOn = !sw.isOn;
  if (sw.ledInstancedMesh) {
    const col = sw.isOn ? LED_ON_COLOR : LED_OFF_COLOR;
    for (const idx of sw.ledIndices) {
      sw.ledInstancedMesh.setColorAt(idx, col);
    }
    if (sw.ledInstancedMesh.instanceColor) {
      sw.ledInstancedMesh.instanceColor.needsUpdate = true;
    }
  }
  if (sw.projectorBeam) {
    sw.projectorBeam.visible = sw.isOn;
  }
  const rockerMat = sw.toggleRocker.material as THREE.MeshStandardMaterial;
  const hex = sw.isOn ? 0xf59e0b : 0x475569;
  rockerMat.color.setHex(hex);
  rockerMat.emissive.setHex(hex);
  return sw.isOn;
}

const fanDummy = new THREE.Object3D();

export function updateInteriorSystems(
  dt: number,
  elapsedSec: number,
  system: InteriorWorldSystem
): void {
  // Spin GPU-instanced ceiling fan rotors
  if (system.instancedFans) {
    const { mesh, positions } = system.instancedFans;
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      fanDummy.position.set(p.x, p.y, p.z);
      fanDummy.rotation.set(0, elapsedSec * 6.5 + p.phase, 0);
      fanDummy.scale.set(1, 1, 1);
      fanDummy.updateMatrix();
      mesh.setMatrixAt(i, fanDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  // Spin any non-instanced fans
  const spinStep = dt * 6.5;
  for (let i = 0; i < system.fans.length; i++) {
    system.fans[i].rotation.y += spinStep;
  }

  // Animate teachers & students
  for (let i = 0; i < system.npcs.length; i++) {
    const npc = system.npcs[i];
    const t = elapsedSec * 2.2 + npc.phase;
    if (npc.role === 'teacher' && npc.rightArm) {
      npc.rightArm.rotation.x = -0.35 + Math.sin(t * 1.4) * 0.35;
      npc.group.rotation.y += Math.sin(t * 0.6) * 0.0015;
    } else if (npc.isSeated && npc.rightArm) {
      npc.rightArm.rotation.x = -0.55 + Math.sin(t * 3.0) * 0.08;
    } else if (!npc.isSeated) {
      npc.group.position.y = npc.baseY + Math.abs(Math.sin(t)) * 0.025;
    }
  }

  // Animate elevators smoothly between floors
  const liftSpeed = 3.2;
  for (const el of system.elevators) {
    const targetY = el.floorHeights[el.targetFloorIdx];
    const diff = targetY - el.currentY;
    if (Math.abs(diff) > 0.02) {
      el.isMoving = true;
      // Close doors while moving
      el.doorMeshes[0].position.x = -0.58;
      el.doorMeshes[1].position.x = 0.58;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), liftSpeed * dt);
      el.currentY += step;
      el.cabinGroup.position.y = el.currentY;
    } else {
      el.currentY = targetY;
      el.currentFloorIdx = el.targetFloorIdx;
      el.cabinGroup.position.y = el.currentY;
      el.isMoving = false;
      // Open doors smoothly when arrived
      el.doorMeshes[0].position.x = -1.12;
      el.doorMeshes[1].position.x = 1.12;
    }
  }
}
