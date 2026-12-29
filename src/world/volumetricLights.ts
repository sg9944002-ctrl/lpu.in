import * as THREE from 'three';
import type { BuildingCollider, CampusWorldData } from '../types/campus';
import { collectStreetlampTransforms } from './proceduralModels';

export interface VolumetricBeamOptions {
  color: number;
  coneHeight: number;
  opacity: number;
  fresnelPower?: number;
}

export function createVolumetricBeamMaterial(
  opts: VolumetricBeamOptions
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color(opts.color) },
      uConeHeight: { value: opts.coneHeight },
      uOpacity: { value: opts.opacity },
      uFresnelPower: { value: opts.fresnelPower ?? 2.1 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vLocalY;

      void main() {
        vLocalY = position.y;
        vec4 localPos = vec4(position, 1.0);
        vec3 localNormal = normal;

        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNormal = mat3(instanceMatrix) * localNormal;
        #endif

        vec4 worldPos = modelMatrix * localPos;
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uConeHeight;
      uniform float uOpacity;
      uniform float uFresnelPower;
      uniform float uTime;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vLocalY;

      void main() {
        float tFromApex = clamp(-vLocalY / max(uConeHeight, 0.001), 0.0, 1.0);
        float axialFade = smoothstep(0.0, 0.12, tFromApex) * pow(1.0 - tFromApex, 1.35);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
        float edgeFade = pow(ndotv, uFresnelPower);

        float shimmer = 0.88 + 0.12 * sin(vWorldPos.x * 0.25 + vWorldPos.y * 0.45 + uTime * 1.3);
        float alpha = uOpacity * axialFade * edgeFade * shimmer;

        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export interface VolumetricLightSystem {
  group: THREE.Group;
  update(elapsedSec: number): void;
  setDayNight(isNight: boolean): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
}

export function buildVolumetricLightSystem(
  worldData: CampusWorldData,
  colliders: BuildingCollider[]
): VolumetricLightSystem {
  const group = new THREE.Group();
  group.name = 'VolumetricLightSystem';

  const dayGroup = new THREE.Group();
  dayGroup.name = 'DaytimeSunGodRays';
  const nightGroup = new THREE.Group();
  nightGroup.name = 'NighttimeVolumetricCones';
  nightGroup.visible = false;

  group.add(dayGroup, nightGroup);

  const animatedMats: THREE.ShaderMaterial[] = [];

  // 1. Daytime Sun God-Rays slanting across key LPU campus landmarks
  const sunShaftHeight = 105;
  const sunShaftGeo = new THREE.ConeGeometry(22, sunShaftHeight, 24, 1, true);
  sunShaftGeo.translate(0, -sunShaftHeight * 0.5, 0);
  const sunShaftMat = createVolumetricBeamMaterial({
    color: 0xfff3c4,
    coneHeight: sunShaftHeight,
    opacity: 0.11,
    fresnelPower: 2.3,
  });
  animatedMats.push(sunShaftMat);

  const sunShaftTargets = [
    { x: 46, y: 78, z: -48, scale: 1.0 }, // School of Engineering & Central Plaza
    { x: -12, y: 82, z: -98, scale: 1.25 }, // Unipolis Plaza
    { x: 258, y: 78, z: -448, scale: 1.05 }, // Main Entrance Arch & Indian Flagpole
    { x: 185, y: 80, z: -434, scale: 1.0 }, // Lovely Institute of Technology
    { x: -298, y: 74, z: 625, scale: 1.15 }, // Shanti Devi Mittal Sports Complex
  ];

  // Match sun angle (~110, 175, 85 -> tilted slightly SW)
  for (const st of sunShaftTargets) {
    const shaft = new THREE.Mesh(sunShaftGeo, sunShaftMat);
    shaft.position.set(st.x + 28, st.y, st.z + 22);
    shaft.rotation.set(-0.34, 0.22, 0.42);
    shaft.scale.set(st.scale, 1, st.scale);
    dayGroup.add(shaft);
  }

  // 2. Nighttime GPU-Instanced Streetlamp Volumetric Cones (all ~220 lamps in 1 draw call!)
  const lampTransforms = collectStreetlampTransforms(worldData, colliders);
  const lampConeH = 5.6;
  const lampConeGeo = new THREE.ConeGeometry(2.8, lampConeH, 16, 1, true);
  lampConeGeo.translate(0, -lampConeH * 0.5, 0);
  const lampConeMat = createVolumetricBeamMaterial({
    color: 0xfde68a,
    coneHeight: lampConeH,
    opacity: 0.22,
    fresnelPower: 1.9,
  });
  animatedMats.push(lampConeMat);

  if (lampTransforms.length > 0) {
    const lampCones = new THREE.InstancedMesh(
      lampConeGeo,
      lampConeMat,
      lampTransforms.length
    );
    const dummy = new THREE.Object3D();
    lampTransforms.forEach((lt, i) => {
      const bx = lt.x + Math.sin(lt.yaw) * 1.28;
      const bz = lt.z + Math.cos(lt.yaw) * 1.28;
      dummy.position.set(bx, 5.28, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampCones.setMatrixAt(i, dummy.matrix);
    });
    lampCones.instanceMatrix.needsUpdate = true;
    nightGroup.add(lampCones);
  }

  // 3. Nighttime Stadium Floodlight Volumetric Beams (4 towers -> 1 InstancedMesh)
  const floodH = 38;
  const floodGeo = new THREE.ConeGeometry(13, floodH, 20, 1, true);
  floodGeo.translate(0, -floodH * 0.5, 0);
  const floodBeamMat = createVolumetricBeamMaterial({
    color: 0xe0f2fe,
    coneHeight: floodH,
    opacity: 0.24,
    fresnelPower: 2.0,
  });
  animatedMats.push(floodBeamMat);

  const towerCorners = [
    [-345, 588],
    [-258, 588],
    [-345, 695],
    [-258, 695],
  ];
  const floodCones = new THREE.InstancedMesh(
    floodGeo,
    floodBeamMat,
    towerCorners.length
  );
  const fDummy = new THREE.Object3D();
  const targetCourt = new THREE.Vector3(-300, 0, 640);
  const upVec = new THREE.Vector3(0, -1, 0);
  const dirVec = new THREE.Vector3();
  towerCorners.forEach(([tx, tz], i) => {
    fDummy.position.set(tx, 18.0, tz);
    dirVec.set(targetCourt.x - tx, -18.0, targetCourt.z - tz).normalize();
    fDummy.quaternion.setFromUnitVectors(upVec, dirVec);
    fDummy.scale.set(1, 1, 1);
    fDummy.updateMatrix();
    floodCones.setMatrixAt(i, fDummy.matrix);
  });
  floodCones.instanceMatrix.needsUpdate = true;
  nightGroup.add(floodCones);

  // 4. Main Entrance Gate & Indian Flagpole Dramatic Uplights / Spotlights
  const spotH = 28;
  const spotGeo = new THREE.ConeGeometry(7.5, spotH, 20, 1, true);
  spotGeo.translate(0, -spotH * 0.5, 0);
  const spotMat = createVolumetricBeamMaterial({
    color: 0xfef3c7,
    coneHeight: spotH,
    opacity: 0.22,
    fresnelPower: 2.0,
  });
  animatedMats.push(spotMat);

  const flagSpot = new THREE.Mesh(spotGeo, spotMat);
  flagSpot.position.set(256, 0.9, -445);
  flagSpot.rotation.x = Math.PI; // Aim upward at the Indian Tricolour Flag!
  nightGroup.add(flagSpot);

  const gateSpot = new THREE.Mesh(spotGeo, spotMat);
  gateSpot.position.set(265, 22, -458);
  nightGroup.add(gateSpot);

  let enabled = true;
  let nightMode = false;

  const syncVisibility = () => {
    group.visible = enabled;
    dayGroup.visible = enabled && !nightMode;
    nightGroup.visible = enabled && nightMode;
  };

  syncVisibility();

  return {
    group,
    update: (elapsedSec: number) => {
      if (!enabled) return;
      for (const m of animatedMats) {
        m.uniforms.uTime.value = elapsedSec;
      }
    },
    setDayNight: (isNight: boolean) => {
      nightMode = isNight;
      syncVisibility();
    },
    setEnabled: (next: boolean) => {
      enabled = next;
      syncVisibility();
    },
    isEnabled: () => enabled,
  };
}
