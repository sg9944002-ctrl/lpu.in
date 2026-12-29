import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingCollider, CampusWorldData, Vec2 } from '../types/campus';
import { isPointInPolygon } from './collision';
import {
  buildProceduralBuildingDetails,
  buildProceduralCampusProps,
} from './proceduralModels';

/**
 * Adds vivid sunny daytime sky dome + clouds, instanced campus trees,
 * rooftop solar arrays, and the Main Entrance flagpole landmark.
 */
export function buildCampusDetails(
  worldData: CampusWorldData
): THREE.Group {
  const details = new THREE.Group();
  details.name = 'LPUCampusDetails';

  // 1. Vivid sunny blue gradient Sky Dome (matching iviewd.com/lpu2 daytime look)
  const skyGeo = new THREE.SphereGeometry(2400, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1d6fe8) },
      midColor: { value: new THREE.Color(0x6ec1f8) },
      bottomColor: { value: new THREE.Color(0xdcf0ff) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        float t1 = smoothstep(0.0, 0.25, max(h, 0.0));
        float t2 = smoothstep(0.22, 0.78, max(h, 0.0));
        vec3 col = mix(bottomColor, midColor, t1);
        col = mix(col, topColor, t2);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  skyMat.userData.isSkyDome = true;
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'SunnySkyDome';
  details.add(skyDome);

  // 2. Soft sunlit cumulus cloud puffs high in the sky
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 256;
  cloudCanvas.height = 128;
  const cctx = cloudCanvas.getContext('2d');
  if (cctx) {
    cctx.clearRect(0, 0, 256, 128);
    const puffs = [
      [80, 74, 42],
      [124, 58, 52],
      [168, 72, 40],
      [105, 80, 36],
      [148, 82, 34],
    ];
    for (const [cx, cy, r] of puffs) {
      const g = cctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
      g.addColorStop(0.6, 'rgba(241, 248, 255, 0.45)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
      cctx.fillStyle = g;
      cctx.beginPath();
      cctx.arc(cx, cy, r, 0, Math.PI * 2);
      cctx.fill();
    }
  }
  const cloudTex = new THREE.CanvasTexture(cloudCanvas);
  const cloudMat = new THREE.SpriteMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  cloudMat.userData.isCloud = true;
  const cloudCount = 28;
  for (let i = 0; i < cloudCount; i++) {
    const angle = (i / cloudCount) * Math.PI * 2;
    const dist = 950 + (i % 3) * 260;
    const sprite = new THREE.Sprite(cloudMat);
    sprite.position.set(
      Math.cos(angle) * dist,
      260 + (i % 4) * 45,
      Math.sin(angle) * dist
    );
    const scale = 280 + (i % 3) * 90;
    sprite.scale.set(scale * 1.9, scale, 1);
    details.add(sprite);
  }

  // 3. Instanced Multi-Canopy Campus Trees along avenues & inside parks
  const treePositions = collectTreePositions(worldData);
  if (treePositions.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 2.6, 6);
    trunkGeo.translate(0, 1.3, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4f35,
      roughness: 0.9,
    });

    const crownMain = new THREE.DodecahedronGeometry(1.75, 1);
    crownMain.translate(0, 3.6, 0);
    const crownTop = new THREE.DodecahedronGeometry(1.2, 1);
    crownTop.translate(0.35, 4.75, -0.2);
    const crownGeo =
      mergeGeometries([crownMain, crownTop], false) ?? crownMain;
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0x3b873e,
      roughness: 0.85,
    });

    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      trunkMat,
      treePositions.length
    );
    const crowns = new THREE.InstancedMesh(
      crownGeo,
      crownMat,
      treePositions.length
    );
    trunks.castShadow = true;
    crowns.castShadow = true;
    crowns.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    treePositions.forEach((p, idx) => {
      const s = 0.8 + ((idx * 17) % 10) * 0.06;
      dummy.position.set(p.x, 0, p.z);
      dummy.rotation.y = (idx * 1.37) % (Math.PI * 2);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      crowns.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(0.3 + ((idx % 5) - 2) * 0.015, 0.45, 0.36 + (idx % 3) * 0.04);
      crowns.setColorAt(idx, tint);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

    details.add(trunks, crowns);
  }

  // 4. Rooftop Solar Panel Arrays (signature LPU rooftop detail)
  const solarPlacements = collectSolarPlacements(worldData.colliders);
  if (solarPlacements.length > 0) {
    const panelGeo = new THREE.BoxGeometry(5.5, 0.18, 3.2);
    const panelMat = new THREE.MeshPhysicalMaterial({
      color: 0x132b52,
      roughness: 0.12,
      metalness: 0.68,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.95,
      envMapIntensity: 1.5,
    });
    const solarMesh = new THREE.InstancedMesh(
      panelGeo,
      panelMat,
      solarPlacements.length
    );
    const dummy = new THREE.Object3D();
    solarPlacements.forEach((sp, i) => {
      dummy.position.set(sp.x, sp.y + 0.35, sp.z);
      dummy.rotation.set(0.22, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      solarMesh.setMatrixAt(i, dummy.matrix);
    });
    solarMesh.instanceMatrix.needsUpdate = true;
    details.add(solarMesh);
  }

  // 5. Main Entrance Landmark: Monumental Gate Pedestal & Tall Indian Flagpole
  const entranceGroup = buildMainEntranceLandmark(256, -445);
  details.add(entranceGroup);

  // 6. Procedural Architectural Trim, Rooftop Penthouses/HVAC/Tanks & Campus Props
  details.add(buildProceduralBuildingDetails(worldData.colliders));
  details.add(buildProceduralCampusProps(worldData, worldData.colliders));

  return details;
}

function isInsideAnyBuilding(
  x: number,
  z: number,
  colliders: BuildingCollider[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (
      x < b.minX - 2 ||
      x > b.maxX + 2 ||
      z < b.minZ - 2 ||
      z > b.maxZ + 2
    ) {
      continue;
    }
    if (isPointInPolygon(x, z, b.polygon)) return true;
  }
  return false;
}

function collectTreePositions(worldData: CampusWorldData): Vec2[] {
  const out: Vec2[] = [];
  const maxTrees = 340;

  // Trees inside green areas
  for (const area of worldData.minimapAreas) {
    if (area.kind !== 'green' || area.polygon.length < 3) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of area.polygon) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const step = 28;
    for (let x = minX + 6; x < maxX - 6 && out.length < maxTrees; x += step) {
      for (let z = minZ + 6; z < maxZ - 6 && out.length < maxTrees; z += step) {
        if (
          isPointInPolygon(x, z, area.polygon) &&
          !isInsideAnyBuilding(x, z, worldData.colliders)
        ) {
          out.push({ x, z });
        }
      }
    }
  }

  // Avenue trees flanking major roads
  for (let i = 0; i < worldData.minimapPaths.length && out.length < maxTrees; i++) {
    const path = worldData.minimapPaths[i];
    if (path.kind !== 'road' || path.points.length < 2) continue;
    for (let j = 0; j < path.points.length - 1 && out.length < maxTrees; j += 2) {
      const a = path.points[j];
      const b = path.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = path.width * 0.5 + 3.2;
      const mx = (a.x + b.x) * 0.5 + nx * offset * (j % 4 === 0 ? 1 : -1);
      const mz = (a.z + b.z) * 0.5 + nz * offset * (j % 4 === 0 ? 1 : -1);
      if (!isInsideAnyBuilding(mx, mz, worldData.colliders)) {
        out.push({ x: mx, z: mz });
      }
    }
  }

  return out;
}

function collectSolarPlacements(
  colliders: BuildingCollider[]
): { x: number; y: number; z: number }[] {
  const panels: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < colliders.length && panels.length < 180; i++) {
    const b = colliders[i];
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    // Place solar panels on broad flat academic roofs
    if (w < 26 || d < 22 || i % 2 !== 0) continue;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    for (const dx of [-7, 0, 7]) {
      for (const dz of [-5, 5]) {
        const px = cx + dx;
        const pz = cz + dz;
        if (isPointInPolygon(px, pz, b.polygon)) {
          let inHole = false;
          for (const hole of b.holes) {
            if (isPointInPolygon(px, pz, hole)) {
              inHole = true;
              break;
            }
          }
          if (!inHole) {
            panels.push({ x: px, y: b.height, z: pz });
          }
        }
      }
    }
  }
  return panels;
}

function buildMainEntranceLandmark(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Landscaped stone pedestal
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.8, 0.9, 24),
    new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.8 })
  );
  base.position.y = 0.45;
  base.receiveShadow = true;
  g.add(base);

  // Tall stainless flagpole
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.22, 26, 12),
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.75,
      roughness: 0.25,
    })
  );
  pole.position.y = 13;
  pole.castShadow = true;
  g.add(pole);

  // Indian Tricolour Flag canvas texture
  const fCanvas = document.createElement('canvas');
  fCanvas.width = 192;
  fCanvas.height = 128;
  const fctx = fCanvas.getContext('2d');
  if (fctx) {
    fctx.fillStyle = '#ff9933';
    fctx.fillRect(0, 0, 192, 42);
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 42, 192, 44);
    fctx.fillStyle = '#138808';
    fctx.fillRect(0, 86, 192, 42);
    fctx.strokeStyle = '#000080';
    fctx.lineWidth = 2.5;
    fctx.beginPath();
    fctx.arc(96, 64, 14, 0, Math.PI * 2);
    fctx.stroke();
  }
  const flagTex = new THREE.CanvasTexture(fCanvas);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 3.8),
    new THREE.MeshStandardMaterial({
      map: flagTex,
      side: THREE.DoubleSide,
      roughness: 0.7,
    })
  );
  flag.position.set(2.9, 23.8, 0);
  g.add(flag);

  return g;
}
