import type * as THREE from 'three';

export type SchoolTheme = 'engineering' | 'cse' | 'management' | 'pharmacy';

export interface WallBoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Inclusive vertical span of this wall in meters */
  minY: number;
  maxY: number;
}

export interface FloorSlab {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  /** Cutout holes for staircases and elevator shafts */
  cutouts: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
}

export interface StairRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  startCoord: number;
  endCoord: number;
  startY: number;
  endY: number;
}

export interface ElevatorUnit {
  id: string;
  buildingName: string;
  /** Cabin bounds in world XZ */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorHeights: number[];
  floorLabels: string[];
  currentFloorIdx: number;
  targetFloorIdx: number;
  currentY: number;
  cabinGroup: THREE.Group;
  doorMeshes: THREE.Mesh[];
  isMoving: boolean;
}

export interface LightSwitchUnit {
  id: string;
  roomName: string;
  x: number;
  y: number;
  z: number;
  isOn: boolean;
  ledInstancedMesh?: THREE.InstancedMesh;
  ledIndices: number[];
  projectorBeam?: THREE.Mesh;
  toggleRocker: THREE.Mesh;
  lightCenter: { x: number; y: number; z: number };
}

export interface InstancedFanData {
  mesh: THREE.InstancedMesh;
  positions: Array<{ x: number; y: number; z: number; phase: number }>;
}

export interface AnimatedNpc {
  group: THREE.Group;
  role: 'teacher' | 'student';
  baseY: number;
  phase: number;
  isSeated: boolean;
  rightArm?: THREE.Mesh;
}

export interface InteriorWorldSystem {
  excludedOsmIds: Set<string>;
  wallColliders: WallBoxCollider[];
  floorSlabs: FloorSlab[];
  stairRamps: StairRamp[];
  elevators: ElevatorUnit[];
  lightSwitches: LightSwitchUnit[];
  fans: THREE.Object3D[];
  instancedFans?: InstancedFanData;
  npcs: AnimatedNpc[];
  buildingZones: Array<{
    name: string;
    school: string;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    roofY: number;
  }>;
}
