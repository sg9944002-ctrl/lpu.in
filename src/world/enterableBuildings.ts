import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  AnimatedNpc,
  ElevatorUnit,
  FloorSlab,
  InstancedFanData,
  InteriorWorldSystem,
  LightSwitchUnit,
  SchoolTheme,
  StairRamp,
  WallBoxCollider,
} from '../types/interior';
import {
  createSchoolTextures,
  createSignBannerTexture,
  type SchoolTextureSet,
} from './schoolTextures';
import { createVolumetricBeamMaterial } from './volumetricLights';

interface BuildingSpec {
  id: string;
  excludeOsmIds: string[];
  name: string;
  shortTitle: string;
  subtitle: string;
  theme: SchoolTheme;
  accentHex: string;
  brickHex: number;
  cx: number;
  cz: number;
  floors: number;
  roomTitles: string[];
}

const ENTERABLE_BUILDINGS: BuildingSpec[] = [
  {
    id: 'bldg-eng-design',
    excludeOsmIds: ['way/422437887', 'way/422437888'],
    name: 'School of Engineering & Design',
    shortTitle: 'SCHOOL OF ENGINEERING & DESIGN',
    subtitle: 'CAD Studios • Robotics Labs • Smart Lecture Halls',
    theme: 'engineering',
    accentHex: '#38bdf8',
    brickHex: 0xc2b29b,
    cx: 62,
    cz: -61,
    floors: 3,
    roomTitles: [
      'CAD & 3D Design Studio',
      'Structural Engineering Hall',
      'Mechanical Workshop Classroom',
      'Design Critique Studio',
      'Robotics & Mechatronics Lab',
      'Architecture Lecture Hall',
      'Smart Seminar Room A',
      'Innovation Studio B',
      'Project Design Lab',
      'Senior Thesis Hall',
      'Fluid Mechanics Classroom',
      'CAD Capstone Theatre',
    ],
  },
  {
    id: 'bldg-lit-cse',
    excludeOsmIds: ['way/354755644'],
    name: 'Lovely Institute of Technology',
    shortTitle: 'LOVELY INSTITUTE OF TECHNOLOGY',
    subtitle: 'School of Computer Science • AI & Cloud Labs',
    theme: 'cse',
    accentHex: '#2563eb',
    brickHex: 0xb8533c,
    cx: 185,
    cz: -434,
    floors: 3,
    roomTitles: [
      'Google & iMac Coding Lab',
      'AI & Deep Learning Hall',
      'Data Structures Classroom',
      'Cloud Computing Lab',
      'Cybersecurity & Networks Lab',
      'Algorithms Smart Hall',
      'Software Engineering Studio',
      'Machine Learning Theatre',
      'Operating Systems Lab',
      'Compiler Design Room',
      'GPU Research Cluster Lab',
      'Capstone Coding Arena',
    ],
  },
  {
    id: 'bldg-management',
    excludeOsmIds: ['way/354743583'],
    name: 'Lovely Institute of Management',
    shortTitle: 'LOVELY INSTITUTE OF MANAGEMENT',
    subtitle: 'Mittal School of Business • Finance & Strategy',
    theme: 'management',
    accentHex: '#f59e0b',
    brickHex: 0xdfd2bc,
    cx: 365,
    cz: -514,
    floors: 2,
    roomTitles: [
      'Business Case Seminar Room',
      'Marketing Strategy Hall',
      'HR & Leadership Studio',
      'Operations Analytics Room',
      'Finance & Trading Terminal Lab',
      'Executive MBA Boardroom',
      'Global Economics Theatre',
      'Entrepreneurship Pitch Hall',
    ],
  },
  {
    id: 'bldg-pharmacy',
    excludeOsmIds: ['way/354830243'],
    name: 'Lovely Institute of Pharmacy',
    shortTitle: 'LOVELY INSTITUTE OF PHARMACY',
    subtitle: 'School of Pharmaceutical Sciences • Bio-Assay Labs',
    theme: 'pharmacy',
    accentHex: '#10b981',
    brickHex: 0xc96f4b,
    cx: 217,
    cz: -397,
    floors: 2,
    roomTitles: [
      'Pharmacology Wet Lab',
      'Clinical Pharmacy Classroom',
      'Pharmaceutics Formulation Lab',
      'Medicinal Chemistry Hall',
      'Drug Synthesis Theatre',
      'HPLC Instrumentation Lab',
      'Toxicology Research Room',
      'Biotech Lecture Hall',
    ],
  },
];

// Shared architectural dimensions per building (30m x 22m, 4.2m per floor)
const HALF_W = 15;
const HALF_D = 11;
const FLOOR_H = 4.2;
const BASE_Y = 0.2;
const WALL_T = 0.35;

interface InstancePlacement {
  x: number;
  y: number;
  z: number;
  yaw?: number;
}

interface InteriorInstanceBuckets {
  deskTops: InstancePlacement[];
  deskLegs: InstancePlacement[];
  chairShells: InstancePlacement[];
  chairPoles: InstancePlacement[];
  monitorStands: InstancePlacement[];
  monitorBezels: InstancePlacement[];
  monitorScreensByTheme: Record<SchoolTheme, InstancePlacement[]>;
  projectorBodies: InstancePlacement[];
  projectorPoles: InstancePlacement[];
  podiums: InstancePlacement[];
  acBodies: InstancePlacement[];
  acLeds: InstancePlacement[];
  fanMounts: InstancePlacement[];
  fanRotors: Array<{ x: number; y: number; z: number; phase: number }>;
  ledPanels: InstancePlacement[];
  switchPlates: InstancePlacement[];
  stairSteps: InstancePlacement[];
  stairLandings: InstancePlacement[];
  stairDividers: InstancePlacement[];
}

function buildInstancedBatch(
  parent: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: InstancePlacement[],
  castShadow = false,
  receiveShadow = true
): THREE.InstancedMesh | null {
  if (items.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(0, it.yaw ?? 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);
  return mesh;
}

export function buildEnterableBuildings(): {
  group: THREE.Group;
  system: InteriorWorldSystem;
} {
  const root = new THREE.Group();
  root.name = 'EnterableSchoolBuildings';

  const schoolTex = createSchoolTextures();

  const excludedOsmIds = new Set<string>();
  const wallColliders: WallBoxCollider[] = [];
  const floorSlabs: FloorSlab[] = [];
  const stairRamps: StairRamp[] = [];
  const elevators: ElevatorUnit[] = [];
  const lightSwitches: LightSwitchUnit[] = [];
  const fans: THREE.Object3D[] = [];
  const npcs: AnimatedNpc[] = [];
  const buildingZones: InteriorWorldSystem['buildingZones'] = [];

  const buckets: InteriorInstanceBuckets = {
    deskTops: [],
    deskLegs: [],
    chairShells: [],
    chairPoles: [],
    monitorStands: [],
    monitorBezels: [],
    monitorScreensByTheme: {
      cse: [],
      management: [],
      pharmacy: [],
      engineering: [],
    },
    projectorBodies: [],
    projectorPoles: [],
    podiums: [],
    acBodies: [],
    acLeds: [],
    fanMounts: [],
    fanRotors: [],
    ledPanels: [],
    switchPlates: [],
    stairSteps: [],
    stairLandings: [],
    stairDividers: [],
  };

  // Shared PBR materials for furniture, glass & architecture
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.32,
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.5,
    reflectivity: 0.95,
    envMapIntensity: 1.6,
  });
  const metalFrameMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.28,
    metalness: 0.84,
    envMapIntensity: 1.25,
  });
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: schoolTex.floorTile,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.38,
    clearcoatRoughness: 0.25,
  });
  const innerWallMat = new THREE.MeshStandardMaterial({
    map: schoolTex.interiorWall,
    roughness: 0.86,
    metalness: 0.0,
  });
  const deskMat = new THREE.MeshPhysicalMaterial({
    map: schoolTex.woodDesk,
    roughness: 0.55,
    clearcoat: 0.22,
    clearcoatRoughness: 0.35,
  });
  const chairMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.58,
    metalness: 0.12,
  });
  const acBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.24,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  });
  const fanBladeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.26,
    metalness: 0.55,
  });
  const roofSlabMat = new THREE.MeshStandardMaterial({
    color: 0x8a919b,
    roughness: 0.9,
    metalness: 0.04,
  });

  // Helper to add a solid wall box mesh + collider
  const addWall = (
    parent: THREE.Group,
    cx: number,
    cz: number,
    lx: number,
    lz: number,
    w: number,
    d: number,
    y0: number,
    h: number,
    mat: THREE.Material
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx + lx, y0 + h * 0.5, cz + lz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    wallColliders.push({
      minX: cx + lx - w * 0.5,
      maxX: cx + lx + w * 0.5,
      minZ: cz + lz - d * 0.5,
      maxZ: cz + lz + d * 0.5,
      minY: y0,
      maxY: y0 + h,
    });
  };

  for (const spec of ENTERABLE_BUILDINGS) {
    for (const osmId of spec.excludeOsmIds) {
      excludedOsmIds.add(osmId);
    }

    const bGroup = new THREE.Group();
    bGroup.name = spec.id;
    const { cx, cz, floors } = spec;

    buildingZones.push({
      name: spec.name,
      school: spec.shortTitle,
      minX: cx - HALF_W,
      maxX: cx + HALF_W,
      minZ: cz - HALF_D,
      maxZ: cz + HALF_D,
      roofY: BASE_Y + floors * FLOOR_H + 0.35,
    });

    const extMat = new THREE.MeshStandardMaterial({
      color: spec.brickHex,
      roughness: 0.78,
    });

    // Entrance approach apron ramp on South (+Z) from y=0 to y=BASE_Y
    const rampGeo = new THREE.BoxGeometry(7.2, BASE_Y, 2.2);
    const rampMesh = new THREE.Mesh(
      rampGeo,
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 })
    );
    rampMesh.position.set(cx, BASE_Y * 0.5, cz + HALF_D + 1.0);
    rampMesh.receiveShadow = true;
    bGroup.add(rampMesh);

    // Illuminated School Signboard above South entrance
    const bannerTex = createSignBannerTexture(
      spec.shortTitle,
      spec.subtitle,
      spec.accentHex
    );
    const bannerMesh = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 1.5, 0.25),
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        emissive: 0xffffff,
        emissiveMap: bannerTex,
        emissiveIntensity: 1.15,
      })
    );
    bannerMesh.position.set(cx, BASE_Y + 3.65, cz + HALF_D + 0.35);
    bGroup.add(bannerMesh);

    // Open double glass entrance doors swung outward
    for (const side of [-1, 1]) {
      const doorLeaf = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 3.0, 1.8),
        glassMat
      );
      doorLeaf.position.set(cx + side * 2.55, BASE_Y + 1.5, cz + HALF_D + 0.9);
      bGroup.add(doorLeaf);
    }

    // Build each floor
    for (let f = 0; f < floors; f++) {
      const floorY = BASE_Y + f * FLOOR_H;
      const isGround = f === 0;

      // Floor slab (cut out elevator shaft + stairwell on upper floors)
      const cutouts = isGround
        ? []
        : [
            // Elevator shaft cutout
            {
              minX: cx - 4.3,
              maxX: cx - 1.1,
              minZ: cz - 8.9,
              maxZ: cz - 5.7,
            },
            // Stairwell cutout
            {
              minX: cx - 0.3,
              maxX: cx + 4.3,
              minZ: cz - 9.0,
              maxZ: cz - 2.3,
            },
          ];

      floorSlabs.push({
        minX: cx - HALF_W,
        maxX: cx + HALF_W,
        minZ: cz - HALF_D,
        maxZ: cz + HALF_D,
        y: floorY,
        cutouts,
      });

      // Visual floor slab geometry using Shape with holes
      const slabShape = new THREE.Shape([
        new THREE.Vector2(-HALF_W, -HALF_D),
        new THREE.Vector2(HALF_W, -HALF_D),
        new THREE.Vector2(HALF_W, HALF_D),
        new THREE.Vector2(-HALF_W, HALF_D),
      ]);
      if (!isGround) {
        // Note Shape y = -localZ when rotated -PI/2 around X
        const addHole = (x0: number, x1: number, z0: number, z1: number) => {
          slabShape.holes.push(
            new THREE.Path([
              new THREE.Vector2(x0, -z0),
              new THREE.Vector2(x0, -z1),
              new THREE.Vector2(x1, -z1),
              new THREE.Vector2(x1, -z0),
            ])
          );
        };
        addHole(-4.3, -1.1, -8.9, -5.7);
        addHole(-0.3, 4.3, -9.0, -2.3);
      }
      const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
        depth: 0.22,
        bevelEnabled: false,
      });
      slabGeo.rotateX(-Math.PI / 2);
      const slabMesh = new THREE.Mesh(slabGeo, floorMat);
      slabMesh.position.set(cx, floorY - 0.22, cz);
      slabMesh.receiveShadow = true;
      bGroup.add(slabMesh);

      // Exterior Perimeter Walls with tall transparent windows
      const buildWindowedWallSegment = (
        lx: number,
        lz: number,
        w: number,
        d: number,
        alongX: boolean
      ) => {
        // Lower knee wall (1.0m) + Upper lintel (1.1m) + Glass pane in middle (2.1m)
        addWall(bGroup, cx, cz, lx, lz, w, d, floorY, 1.0, extMat);
        addWall(
          bGroup,
          cx,
          cz,
          lx,
          lz,
          w,
          d,
          floorY + 3.1,
          FLOOR_H - 3.1,
          extMat
        );
        const glassPane = new THREE.Mesh(
          new THREE.BoxGeometry(
            alongX ? w : 0.08,
            2.1,
            alongX ? 0.08 : d
          ),
          glassMat
        );
        glassPane.position.set(cx + lx, floorY + 2.05, cz + lz);
        bGroup.add(glassPane);
        // Window vertical pillars at ends
        for (const endSign of [-1, 1]) {
          const px = alongX ? lx + endSign * (w * 0.5 - 0.25) : lx;
          const pz = alongX ? lz : lz + endSign * (d * 0.5 - 0.25);
          addWall(
            bGroup,
            cx,
            cz,
            px,
            pz,
            0.5,
            0.5,
            floorY + 1.0,
            2.1,
            extMat
          );
        }
      };

      // North exterior wall (-Z)
      buildWindowedWallSegment(0, -HALF_D, HALF_W * 2, WALL_T, true);
      // West & East exterior walls
      buildWindowedWallSegment(-HALF_W, 0, WALL_T, HALF_D * 2, false);
      buildWindowedWallSegment(HALF_W, 0, WALL_T, HALF_D * 2, false);

      // South exterior wall (+Z): on Ground Floor leave wide open entrance [-2.6 .. +2.6]
      if (isGround) {
        buildWindowedWallSegment(-8.8, HALF_D, 12.4, WALL_T, true);
        buildWindowedWallSegment(8.8, HALF_D, 12.4, WALL_T, true);
        // Lintel above entrance doors
        addWall(
          bGroup,
          cx,
          cz,
          0,
          HALF_D,
          5.2,
          WALL_T,
          floorY + 3.15,
          FLOOR_H - 3.15,
          extMat
        );
      } else {
        buildWindowedWallSegment(0, HALF_D, HALF_W * 2, WALL_T, true);
      }

      // Interior Classroom Partition Walls (Left wing x=-4.6..-14.6, Right wing x=+4.6..+14.6)
      // North-Wing corridor walls (z = -2.2) with 2.4m doorways at [-9.2..-6.8] and [+6.8..+9.2]
      addWall(bGroup, cx, cz, -11.9, -2.2, 5.4, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, -5.7, -2.2, 2.2, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 11.9, -2.2, 5.4, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 5.7, -2.2, 2.2, WALL_T, floorY, FLOOR_H, innerWallMat);

      // South-Wing corridor walls (z = +2.2) with 2.4m doorways at [-9.2..-6.8] and [+6.8..+9.2]
      addWall(bGroup, cx, cz, -11.9, 2.2, 5.4, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, -5.7, 2.2, 2.2, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 11.9, 2.2, 5.4, WALL_T, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 5.7, 2.2, 2.2, WALL_T, floorY, FLOOR_H, innerWallMat);

      // Wing vertical walls separating Lobby/Core from Classrooms (x = -4.6 and x = +4.6)
      addWall(bGroup, cx, cz, -4.6, -6.5, WALL_T, 8.6, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 4.6, -6.5, WALL_T, 8.6, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, -4.6, 6.5, WALL_T, 8.6, floorY, FLOOR_H, innerWallMat);
      addWall(bGroup, cx, cz, 4.6, 6.5, WALL_T, 8.6, floorY, FLOOR_H, innerWallMat);

      // Elevator shaft enclosure walls (x in [-4.2..-1.2], z in [-8.8..-5.8], open South at z=-5.8)
      addWall(bGroup, cx, cz, -4.2, -7.3, 0.25, 3.0, floorY, FLOOR_H, metalFrameMat);
      addWall(bGroup, cx, cz, -1.2, -7.3, 0.25, 3.0, floorY, FLOOR_H, metalFrameMat);
      addWall(bGroup, cx, cz, -2.7, -8.8, 3.0, 0.25, floorY, FLOOR_H, metalFrameMat);

      // Safety glass railing on upper floors around stairwell opening
      if (!isGround) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(4.5, 1.05, 0.1),
          glassMat
        );
        rail.position.set(cx + 2.0, floorY + 0.55, cz - 8.95);
        bGroup.add(rail);
      }

      // Build Switchback U-Staircase connecting floor f -> floor f+1
      if (f < floors - 1) {
        buildSwitchbackStaircase(
          cx,
          cz,
          floorY,
          FLOOR_H,
          stairRamps,
          buckets
        );
      }

      // Populate 4 distinct themed classrooms per floor!
      const roomConfigs = [
        { lx: -9.6, lz: -6.4, facingZ: -1, switchX: -6.4, switchZ: -2.55 }, // NW
        { lx: -9.6, lz: 6.4, facingZ: 1, switchX: -6.4, switchZ: 2.55 }, // SW
        { lx: 9.6, lz: -6.4, facingZ: -1, switchX: 6.4, switchZ: -2.55 }, // NE
        { lx: 9.6, lz: 6.4, facingZ: 1, switchX: 6.4, switchZ: 2.55 }, // SE
      ];

      roomConfigs.forEach((rc, rIdx) => {
        const roomNumber = f * 4 + rIdx;
        const roomTitle =
          spec.roomTitles[roomNumber % spec.roomTitles.length];
        buildClassroomInterior({
          parent: bGroup,
          theme: spec.theme,
          roomId: `${spec.id}_f${f}_r${rIdx}`,
          roomName: `${spec.name} — ${roomTitle} (${f === 0 ? 'G' : `${f}F`})`,
          cx: cx + rc.lx,
          cz: cz + rc.lz,
          floorY,
          facingZ: rc.facingZ,
          switchWorldX: cx + rc.switchX,
          switchWorldZ: cz + rc.switchZ,
          isLab: rIdx % 2 === 0,
          schoolTex,
          lightSwitches,
          npcs,
          buckets,
        });
      });

      // Corridor wandering/standing student NPC
      if (f === 0) {
        const lobbyStudent = createNpcAvatar(
          'student',
          spec.theme,
          false,
          cx + 1.4,
          floorY,
          cz + 4.8,
          Math.PI
        );
        bGroup.add(lobbyStudent.group);
        npcs.push(lobbyStudent);
      }
    }

    // Working Elevator Unit for this building
    const floorHeights = Array.from(
      { length: floors },
      (_, idx) => BASE_Y + idx * FLOOR_H
    );
    const floorLabels = floorHeights.map((_, idx) =>
      idx === 0 ? 'G' : `${idx}`
    );
    const elevator = createElevatorUnit(
      bGroup,
      `${spec.id}-lift`,
      spec.name,
      cx - 2.7,
      cz - 7.3,
      floorHeights,
      floorLabels,
      metalFrameMat,
      glassMat
    );
    elevators.push(elevator);

    // Building Roof Slab + Parapet
    const roofY = BASE_Y + floors * FLOOR_H;
    const roofMesh = new THREE.Mesh(
      new THREE.BoxGeometry(HALF_W * 2 + 0.6, 0.35, HALF_D * 2 + 0.6),
      roofSlabMat
    );
    roofMesh.position.set(cx, roofY + 0.17, cz);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    bGroup.add(roofMesh);

    root.add(bGroup);
  }

  // Emit GPU-Instanced batches for all repeated classroom furniture, stairs, ACs, monitors, fans & LEDs
  const instancedRoot = new THREE.Group();
  instancedRoot.name = 'InstancedClassroomAssets';

  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(1.85, 0.08, 0.82),
    deskMat,
    buckets.deskTops,
    true,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.06, 0.74, 0.7),
    metalFrameMat,
    buckets.deskLegs,
    false,
    true
  );

  // Merged chair seat + backrest shell
  const cSeat = new THREE.BoxGeometry(0.46, 0.06, 0.44);
  cSeat.translate(0, 0.45, 0);
  const cBack = new THREE.BoxGeometry(0.46, 0.48, 0.06);
  cBack.translate(0, 0.7, 0.2);
  const chairShellGeo = mergeGeometries([cSeat, cBack], false) ?? cSeat;
  buildInstancedBatch(
    instancedRoot,
    chairShellGeo,
    chairMat,
    buckets.chairShells,
    false,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.CylinderGeometry(0.03, 0.03, 0.44, 6),
    metalFrameMat,
    buckets.chairPoles,
    false,
    true
  );

  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.08, 0.16, 0.08),
    metalFrameMat,
    buckets.monitorStands,
    false,
    false
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.76, 0.46, 0.04),
    chairMat,
    buckets.monitorBezels,
    false,
    false
  );

  (['cse', 'management', 'pharmacy', 'engineering'] as SchoolTheme[]).forEach(
    (theme) => {
      const mScreenMat = new THREE.MeshStandardMaterial({
        map: schoolTex.monitors[theme],
        emissive: 0xffffff,
        emissiveMap: schoolTex.monitors[theme],
        emissiveIntensity: 1.25,
        roughness: 0.25,
      });
      buildInstancedBatch(
        instancedRoot,
        new THREE.PlaneGeometry(0.7, 0.4),
        mScreenMat,
        buckets.monitorScreensByTheme[theme],
        false,
        false
      );
    }
  );

  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.45, 0.22, 0.55),
    metalFrameMat,
    buckets.projectorBodies,
    false,
    false
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8),
    metalFrameMat,
    buckets.projectorPoles,
    false,
    false
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(1.1, 1.05, 0.7),
    deskMat,
    buckets.podiums,
    true,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.28, 0.34, 1.35),
    acBodyMat,
    buckets.acBodies,
    false,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.04, 0.04, 0.12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.2, 2.0, 0.7),
      toneMapped: false,
    }),
    buckets.acLeds,
    false,
    false
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.18, 0.28, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 }),
    buckets.switchPlates,
    false,
    false
  );

  // Staircases (instanced steps, landings & dividers)
  const stepMat = new THREE.MeshStandardMaterial({
    color: 0xb8b2a6,
    roughness: 0.75,
  });
  const halfH = FLOOR_H * 0.5;
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(2.0, halfH / 9 + 0.1, 4.0 / 9 + 0.06),
    stepMat,
    buckets.stairSteps,
    false,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(4.4, 0.25, 2.1),
    stepMat,
    buckets.stairLandings,
    false,
    true
  );
  buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(0.1, 0.9, 4.2),
    metalFrameMat,
    buckets.stairDividers,
    false,
    true
  );

  // Ceiling fan static mounts (rod + hub merged)
  const fRod = new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8);
  fRod.translate(0, 0.15, 0);
  const fHub = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
  const fanMountGeo = mergeGeometries([fRod, fHub], false) ?? fHub;
  buildInstancedBatch(
    instancedRoot,
    fanMountGeo,
    fanBladeMat,
    buckets.fanMounts,
    false,
    false
  );

  // GPU-instanced spinning ceiling fan rotors (all 80 fans in 1 draw call!)
  let instancedFans: InstancedFanData | undefined;
  if (buckets.fanRotors.length > 0) {
    const bladeGeos: THREE.BufferGeometry[] = [];
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.BoxGeometry(0.95, 0.025, 0.16);
      const ang = (b / 3) * Math.PI * 2;
      blade.rotateX(0.15);
      blade.rotateY(-ang);
      blade.translate(Math.cos(ang) * 0.52, 0, Math.sin(ang) * 0.52);
      bladeGeos.push(blade);
    }
    const rotorGeo = mergeGeometries(bladeGeos, false) ?? bladeGeos[0];
    const rotorMesh = new THREE.InstancedMesh(
      rotorGeo,
      fanBladeMat,
      buckets.fanRotors.length
    );
    instancedRoot.add(rotorMesh);
    instancedFans = {
      mesh: rotorMesh,
      positions: buckets.fanRotors,
    };
  }

  // GPU-instanced ceiling LED panels (all 160 panels in 1 draw call, HDR emissive toggle via instanceColor!)
  const ledMesh = buildInstancedBatch(
    instancedRoot,
    new THREE.BoxGeometry(1.4, 0.06, 0.4),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    buckets.ledPanels,
    false,
    false
  );
  if (ledMesh) {
    const onCol = new THREE.Color().setRGB(1.85, 1.75, 1.45);
    for (let i = 0; i < buckets.ledPanels.length; i++) {
      ledMesh.setColorAt(i, onCol);
    }
    if (ledMesh.instanceColor) ledMesh.instanceColor.needsUpdate = true;
    for (const sw of lightSwitches) {
      sw.ledInstancedMesh = ledMesh;
    }
  }

  root.add(instancedRoot);

  return {
    group: root,
    system: {
      excludedOsmIds,
      wallColliders,
      floorSlabs,
      stairRamps,
      elevators,
      lightSwitches,
      fans,
      instancedFans,
      npcs,
      buildingZones,
    },
  };
}

function buildSwitchbackStaircase(
  cx: number,
  cz: number,
  floorY: number,
  floorH: number,
  stairRamps: StairRamp[],
  buckets: InteriorInstanceBuckets
): void {
  const halfH = floorH * 0.5;
  const stepsPerFlight = 9;

  for (let i = 0; i < stepsPerFlight; i++) {
    const t = (i + 0.5) / stepsPerFlight;
    const sy = floorY + t * halfH;
    const sz = cz - 2.5 - t * 4.0;
    buckets.stairSteps.push({ x: cx + 0.85, y: sy - 0.1, z: sz });
  }
  stairRamps.push({
    minX: cx - 0.2,
    maxX: cx + 1.9,
    minZ: cz - 6.5,
    maxZ: cz - 2.4,
    axis: 'z',
    startCoord: cz - 2.4,
    endCoord: cz - 6.5,
    startY: floorY,
    endY: floorY + halfH,
  });

  buckets.stairLandings.push({
    x: cx + 2.0,
    y: floorY + halfH - 0.125,
    z: cz - 7.55,
  });
  stairRamps.push({
    minX: cx - 0.2,
    maxX: cx + 4.2,
    minZ: cz - 8.6,
    maxZ: cz - 6.5,
    axis: 'z',
    startCoord: cz - 6.5,
    endCoord: cz - 8.6,
    startY: floorY + halfH,
    endY: floorY + halfH,
  });

  for (let i = 0; i < stepsPerFlight; i++) {
    const t = (i + 0.5) / stepsPerFlight;
    const sy = floorY + halfH + t * halfH;
    const sz = cz - 6.5 + t * 4.0;
    buckets.stairSteps.push({ x: cx + 3.15, y: sy - 0.1, z: sz });
  }
  stairRamps.push({
    minX: cx + 2.1,
    maxX: cx + 4.2,
    minZ: cz - 6.5,
    maxZ: cz - 2.3,
    axis: 'z',
    startCoord: cz - 6.5,
    endCoord: cz - 2.3,
    startY: floorY + halfH,
    endY: floorY + floorH,
  });

  buckets.stairDividers.push({
    x: cx + 2.0,
    y: floorY + halfH * 0.65,
    z: cz - 4.5,
  });
}

function createElevatorUnit(
  parent: THREE.Group,
  id: string,
  buildingName: string,
  centerX: number,
  centerZ: number,
  floorHeights: number[],
  floorLabels: string[],
  frameMat: THREE.Material,
  glassMat: THREE.Material
): ElevatorUnit {
  const cabinGroup = new THREE.Group();
  cabinGroup.position.set(centerX, floorHeights[0], centerZ);

  const cabinFloor = new THREE.Mesh(
    new THREE.BoxGeometry(2.7, 0.18, 2.7),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 })
  );
  cabinFloor.position.y = -0.09;
  cabinGroup.add(cabinFloor);

  const cabinRoof = new THREE.Mesh(
    new THREE.BoxGeometry(2.7, 0.12, 2.7),
    frameMat
  );
  cabinRoof.position.y = 2.85;
  cabinGroup.add(cabinRoof);

  // Glowing cabin ceiling light
  const cabinLight = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.06, 1.4),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.4,
    })
  );
  cabinLight.position.y = 2.76;
  cabinGroup.add(cabinLight);

  // Cabin side glass panels
  for (const sx of [-1.3, 1.3]) {
    const sideGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 2.7, 2.6),
      glassMat
    );
    sideGlass.position.set(sx, 1.4, 0);
    cabinGroup.add(sideGlass);
  }
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.7, 0.1),
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.5,
      roughness: 0.35,
    })
  );
  backWall.position.set(0, 1.4, -1.3);
  cabinGroup.add(backWall);

  // Sliding front doors (South face z = +1.3)
  const doorMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.65, 0.08),
      glassMat
    );
    // Default open when idle at a floor
    door.position.set(side * 1.12, 1.35, 1.32);
    cabinGroup.add(door);
    doorMeshes.push(door);
  }

  parent.add(cabinGroup);

  return {
    id,
    buildingName,
    minX: centerX - 1.35,
    maxX: centerX + 1.35,
    minZ: centerZ - 1.35,
    maxZ: centerZ + 1.35,
    floorHeights,
    floorLabels,
    currentFloorIdx: 0,
    targetFloorIdx: 0,
    currentY: floorHeights[0],
    cabinGroup,
    doorMeshes,
    isMoving: false,
  };
}

interface ClassroomArgs {
  parent: THREE.Group;
  theme: SchoolTheme;
  roomId: string;
  roomName: string;
  cx: number;
  cz: number;
  floorY: number;
  facingZ: number; // -1 for North room (front wall at z - 3.9), +1 for South room (front wall at z + 3.9)
  switchWorldX: number;
  switchWorldZ: number;
  isLab: boolean;
  schoolTex: SchoolTextureSet;
  lightSwitches: LightSwitchUnit[];
  npcs: AnimatedNpc[];
  buckets: InteriorInstanceBuckets;
}

function buildClassroomInterior(args: ClassroomArgs): void {
  const {
    parent,
    theme,
    roomId,
    roomName,
    cx,
    cz,
    floorY,
    facingZ,
    switchWorldX,
    switchWorldZ,
    isLab,
    schoolTex,
    lightSwitches,
    npcs,
    buckets,
  } = args;

  const frontZ = cz + facingZ * 3.85;
  const lookYaw = facingZ < 0 ? 0 : Math.PI;

  // 1. Front Whiteboard / Working Projector Screen
  const screenMat = new THREE.MeshStandardMaterial({
    map: schoolTex.projectors[theme],
    emissive: 0xffffff,
    emissiveMap: schoolTex.projectors[theme],
    emissiveIntensity: 0.72,
    roughness: 0.35,
  });
  const screen = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 2.0, 0.08),
    screenMat
  );
  screen.position.set(cx, floorY + 2.15, frontZ);
  parent.add(screen);

  // 2. Ceiling-Mounted Working Projector (instanced) + Light Cone Beam
  const projZ = cz + facingZ * 0.4;
  buckets.projectorBodies.push({ x: cx, y: floorY + 3.55, z: projZ });
  buckets.projectorPoles.push({ x: cx, y: floorY + 3.85, z: projZ });

  // Smooth Fresnel volumetric projector light cone
  const beamLen = 3.2;
  const beamGeo = new THREE.ConeGeometry(1.1, beamLen, 16, 1, true);
  beamGeo.translate(0, -beamLen * 0.5, 0);
  const beamMat = createVolumetricBeamMaterial({
    color: 0xe0f2fe,
    coneHeight: beamLen,
    opacity: 0.2,
    fresnelPower: 1.9,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.rotation.x = facingZ < 0 ? Math.PI * 0.4 : -Math.PI * 0.4;
  beamMesh.position.set(cx, floorY + 3.5, projZ + facingZ * 0.3);
  parent.add(beamMesh);

  // 3. Teacher Podium (instanced) & Teacher NPC
  buckets.podiums.push({
    x: cx - 1.9,
    y: floorY + 0.52,
    z: frontZ - facingZ * 1.1,
  });

  const teacher = createNpcAvatar(
    'teacher',
    theme,
    false,
    cx - 1.0,
    floorY,
    frontZ - facingZ * 1.1,
    lookYaw + Math.PI
  );
  parent.add(teacher.group);
  npcs.push(teacher);

  // 4. Instanced Desks, Chairs, Working Monitors & Seated Student NPCs
  const rowOffsetsZ = isLab ? [-1.1, 1.2] : [-0.8, 1.4];
  const colOffsetsX =
    theme === 'management' && !isLab ? [-2.7, 2.7] : [-2.6, 0, 2.6];

  rowOffsetsZ.forEach((rz, rIdx) => {
    const deskZ = cz - facingZ * rz;
    colOffsetsX.forEach((dx, cIdx) => {
      const deskX = cx + dx;

      buckets.deskTops.push({ x: deskX, y: floorY + 0.76, z: deskZ });
      buckets.deskLegs.push({ x: deskX - 0.82, y: floorY + 0.37, z: deskZ });
      buckets.deskLegs.push({ x: deskX + 0.82, y: floorY + 0.37, z: deskZ });

      const chairZ = deskZ - facingZ * 0.62;
      buckets.chairShells.push({
        x: deskX,
        y: floorY,
        z: chairZ,
        yaw: facingZ > 0 ? Math.PI : 0,
      });
      buckets.chairPoles.push({ x: deskX, y: floorY + 0.22, z: chairZ });

      if (isLab || rIdx === 0) {
        buckets.monitorStands.push({
          x: deskX,
          y: floorY + 0.88,
          z: deskZ + facingZ * 0.18,
        });
        buckets.monitorBezels.push({
          x: deskX,
          y: floorY + 1.12,
          z: deskZ + facingZ * 0.18,
        });
        buckets.monitorScreensByTheme[theme].push({
          x: deskX,
          y: floorY + 1.12,
          z: deskZ + facingZ * 0.155,
          yaw: facingZ > 0 ? Math.PI : 0,
        });
      }

      if ((rIdx + cIdx) % 2 === 0) {
        const stu = createNpcAvatar(
          'student',
          theme,
          true,
          deskX,
          floorY,
          chairZ,
          lookYaw
        );
        parent.add(stu.group);
        npcs.push(stu);
      }
    });
  });

  // 5. GPU-Instanced Spinning Ceiling Fans (2 per classroom)
  for (const fx of [-2.4, 2.4]) {
    buckets.fanMounts.push({ x: cx + fx, y: floorY + 3.85, z: cz });
    buckets.fanRotors.push({
      x: cx + fx,
      y: floorY + 3.85,
      z: cz,
      phase: (cx + fx) * 0.3 + cz * 0.2,
    });
  }

  // 6. GPU-Instanced Split AC Units (2 per classroom on side walls)
  for (const side of [-1, 1]) {
    buckets.acBodies.push({ x: cx + side * 4.65, y: floorY + 3.35, z: cz });
    buckets.acLeds.push({
      x: cx + side * 4.5,
      y: floorY + 3.26,
      z: cz + 0.45,
    });
  }

  // 7. GPU-Instanced Ceiling LED Panels (4 per room, toggled via instanceColor)
  const ledIndices: number[] = [];
  for (const lx of [-2.4, 2.4]) {
    for (const lz of [-1.8, 1.8]) {
      ledIndices.push(buckets.ledPanels.length);
      buckets.ledPanels.push({
        x: cx + lx,
        y: floorY + 4.05,
        z: cz + lz,
      });
    }
  }

  // 8. Interactive Light Switch Plate (instanced) + glowing toggle rocker
  buckets.switchPlates.push({
    x: switchWorldX,
    y: floorY + 1.3,
    z: switchWorldZ,
  });

  const toggleRocker = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.12, 0.08),
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.6,
    })
  );
  toggleRocker.position.set(switchWorldX, floorY + 1.3, switchWorldZ);
  parent.add(toggleRocker);

  lightSwitches.push({
    id: roomId,
    roomName,
    x: switchWorldX,
    y: floorY + 1.3,
    z: switchWorldZ,
    isOn: true,
    ledIndices,
    projectorBeam: beamMesh,
    toggleRocker,
    lightCenter: { x: cx, y: floorY + 3.4, z: cz },
  });
}

function createNpcAvatar(
  role: 'teacher' | 'student',
  theme: SchoolTheme,
  isSeated: boolean,
  x: number,
  floorY: number,
  z: number,
  yaw: number
): AnimatedNpc {
  const g = new THREE.Group();
  g.position.set(x, floorY, z);
  g.rotation.y = yaw;

  const shirtColors: Record<SchoolTheme, number> = {
    cse: 0x2563eb,
    management: 0x0f172a,
    pharmacy: 0xf8fafc, // Lab coat
    engineering: 0x0284c7,
  };

  const shirtColor =
    role === 'teacher'
      ? theme === 'pharmacy'
        ? 0xf8fafc
        : 0x1e293b
      : shirtColors[theme];

  const shirtMat = new THREE.MeshStandardMaterial({
    color: shirtColor,
    roughness: 0.65,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd9a786,
    roughness: 0.65,
  });

  const seatOffset = isSeated ? -0.35 : 0;

  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 0.42, 4, 8),
    shirtMat
  );
  torso.position.y = 0.96 + seatOffset;
  torso.castShadow = true;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skinMat);
  head.position.y = 1.44 + seatOffset;
  head.castShadow = true;

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 })
  );
  hair.position.y = 1.46 + seatOffset;

  const rightArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.06, 0.34, 4, 6),
    shirtMat
  );
  rightArm.position.set(0.24, 0.96 + seatOffset, 0);

  const leftArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.06, 0.34, 4, 6),
    shirtMat
  );
  leftArm.position.set(-0.24, 0.96 + seatOffset, 0);

  if (!isSeated) {
    const legL = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.08, 0.42, 4, 6),
      pantsMat
    );
    legL.position.set(-0.1, 0.34, 0);
    const legR = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.08, 0.42, 4, 6),
      pantsMat
    );
    legR.position.set(0.1, 0.34, 0);
    g.add(legL, legR);
  }

  g.add(torso, head, hair, rightArm, leftArm);

  return {
    group: g,
    role,
    baseY: floorY,
    phase: Math.abs(x * 0.37 + z * 0.21),
    isSeated,
    rightArm,
  };
}
