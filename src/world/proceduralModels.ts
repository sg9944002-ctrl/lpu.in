import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingCollider, CampusWorldData, Vec2 } from '../types/campus';
import { isPointInPolygon } from './collision';

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  if (geos.length === 1) return geos[0];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

/**
 * Builds procedural architectural trim for OSM buildings:
 * - Rooftop parapet cornice ledges & penthouse/HVAC units
 * - Ground plinth foundations & mid-height sun-shade belt courses
 */
export function buildProceduralBuildingDetails(
  colliders: BuildingCollider[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ProceduralBuildingDetails';

  const trimGeos: THREE.BufferGeometry[] = [];
  const penthouseCenters: { x: number; y: number; z: number; w: number; d: number }[] = [];
  const hvacPoints: { x: number; y: number; z: number }[] = [];
  const tankPoints: { x: number; y: number; z: number }[] = [];

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const poly = b.polygon;
    if (poly.length < 3) continue;

    // 1. Procedural rooftop parapet border & ground plinth along edges (cap count for perf)
    if (i < 280) {
      for (let e = 0; e < poly.length; e++) {
        const a = poly[e];
        const p2 = poly[(e + 1) % poly.length];
        const dx = p2.x - a.x;
        const dz = p2.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 2.2) continue;

        const angle = Math.atan2(dx, dz);
        const mx = (a.x + p2.x) * 0.5;
        const mz = (a.z + p2.z) * 0.5;

        // Rooftop parapet rim
        const parapet = new THREE.BoxGeometry(0.45, 0.55, len + 0.25);
        parapet.rotateY(angle);
        parapet.translate(mx, b.height + 0.25, mz);
        trimGeos.push(parapet);

        // Belt cornice ledge halfway up taller buildings (>= 5 floors)
        if (b.levels >= 5 && e % 2 === 0) {
          const belt = new THREE.BoxGeometry(0.38, 0.24, len + 0.15);
          belt.rotateY(angle);
          belt.translate(mx, b.height * 0.5, mz);
          trimGeos.push(belt);
        }
      }
    }

    // 2. Procedural rooftop penthouse / HVAC / water tanks on larger buildings
    const bw = b.maxX - b.minX;
    const bd = b.maxZ - b.minZ;
    if (bw < 14 || bd < 14) continue;

    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    if (!isInsideCollider(cx, cz, b)) continue;

    if (bw >= 22 && bd >= 20 && penthouseCenters.length < 140) {
      penthouseCenters.push({
        x: cx,
        y: b.height,
        z: cz,
        w: Math.min(8, bw * 0.22),
        d: Math.min(7, bd * 0.22),
      });
    }

    const hvacX = cx + Math.min(5, bw * 0.22);
    const hvacZ = cz - Math.min(4, bd * 0.2);
    if (hvacPoints.length < 220 && isInsideCollider(hvacX, hvacZ, b)) {
      hvacPoints.push({ x: hvacX, y: b.height, z: hvacZ });
    }

    const tankX = cx - Math.min(5, bw * 0.22);
    const tankZ = cz + Math.min(4, bd * 0.2);
    if (tankPoints.length < 180 && isInsideCollider(tankX, tankZ, b)) {
      tankPoints.push({ x: tankX, y: b.height, z: tankZ });
    }
  }

  const mergedTrim = safeMerge(trimGeos);
  if (mergedTrim) {
    const trimMesh = new THREE.Mesh(
      mergedTrim,
      new THREE.MeshStandardMaterial({
        color: 0xd6d3cd,
        roughness: 0.78,
      })
    );
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    group.add(trimMesh);
  }

  // Instanced Rooftop Stair/Lift Penthouses
  if (penthouseCenters.length > 0) {
    const phGeo = new THREE.BoxGeometry(1, 2.6, 1);
    phGeo.translate(0, 1.3, 0);
    const phMesh = new THREE.InstancedMesh(
      phGeo,
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 }),
      penthouseCenters.length
    );
    const dummy = new THREE.Object3D();
    penthouseCenters.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, (i % 4) * (Math.PI * 0.5), 0);
      dummy.scale.set(p.w, 1, p.d);
      dummy.updateMatrix();
      phMesh.setMatrixAt(i, dummy.matrix);
    });
    phMesh.castShadow = true;
    phMesh.receiveShadow = true;
    phMesh.instanceMatrix.needsUpdate = true;
    group.add(phMesh);
  }

  // Instanced HVAC Chiller Units
  if (hvacPoints.length > 0) {
    const hvacGeo = new THREE.BoxGeometry(2.4, 1.1, 1.6);
    hvacGeo.translate(0, 0.55, 0);
    const hvacMesh = new THREE.InstancedMesh(
      hvacGeo,
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        metalness: 0.35,
        roughness: 0.55,
      }),
      hvacPoints.length
    );
    const dummy = new THREE.Object3D();
    hvacPoints.forEach((h, i) => {
      dummy.position.set(h.x, h.y, h.z);
      dummy.rotation.set(0, (i % 2) * Math.PI * 0.5, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hvacMesh.setMatrixAt(i, dummy.matrix);
    });
    hvacMesh.castShadow = true;
    hvacMesh.instanceMatrix.needsUpdate = true;
    group.add(hvacMesh);
  }

  // Instanced Cylindrical Rooftop Water Tanks (iconic Indian campus rooftops)
  if (tankPoints.length > 0) {
    const tankGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.9, 12);
    tankGeo.translate(0, 0.95, 0);
    const tankMesh = new THREE.InstancedMesh(
      tankGeo,
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65 }),
      tankPoints.length
    );
    const dummy = new THREE.Object3D();
    tankPoints.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tankMesh.setMatrixAt(i, dummy.matrix);
    });
    tankMesh.castShadow = true;
    tankMesh.instanceMatrix.needsUpdate = true;
    group.add(tankMesh);
  }

  return group;
}

/**
 * Builds procedural campus environment props:
 * - Royal Palm Trees & Multi-Crown Shade Trees
 * - Curved-Arm Streetlamps along roads
 * - Wooden/Steel Park Benches along walkways
 * - Monumental LPU Main Entrance Arch Gate
 * - Sports Basketball Hoops & Stadium Floodlights
 */
export function buildProceduralCampusProps(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ProceduralCampusProps';

  // 1. Procedural Palm Trees along major roads
  const palmPositions = collectPalmPositions(worldData, colliders);
  if (palmPositions.length > 0) {
    const palmGeo = buildProceduralPalmGeometry();
    const palmTrunkMesh = new THREE.InstancedMesh(
      palmGeo.trunk,
      new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.92 }),
      palmPositions.length
    );
    const palmFrondMesh = new THREE.InstancedMesh(
      palmGeo.fronds,
      new THREE.MeshStandardMaterial({
        color: 0x2f8545,
        roughness: 0.78,
        side: THREE.DoubleSide,
      }),
      palmPositions.length
    );
    const dummy = new THREE.Object3D();
    palmPositions.forEach((p, idx) => {
      const s = 0.85 + ((idx * 13) % 7) * 0.06;
      dummy.position.set(p.x, 0, p.z);
      dummy.rotation.set(0, (idx * 2.1) % (Math.PI * 2), 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      palmTrunkMesh.setMatrixAt(idx, dummy.matrix);
      palmFrondMesh.setMatrixAt(idx, dummy.matrix);
    });
    palmTrunkMesh.castShadow = true;
    palmFrondMesh.castShadow = true;
    palmTrunkMesh.instanceMatrix.needsUpdate = true;
    palmFrondMesh.instanceMatrix.needsUpdate = true;
    group.add(palmTrunkMesh, palmFrondMesh);
  }

  // 2. Procedural Streetlamps along campus roads
  const lampTransforms = collectStreetlampTransforms(worldData, colliders);
  if (lampTransforms.length > 0) {
    const lampParts = buildStreetlampGeometry();
    const poleMesh = new THREE.InstancedMesh(
      lampParts.pole,
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.7,
        roughness: 0.35,
      }),
      lampTransforms.length
    );
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfde68a,
      emissiveIntensity: 1.55,
    });
    lampBulbMat.userData.isStreetLampBulb = true;
    const bulbMesh = new THREE.InstancedMesh(
      lampParts.bulb,
      lampBulbMat,
      lampTransforms.length
    );
    const dummy = new THREE.Object3D();
    lampTransforms.forEach((lt, i) => {
      dummy.position.set(lt.x, 0, lt.z);
      dummy.rotation.set(0, lt.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMesh.setMatrixAt(i, dummy.matrix);
      bulbMesh.setMatrixAt(i, dummy.matrix);
    });
    poleMesh.castShadow = true;
    poleMesh.instanceMatrix.needsUpdate = true;
    bulbMesh.instanceMatrix.needsUpdate = true;
    group.add(poleMesh, bulbMesh);
  }

  // 3. Procedural Campus Benches along walkways
  const benchTransforms = collectBenchTransforms(worldData, colliders);
  if (benchTransforms.length > 0) {
    const benchParts = buildBenchGeometry();
    const woodMesh = new THREE.InstancedMesh(
      benchParts.wood,
      new THREE.MeshStandardMaterial({ color: 0x9c6644, roughness: 0.8 }),
      benchTransforms.length
    );
    const frameMesh = new THREE.InstancedMesh(
      benchParts.frame,
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.65,
        roughness: 0.4,
      }),
      benchTransforms.length
    );
    const dummy = new THREE.Object3D();
    benchTransforms.forEach((bt, i) => {
      dummy.position.set(bt.x, 0, bt.z);
      dummy.rotation.set(0, bt.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      woodMesh.setMatrixAt(i, dummy.matrix);
      frameMesh.setMatrixAt(i, dummy.matrix);
    });
    woodMesh.castShadow = true;
    woodMesh.instanceMatrix.needsUpdate = true;
    frameMesh.instanceMatrix.needsUpdate = true;
    group.add(woodMesh, frameMesh);
  }

  // 4. Procedural Monumental LPU Main Entrance Arch Gate (near Flagpole)
  group.add(buildMainEntranceArch(265, -458));

  // 5. Procedural Sports Court Props (GPU-Instanced Hoops & Floodlights)
  group.add(buildSportsProps());

  // 6. GPU-Instanced Campus Shrubs & Hedges along walkways (260 instances, 1 draw call)
  const shrubMesh = buildInstancedCampusShrubs(worldData, colliders);
  if (shrubMesh) group.add(shrubMesh);

  // 7. Procedural Distant Horizon Hills (flat inside campus, undulating hills outside r > 920m)
  group.add(buildPerimeterHills());

  return group;
}

function isInsideCollider(
  x: number,
  z: number,
  b: BuildingCollider
): boolean {
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  if (!isPointInPolygon(x, z, b.polygon)) return false;
  for (const h of b.holes) {
    if (isPointInPolygon(x, z, h)) return false;
  }
  return true;
}

function isBlockedByBuilding(
  x: number,
  z: number,
  colliders: BuildingCollider[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (
      x < b.minX - 2.2 ||
      x > b.maxX + 2.2 ||
      z < b.minZ - 2.2 ||
      z > b.maxZ + 2.2
    ) {
      continue;
    }
    if (isPointInPolygon(x, z, b.polygon)) return true;
  }
  return false;
}

function buildProceduralPalmGeometry(): {
  trunk: THREE.BufferGeometry;
  fronds: THREE.BufferGeometry;
} {
  const segs: THREE.BufferGeometry[] = [];
  const height = 7.2;
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const rBot = 0.28 - i * 0.025;
    const rTop = 0.24 - i * 0.025;
    const segH = height / steps;
    const g = new THREE.CylinderGeometry(rTop, rBot, segH + 0.08, 7);
    const lean = Math.pow(i / steps, 1.5) * 0.55;
    g.translate(lean, i * segH + segH * 0.5, 0);
    segs.push(g);
  }
  const trunk = safeMerge(segs) ?? new THREE.CylinderGeometry(0.15, 0.28, 7, 7);

  const fronds: THREE.BufferGeometry[] = [];
  const frondCount = 7;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const leaf = new THREE.ConeGeometry(0.52, 2.7, 4);
    leaf.scale(1, 1, 0.24);
    leaf.rotateX(Math.PI * 0.58);
    leaf.translate(0, 0, 1.35);
    leaf.rotateY(ang);
    leaf.translate(0.55, height - 0.1, 0);
    fronds.push(leaf);
  }
  const mergedFronds = safeMerge(fronds) ?? new THREE.SphereGeometry(1.5, 6, 6);
  return { trunk, fronds: mergedFronds };
}

function buildStreetlampGeometry(): {
  pole: THREE.BufferGeometry;
  bulb: THREE.BufferGeometry;
} {
  const post = new THREE.CylinderGeometry(0.08, 0.13, 5.4, 8);
  post.translate(0, 2.7, 0);
  const arm = new THREE.BoxGeometry(0.09, 0.09, 1.45);
  arm.translate(0, 5.35, 0.65);
  const housing = new THREE.BoxGeometry(0.28, 0.1, 0.48);
  housing.translate(0, 5.38, 1.28);

  const pole = safeMerge([post, arm, housing]) ?? post;
  const bulb = new THREE.BoxGeometry(0.22, 0.06, 0.4);
  bulb.translate(0, 5.31, 1.28);
  return { pole, bulb };
}

function buildBenchGeometry(): {
  wood: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
} {
  const seat = new THREE.BoxGeometry(1.8, 0.07, 0.5);
  seat.translate(0, 0.48, 0);
  const back = new THREE.BoxGeometry(1.8, 0.42, 0.07);
  back.rotateX(-0.15);
  back.translate(0, 0.78, -0.24);
  const wood = safeMerge([seat, back]) ?? seat;

  const legL = new THREE.BoxGeometry(0.08, 0.48, 0.46);
  legL.translate(-0.75, 0.24, 0);
  const legR = new THREE.BoxGeometry(0.08, 0.48, 0.46);
  legR.translate(0.75, 0.24, 0);
  const frame = safeMerge([legL, legR]) ?? legL;
  return { wood, frame };
}

function collectPalmPositions(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < worldData.minimapPaths.length && out.length < 130; i++) {
    const path = worldData.minimapPaths[i];
    if (path.kind !== 'road' || path.points.length < 2) continue;
    for (let j = 0; j < path.points.length - 1 && out.length < 130; j += 3) {
      const a = path.points[j];
      const b = path.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = path.width * 0.5 + 2.4;
      const px = (a.x + b.x) * 0.5 + nx * offset * (j % 2 === 0 ? 1 : -1);
      const pz = (a.z + b.z) * 0.5 + nz * offset * (j % 2 === 0 ? 1 : -1);
      if (!isBlockedByBuilding(px, pz, colliders)) {
        out.push({ x: px, z: pz });
      }
    }
  }
  return out;
}

export function collectStreetlampTransforms(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): Array<{ x: number; z: number; yaw: number }> {
  const out: Array<{ x: number; z: number; yaw: number }> = [];
  for (let i = 0; i < worldData.minimapPaths.length && out.length < 220; i++) {
    const path = worldData.minimapPaths[i];
    if (path.kind !== 'road' || path.points.length < 2) continue;
    for (let j = 0; j < path.points.length - 1 && out.length < 220; j += 2) {
      const a = path.points[j];
      const b = path.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 14) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = j % 4 === 0 ? 1 : -1;
      const offset = path.width * 0.5 + 1.1;
      const lx = (a.x + b.x) * 0.5 + nx * offset * side;
      const lz = (a.z + b.z) * 0.5 + nz * offset * side;
      if (!isBlockedByBuilding(lx, lz, colliders)) {
        // Point lamp arm inward toward road
        const yaw = Math.atan2(-nx * side, -nz * side);
        out.push({ x: lx, z: lz, yaw });
      }
    }
  }
  return out;
}

function collectBenchTransforms(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): Array<{ x: number; z: number; yaw: number }> {
  const out: Array<{ x: number; z: number; yaw: number }> = [];
  for (let i = 0; i < worldData.minimapPaths.length && out.length < 95; i++) {
    const path = worldData.minimapPaths[i];
    if (path.kind !== 'walkway' || path.points.length < 2) continue;
    const a = path.points[0];
    const b = path.points[1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 8) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const bx = (a.x + b.x) * 0.5 + nx * (path.width * 0.5 + 1.3);
    const bz = (a.z + b.z) * 0.5 + nz * (path.width * 0.5 + 1.3);
    if (!isBlockedByBuilding(bx, bz, colliders)) {
      out.push({ x: bx, z: bz, yaw: Math.atan2(-nx, -nz) });
    }
  }
  return out;
}

function buildMainEntranceArch(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = -0.52;

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    roughness: 0.75,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    color: 0xb8533c,
    roughness: 0.72,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.65,
    roughness: 0.35,
  });

  // Left & Right monumental angled gate piers
  for (const sx of [-10.5, 10.5]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(3.4, 9.8, 3.2), stoneMat);
    pier.position.set(sx, 4.9, 0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    g.add(pier);

    const accentStrip = new THREE.Mesh(
      new THREE.BoxGeometry(3.55, 2.2, 3.35),
      brickMat
    );
    accentStrip.position.set(sx, 7.6, 0);
    g.add(accentStrip);
  }

  // Sweeping upper arch beam & canopy
  const beam = new THREE.Mesh(new THREE.BoxGeometry(25.5, 1.8, 3.8), steelMat);
  beam.position.set(0, 10.6, 0);
  beam.castShadow = true;
  g.add(beam);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(27.5, 0.35, 5.4), stoneMat);
  canopy.position.set(0, 11.65, 0);
  canopy.castShadow = true;
  g.add(canopy);

  // Illuminated LPU Gate Emblem
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 96;
  const ctx = signCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 88, 512, 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LOVELY PROFESSIONAL UNIVERSITY', 256, 60);
  }
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(16, 1.6, 4.05),
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 1.2,
    })
  );
  signBoard.position.set(0, 10.6, 0);
  g.add(signBoard);

  return g;
}

function buildSportsProps(): THREE.Group {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.7,
    roughness: 0.32,
  });
  const boardMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.15,
    clearcoat: 0.85,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.4,
  });

  // GPU-Instanced Basketball Hoops (6 hoops -> 3 draw calls total)
  const courtXs = [-327, -301, -277];
  const hoopCoords: Array<{ cx: number; hz: number; side: number }> = [];
  for (const cx of courtXs) {
    for (const side of [-1, 1]) {
      hoopCoords.push({ cx, hz: 602 + side * 12.5, side });
    }
  }
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.12, 3.4, 8),
    poleMat,
    hoopCoords.length
  );
  const boards = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.7, 1.05, 0.08),
    boardMat,
    hoopCoords.length
  );
  const rimGeo = new THREE.TorusGeometry(0.28, 0.035, 6, 16);
  rimGeo.rotateX(Math.PI * 0.5);
  const rims = new THREE.InstancedMesh(rimGeo, rimMat, hoopCoords.length);

  const dummy = new THREE.Object3D();
  hoopCoords.forEach((h, i) => {
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);

    dummy.position.set(h.cx, 1.7, h.hz);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(h.cx, 3.35, h.hz - h.side * 0.45);
    dummy.updateMatrix();
    boards.setMatrixAt(i, dummy.matrix);

    dummy.position.set(h.cx, 3.05, h.hz - h.side * 0.8);
    dummy.updateMatrix();
    rims.setMatrixAt(i, dummy.matrix);
  });
  poles.castShadow = true;
  poles.instanceMatrix.needsUpdate = true;
  boards.instanceMatrix.needsUpdate = true;
  rims.instanceMatrix.needsUpdate = true;
  g.add(poles, boards, rims);

  // GPU-Instanced Stadium Floodlight Towers (4 towers -> 2 draw calls)
  const towerCorners = [
    [-345, 588],
    [-258, 588],
    [-345, 695],
    [-258, 695],
  ];
  const floodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfef9c3,
    emissiveIntensity: 2.2,
  });
  floodMat.userData.isFloodlight = true;
  const masts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.25, 0.42, 18, 8),
    poleMat,
    towerCorners.length
  );
  const racks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(3.2, 1.2, 0.4),
    floodMat,
    towerCorners.length
  );
  towerCorners.forEach(([tx, tz], i) => {
    dummy.position.set(tx, 9, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    masts.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 18.2, tz);
    dummy.lookAt(-300, 0, 640);
    dummy.updateMatrix();
    racks.setMatrixAt(i, dummy.matrix);
  });
  masts.castShadow = true;
  masts.instanceMatrix.needsUpdate = true;
  racks.instanceMatrix.needsUpdate = true;
  g.add(masts, racks);

  return g;
}

function buildInstancedCampusShrubs(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): THREE.InstancedMesh | null {
  const spots: Array<{ x: number; z: number; s: number }> = [];
  for (let i = 0; i < worldData.minimapPaths.length && spots.length < 260; i++) {
    const path = worldData.minimapPaths[i];
    if (path.points.length < 2) continue;
    for (let j = 0; j < path.points.length - 1 && spots.length < 260; j += 2) {
      const a = path.points[j];
      const b = path.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = (i + j) % 2 === 0 ? 1 : -1;
      const offset = path.width * 0.5 + 1.45;
      const sx = (a.x + b.x) * 0.5 + nx * offset * side;
      const sz = (a.z + b.z) * 0.5 + nz * offset * side;
      if (!isBlockedByBuilding(sx, sz, colliders)) {
        spots.push({ x: sx, z: sz, s: 0.75 + ((i * 7 + j * 3) % 5) * 0.14 });
      }
    }
  }
  if (spots.length === 0) return null;

  const bushGeo = new THREE.DodecahedronGeometry(0.65, 1);
  bushGeo.scale(1.2, 0.85, 1.2);
  bushGeo.translate(0, 0.45, 0);
  const bushMesh = new THREE.InstancedMesh(
    bushGeo,
    new THREE.MeshStandardMaterial({ color: 0x3f8f44, roughness: 0.88 }),
    spots.length
  );
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  spots.forEach((sp, i) => {
    dummy.position.set(sp.x, 0, sp.z);
    dummy.rotation.set(0, (i * 1.1) % (Math.PI * 2), 0);
    dummy.scale.set(sp.s, sp.s, sp.s);
    dummy.updateMatrix();
    bushMesh.setMatrixAt(i, dummy.matrix);
    tint.setHSL(0.32 + ((i % 4) - 1.5) * 0.015, 0.46, 0.34 + (i % 3) * 0.04);
    bushMesh.setColorAt(i, tint);
  });
  bushMesh.castShadow = true;
  bushMesh.receiveShadow = true;
  bushMesh.instanceMatrix.needsUpdate = true;
  if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
  return bushMesh;
}

function buildPerimeterHills(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(4200, 4200, 68, 68);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 920) {
      const t = Math.min(1, (r - 920) / 700);
      const ridge =
        (Math.sin(x * 0.0045) * Math.cos(z * 0.0042) +
          0.5 * Math.sin((x + z) * 0.008)) *
          18 +
        14;
      pos.setY(i, Math.max(0, ridge) * t * t);
    } else {
      pos.setY(i, -0.06);
    }
  }
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0x4b7440,
      roughness: 0.96,
      metalness: 0,
    })
  );
  mesh.receiveShadow = true;
  mesh.name = 'ProceduralPerimeterHills';
  return mesh;
}
