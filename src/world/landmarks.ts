import type { BuildingCollider, CameraMode, Vec2 } from '../types/campus';
import { resolvePlayerCollisions } from './collision';

export interface CampusLandmark {
  id: string;
  name: string;
  zone: string;
  /** World XZ position of the floating hotspot marker */
  pinPos: Vec2;
  pinHeight: number;
  /** Target camera mode when jumping to this scene */
  preferredMode: CameraMode;
  /** Orbit camera offset relative to pinPos (used in orbit mode) */
  orbitOffset: { x: number; y: number; z: number };
  /** Walk spawn offset relative to pinPos (used in 3rd/1st person) */
  walkPos: Vec2;
  /** Initial yaw facing the landmark */
  yaw: number;
}

const RAW_LANDMARKS: CampusLandmark[] = [
  {
    id: 'eng-design-enterable',
    name: 'School of Engineering & Design (Enterable)',
    zone: 'Enterable 3F',
    pinPos: { x: 62, z: -61 },
    pinHeight: 16,
    preferredMode: 'third-person',
    orbitOffset: { x: 55, y: 50, z: 65 },
    walkPos: { x: 62, z: -44 },
    yaw: 0,
  },
  {
    id: 'unipolis',
    name: 'Unipolis & Central Plaza',
    zone: 'Core Plaza',
    pinPos: { x: 0, z: -20 },
    pinHeight: 28,
    preferredMode: 'third-person',
    orbitOffset: { x: 110, y: 120, z: 130 },
    walkPos: { x: 6, z: 8 },
    yaw: 0.15,
  },
  {
    id: 'aerial-full',
    name: 'Aerial View — Full Campus',
    zone: 'Aerial Overview',
    pinPos: { x: 20, z: -90 },
    pinHeight: 55,
    preferredMode: 'orbit',
    orbitOffset: { x: 320, y: 360, z: 420 },
    walkPos: { x: 6, z: 8 },
    yaw: 0,
  },
  {
    id: 'main-entrance',
    name: 'Main Entrance & Indian Flagpole',
    zone: 'Entrance',
    pinPos: { x: 265, z: -455 },
    pinHeight: 24,
    preferredMode: 'third-person',
    orbitOffset: { x: 120, y: 110, z: 130 },
    walkPos: { x: 252, z: -435 },
    yaw: -0.55,
  },
  {
    id: 'admission-block',
    name: 'Admission Block & Front Lawns',
    zone: 'Administration',
    pinPos: { x: 295, z: -496 },
    pinHeight: 26,
    preferredMode: 'third-person',
    orbitOffset: { x: 110, y: 100, z: 120 },
    walkPos: { x: 278, z: -474 },
    yaw: -0.6,
  },
  {
    id: 'lit',
    name: 'Lovely Institute of Technology (Enterable)',
    zone: 'CSE 3F',
    pinPos: { x: 185, z: -434 },
    pinHeight: 17,
    preferredMode: 'third-person',
    orbitOffset: { x: 55, y: 50, z: 65 },
    walkPos: { x: 185, z: -417 },
    yaw: 0,
  },
  {
    id: 'management',
    name: 'Lovely Institute of Management (Enterable)',
    zone: 'Business 2F',
    pinPos: { x: 365, z: -514 },
    pinHeight: 13,
    preferredMode: 'third-person',
    orbitOffset: { x: 55, y: 50, z: 65 },
    walkPos: { x: 365, z: -497 },
    yaw: 0,
  },
  {
    id: 'pharmacy',
    name: 'Lovely Institute of Pharmacy (Enterable)',
    zone: 'Pharmacy 2F',
    pinPos: { x: 217, z: -397 },
    pinHeight: 13,
    preferredMode: 'third-person',
    orbitOffset: { x: 55, y: 50, z: 65 },
    walkPos: { x: 217, z: -380 },
    yaw: 0,
  },
  {
    id: 'engineering',
    name: 'Engineering Schools & Research',
    zone: 'Academics',
    pinPos: { x: -161, z: -141 },
    pinHeight: 30,
    preferredMode: 'orbit',
    orbitOffset: { x: 130, y: 115, z: 140 },
    walkPos: { x: -118, z: -118 },
    yaw: 1.0,
  },
  {
    id: 'library-unicentre',
    name: 'Central Library & Unicentre',
    zone: 'Student Hub',
    pinPos: { x: -32, z: -254 },
    pinHeight: 40,
    preferredMode: 'orbit',
    orbitOffset: { x: 125, y: 120, z: 135 },
    walkPos: { x: -10, z: -215 },
    yaw: 0.45,
  },
  {
    id: 'hostels',
    name: 'Residential Hostels & Apartments',
    zone: 'Residential',
    pinPos: { x: -145, z: 185 },
    pinHeight: 38,
    preferredMode: 'orbit',
    orbitOffset: { x: 150, y: 140, z: 165 },
    walkPos: { x: -95, z: 155 },
    yaw: 0.8,
  },
  {
    id: 'sports',
    name: 'Shanti Devi Mittal Sports Complex',
    zone: 'Sports & Fitness',
    pinPos: { x: -298, z: 625 },
    pinHeight: 22,
    preferredMode: 'orbit',
    orbitOffset: { x: 120, y: 110, z: 135 },
    walkPos: { x: -260, z: 590 },
    yaw: 0.7,
  },
  {
    id: 'law-gate',
    name: 'Law Gate & Food Street',
    zone: 'Campus Gate',
    pinPos: { x: -512, z: -15 },
    pinHeight: 20,
    preferredMode: 'third-person',
    orbitOffset: { x: 110, y: 95, z: 120 },
    walkPos: { x: -492, z: -12 },
    yaw: 1.5,
  },
];

export function buildCampusLandmarks(
  colliders: BuildingCollider[]
): CampusLandmark[] {
  return RAW_LANDMARKS.map((lm) => ({
    ...lm,
    walkPos: resolvePlayerCollisions(lm.walkPos, 1.0, colliders),
  }));
}
