import * as THREE from 'three';

export type SuperPowerKind =
  | 'web-swing'
  | 'fly'
  | 'speed'
  | 'super-jump'
  | 'levitate';

export interface SuperNpcInfo {
  id: string;
  name: string;
  powerLabel: string;
  kind: SuperPowerKind;
  x: number;
  y: number;
  z: number;
}

interface SuperNpcActor {
  id: string;
  name: string;
  powerLabel: string;
  kind: SuperPowerKind;
  group: THREE.Group;
  bodyTilt: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  cape?: THREE.Mesh;
  auraRings: THREE.Mesh[];
  webLine?: THREE.Line;
  shockwave?: THREE.Mesh;
  trailDots: THREE.Mesh[];
  trailHistory: THREE.Vector3[];
  anchors?: THREE.Vector3[];
  waypoints?: THREE.Vector3[];
  center?: THREE.Vector3;
  phase: number;
  prevJumpPhase: number;
  shockTimer: number;
}

export interface SuperNpcSystem {
  group: THREE.Group;
  update(dt: number, elapsedSec: number): void;
  findNearest(
    px: number,
    py: number,
    pz: number,
    maxDist?: number
  ): SuperNpcInfo | null;
  getCount(): number;
}

function createHeroMesh(opts: {
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  eyeColor: number;
  hasCape?: boolean;
  isSpider?: boolean;
}): {
  group: THREE.Group;
  bodyTilt: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  cape?: THREE.Mesh;
} {
  const group = new THREE.Group();
  const bodyTilt = new THREE.Group();
  group.add(bodyTilt);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: opts.primaryColor,
    roughness: 0.42,
    metalness: 0.15,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: opts.secondaryColor,
    roughness: 0.48,
    metalness: 0.2,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: opts.accentColor,
    emissive: opts.accentColor,
    emissiveIntensity: 1.45,
    roughness: 0.3,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: opts.eyeColor,
    emissive: opts.eyeColor,
    emissiveIntensity: 1.85,
  });

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.12, 0.48, 4, 8);
  const leftLeg = new THREE.Mesh(legGeo, secondaryMat);
  leftLeg.position.set(-0.15, 0.38, 0);
  leftLeg.castShadow = true;

  const rightLeg = new THREE.Mesh(legGeo, secondaryMat);
  rightLeg.position.set(0.15, 0.38, 0);
  rightLeg.castShadow = true;

  // Boots
  const bootGeo = new THREE.BoxGeometry(0.22, 0.22, 0.28);
  const bootL = new THREE.Mesh(bootGeo, primaryMat);
  bootL.position.set(0, -0.22, -0.04);
  leftLeg.add(bootL);
  const bootR = new THREE.Mesh(bootGeo, primaryMat);
  bootR.position.set(0, -0.22, -0.04);
  rightLeg.add(bootR);

  // Torso
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.26, 0.52, 6, 12),
    primaryMat
  );
  torso.position.set(0, 1.06, 0);
  torso.castShadow = true;

  // Chest emblem / core
  const emblem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.12, 0),
    opts.isSpider ? secondaryMat : accentMat
  );
  emblem.scale.set(1, 1.3, 0.45);
  emblem.position.set(0, 1.12, -0.23);

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.085, 0.44, 4, 8);
  const leftArm = new THREE.Mesh(armGeo, secondaryMat);
  leftArm.position.set(-0.34, 1.08, 0);
  leftArm.castShadow = true;

  const rightArm = new THREE.Mesh(armGeo, secondaryMat);
  rightArm.position.set(0.34, 1.08, 0);
  rightArm.castShadow = true;

  // Head & Mask
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 16, 12),
    primaryMat
  );
  head.position.set(0, 1.64, 0);
  head.castShadow = true;

  // Hero Eyes
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.04), eyeMat);
    eye.position.set(sx * 0.08, 1.66, -0.2);
    eye.rotation.z = sx * (opts.isSpider ? 0.32 : 0.15);
    bodyTilt.add(eye);
  }

  let cape: THREE.Mesh | undefined;
  if (opts.hasCape) {
    cape = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.96, 0.04),
      new THREE.MeshStandardMaterial({
        color: opts.accentColor,
        roughness: 0.6,
        side: THREE.DoubleSide,
      })
    );
    cape.position.set(0, 0.95, 0.28);
    cape.rotation.x = 0.24;
    cape.castShadow = true;
    bodyTilt.add(cape);
  }

  bodyTilt.add(leftLeg, rightLeg, torso, emblem, leftArm, rightArm, head);

  return { group, bodyTilt, leftArm, rightArm, leftLeg, rightLeg, cape };
}

export function buildSuperNpcSystem(): SuperNpcSystem {
  const root = new THREE.Group();
  root.name = 'CampusSuperNPCs';
  const actors: SuperNpcActor[] = [];

  // 1. Spidey-LPU: Web-Swinging Hero around Central Plaza & Engineering School
  {
    const mesh = createHeroMesh({
      primaryColor: 0xdc2626, // Spider red
      secondaryColor: 0x1d4ed8, // Spider blue
      accentColor: 0xffffff,
      eyeColor: 0xffffff,
      isSpider: true,
    });
    const webGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 20, 0),
    ]);
    const webLine = new THREE.Line(
      webGeo,
      new THREE.LineBasicMaterial({ color: 0xf8fafc, linewidth: 2 })
    );
    root.add(mesh.group, webLine);

    actors.push({
      id: 'npc-spidey',
      name: 'Spidey-LPU',
      powerLabel: 'Web-Swinging & Wall-Climbing',
      kind: 'web-swing',
      ...mesh,
      auraRings: [],
      webLine,
      trailDots: [],
      trailHistory: [],
      anchors: [
        new THREE.Vector3(58, 19, -56), // Engineering & Design roof
        new THREE.Vector3(10, 24, -40), // Central Plaza edge
        new THREE.Vector3(-18, 28, -95), // Unipolis roof
        new THREE.Vector3(64, 20, -24), // South wing
        new THREE.Vector3(88, 26, -108), // Hostel/academic tower
      ],
      phase: 0,
      prevJumpPhase: 0,
      shockTimer: 0,
    });
  }

  // 2. Sky Blazer: High-speed Aerial Flyer over Campus
  {
    const mesh = createHeroMesh({
      primaryColor: 0xb91c1c,
      secondaryColor: 0xf59e0b,
      accentColor: 0xfbbf24,
      eyeColor: 0x38bdf8,
      hasCape: true,
    });
    const trailDots: THREE.Mesh[] = [];
    const trailHistory: THREE.Vector3[] = [];
    for (let i = 0; i < 10; i++) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.18 * (1 - i * 0.08), 8, 6),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.7 - i * 0.06,
        })
      );
      root.add(dot);
      trailDots.push(dot);
      trailHistory.push(new THREE.Vector3(20, 28, -45));
    }
    root.add(mesh.group);

    actors.push({
      id: 'npc-flyer',
      name: 'Sky Blazer',
      powerLabel: 'Supersonic Flight',
      kind: 'fly',
      ...mesh,
      auraRings: [],
      trailDots,
      trailHistory,
      center: new THREE.Vector3(25, 28, -55),
      phase: 1.2,
      prevJumpPhase: 0,
      shockTimer: 0,
    });
  }

  // 3. Volt Speedster: Electric Road Sprinter
  {
    const mesh = createHeroMesh({
      primaryColor: 0x0284c7,
      secondaryColor: 0x0f172a,
      accentColor: 0x22d3ee,
      eyeColor: 0x67e8f9,
    });
    const auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.045, 8, 24),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(0.25, 1.8, 2.2),
        toneMapped: false,
      })
    );
    auraRing.rotation.x = Math.PI / 2;
    auraRing.position.y = 0.25;
    mesh.group.add(auraRing);

    const trailDots: THREE.Mesh[] = [];
    const trailHistory: THREE.Vector3[] = [];
    for (let i = 0; i < 12; i++) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.16 * (1 - i * 0.06), 8, 6),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.75 - i * 0.055,
        })
      );
      root.add(dot);
      trailDots.push(dot);
      trailHistory.push(new THREE.Vector3(35, 1, -20));
    }
    root.add(mesh.group);

    actors.push({
      id: 'npc-speedster',
      name: 'Volt Speedster',
      powerLabel: 'Hyper-Speed Dash',
      kind: 'speed',
      ...mesh,
      auraRings: [auraRing],
      trailDots,
      trailHistory,
      waypoints: [
        new THREE.Vector3(44, 0, -30),
        new THREE.Vector3(96, 0, -30),
        new THREE.Vector3(96, 0, -90),
        new THREE.Vector3(32, 0, -90),
        new THREE.Vector3(24, 0, -10),
        new THREE.Vector3(78, 0, -10),
      ],
      phase: 0,
      prevJumpPhase: 0,
      shockTimer: 0,
    });
  }

  // 4. Cyber Titan: Giant Super-Jumper near Central Plaza / Engineering Lawn
  {
    const mesh = createHeroMesh({
      primaryColor: 0x059669,
      secondaryColor: 0x1e293b,
      accentColor: 0x34d399,
      eyeColor: 0xa7f3d0,
    });
    mesh.group.scale.setScalar(1.25);

    const shockwave = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 1.3, 28),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      })
    );
    shockwave.rotation.x = -Math.PI / 2;
    shockwave.position.set(16, 0.2, -16);
    root.add(mesh.group, shockwave);

    actors.push({
      id: 'npc-titan',
      name: 'Cyber Titan',
      powerLabel: 'Mega-Leap & Shockwave',
      kind: 'super-jump',
      ...mesh,
      auraRings: [],
      shockwave,
      trailDots: [],
      trailHistory: [],
      waypoints: [
        new THREE.Vector3(22, 0, -18),
        new THREE.Vector3(52, 0, -28),
        new THREE.Vector3(82, 0, -12),
        new THREE.Vector3(40, 0, 12),
      ],
      phase: 0,
      prevJumpPhase: 0,
      shockTimer: 0,
    });
  }

  // 5. Nova Sage: Levitating Cosmic Hero at LIT / Main Entrance
  {
    const mesh = createHeroMesh({
      primaryColor: 0x6d28d9,
      secondaryColor: 0x312e81,
      accentColor: 0xfbbf24,
      eyeColor: 0xfde68a,
      hasCape: true,
    });
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.04, 8, 28),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(1.4, 0.55, 2.2),
        toneMapped: false,
      })
    );
    ring1.position.y = 1.05;
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.035, 8, 24),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(2.2, 1.65, 0.35),
        toneMapped: false,
      })
    );
    ring2.position.y = 1.05;
    mesh.group.add(ring1, ring2);
    root.add(mesh.group);

    actors.push({
      id: 'npc-nova',
      name: 'Nova Sage',
      powerLabel: 'Anti-Gravity Levitation',
      kind: 'levitate',
      ...mesh,
      auraRings: [ring1, ring2],
      trailDots: [],
      trailHistory: [],
      center: new THREE.Vector3(246, 5.5, -438),
      phase: 0.7,
      prevJumpPhase: 0,
      shockTimer: 0,
    });
  }

  const tmpPos = new THREE.Vector3();
  const tmpNext = new THREE.Vector3();

  const update = (dt: number, elapsedSec: number) => {
    for (const a of actors) {
      if (a.kind === 'web-swing' && a.anchors && a.webLine) {
        // Swing in smooth parabolic arcs between building roof anchors
        const cycle = (elapsedSec * 0.42 + a.phase) % a.anchors.length;
        const idx = Math.floor(cycle);
        const t = cycle - idx;
        const from = a.anchors[idx];
        const to = a.anchors[(idx + 1) % a.anchors.length];
        const midX = (from.x + to.x) * 0.5;
        const midZ = (from.z + to.z) * 0.5;
        const anchorY = Math.max(from.y, to.y) + 8;

        // Pendulum dip in middle of swing
        const sag = Math.sin(t * Math.PI) * 10.5;
        const x = THREE.MathUtils.lerp(from.x, to.x, t);
        const z = THREE.MathUtils.lerp(from.z, to.z, t);
        const y = THREE.MathUtils.lerp(from.y - 4, to.y - 4, t) - sag;

        a.group.position.set(x, Math.max(2.5, y), z);
        const yaw = Math.atan2(-(to.x - from.x), -(to.z - from.z));
        a.group.rotation.y = yaw;
        a.bodyTilt.rotation.x = Math.cos(t * Math.PI) * 0.45;
        a.rightArm.rotation.x = -2.4;
        a.leftArm.rotation.x = 0.5;
        a.leftLeg.rotation.x = Math.sin(t * Math.PI) * 0.7;
        a.rightLeg.rotation.x = -Math.sin(t * Math.PI) * 0.4;

        // Update web line from right wrist to sky/roof anchor
        const handPos = new THREE.Vector3(x, Math.max(2.5, y) + 1.5, z);
        const anchorPos = new THREE.Vector3(midX, anchorY, midZ);
        a.webLine.geometry.setFromPoints([handPos, anchorPos]);
      } else if (a.kind === 'fly' && a.center) {
        const t = elapsedSec * 0.55 + a.phase;
        const rx = 95;
        const rz = 70;
        const x = a.center.x + Math.cos(t) * rx;
        const z = a.center.z + Math.sin(t * 2) * rz * 0.6;
        const y = a.center.y + Math.sin(t * 1.5) * 6;

        const nx = a.center.x + Math.cos(t + 0.05) * rx;
        const nz = a.center.z + Math.sin((t + 0.05) * 2) * rz * 0.6;
        const ny = a.center.y + Math.sin((t + 0.05) * 1.5) * 6;

        a.group.position.set(x, y, z);
        a.group.rotation.y = Math.atan2(-(nx - x), -(nz - z));
        a.bodyTilt.rotation.x = -1.25; // Horizontal Superman flying pose
        a.rightArm.rotation.x = -1.6;
        a.leftArm.rotation.x = -1.6;
        if (a.cape) {
          a.cape.rotation.x = 0.25 + Math.sin(elapsedSec * 14) * 0.12;
        }
        updateTrail(a, x, y + 0.8, z);
        void ny;
      } else if (a.kind === 'speed' && a.waypoints) {
        const speedCycle = (elapsedSec * 0.48 + a.phase) % a.waypoints.length;
        const idx = Math.floor(speedCycle);
        const t = speedCycle - idx;
        const p0 = a.waypoints[idx];
        const p1 = a.waypoints[(idx + 1) % a.waypoints.length];
        tmpPos.lerpVectors(p0, p1, t);

        a.group.position.copy(tmpPos);
        a.group.rotation.y = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
        a.bodyTilt.rotation.x = -0.38;
        const stride = Math.sin(elapsedSec * 28) * 1.05;
        a.leftLeg.rotation.x = stride;
        a.rightLeg.rotation.x = -stride;
        a.leftArm.rotation.x = -stride;
        a.rightArm.rotation.x = stride;
        a.auraRings[0].rotation.z += dt * 9;

        updateTrail(a, tmpPos.x, tmpPos.y + 0.9, tmpPos.z);
      } else if (a.kind === 'super-jump' && a.waypoints && a.shockwave) {
        const cycle = (elapsedSec * 0.55 + a.phase) % a.waypoints.length;
        const idx = Math.floor(cycle);
        const t = cycle - idx;
        const p0 = a.waypoints[idx];
        const p1 = a.waypoints[(idx + 1) % a.waypoints.length];
        tmpPos.lerpVectors(p0, p1, t);
        const arcY = 4 * t * (1 - t) * 13.5;

        a.group.position.set(tmpPos.x, arcY, tmpPos.z);
        a.group.rotation.y = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
        a.bodyTilt.rotation.x = -0.25 * (1 - t);
        a.leftArm.rotation.x = -2.2 * Math.sin(t * Math.PI);
        a.rightArm.rotation.x = -2.2 * Math.sin(t * Math.PI);

        // Trigger shockwave when landing (t wraps from >0.85 to <0.15)
        if (t < a.prevJumpPhase) {
          a.shockwave.position.set(p0.x, 0.2, p0.z);
          a.shockTimer = 0.7;
        }
        a.prevJumpPhase = t;

        if (a.shockTimer > 0) {
          a.shockTimer = Math.max(0, a.shockTimer - dt);
          const p = 1 - a.shockTimer / 0.7;
          const s = 1 + p * 6.5;
          a.shockwave.scale.set(s, s, 1);
          (a.shockwave.material as THREE.MeshBasicMaterial).opacity =
            (1 - p) * 0.75;
        } else {
          (a.shockwave.material as THREE.MeshBasicMaterial).opacity = 0;
        }
        void tmpNext;
      } else if (a.kind === 'levitate' && a.center) {
        const t = elapsedSec * 1.4 + a.phase;
        const x = a.center.x + Math.cos(t * 0.45) * 6;
        const z = a.center.z + Math.sin(t * 0.45) * 6;
        const y = a.center.y + Math.sin(t * 1.7) * 1.4;
        a.group.position.set(x, y, z);
        a.group.rotation.y = -t * 0.45;
        a.leftArm.rotation.z = -0.45;
        a.rightArm.rotation.z = 0.45;
        a.auraRings[0].rotation.x = t * 1.5;
        a.auraRings[0].rotation.y = t * 1.1;
        a.auraRings[1].rotation.x = -t * 1.3;
        a.auraRings[1].rotation.z = t * 1.7;
      }
    }
  };

  const findNearest = (
    px: number,
    py: number,
    pz: number,
    maxDist = 42
  ): SuperNpcInfo | null => {
    let best: SuperNpcInfo | null = null;
    let bestD2 = maxDist * maxDist;
    for (const a of actors) {
      const dx = a.group.position.x - px;
      const dy = a.group.position.y - py;
      const dz = a.group.position.z - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = {
          id: a.id,
          name: a.name,
          powerLabel: a.powerLabel,
          kind: a.kind,
          x: a.group.position.x,
          y: a.group.position.y,
          z: a.group.position.z,
        };
      }
    }
    return best;
  };

  return {
    group: root,
    update,
    findNearest,
    getCount: () => actors.length,
  };
}

function updateTrail(
  actor: SuperNpcActor,
  x: number,
  y: number,
  z: number
): void {
  if (actor.trailHistory.length === 0) return;
  for (let i = actor.trailHistory.length - 1; i > 0; i--) {
    actor.trailHistory[i].copy(actor.trailHistory[i - 1]);
    actor.trailDots[i].position.copy(actor.trailHistory[i]);
  }
  actor.trailHistory[0].set(x, y, z);
  actor.trailDots[0].position.copy(actor.trailHistory[0]);
}
