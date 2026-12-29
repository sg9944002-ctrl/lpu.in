import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { InteriorWorldSystem } from '../types/interior';

/**
 * Linear-HDR Reflector shader compatible with EffectComposer + OutputPass
 * (omits duplicate tonemapping_fragment / colorspace_fragment).
 */
export function createLinearReflectorShader(tintWeight = 0.28) {
  return {
    name: 'LinearCampusReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tintWeight: { value: tintWeight },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vUv = textureMatrix * vec4( position, 1.0 );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float tintWeight;
      uniform sampler2D tDiffuse;
      varying vec4 vUv;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec4 base = texture2DProj( tDiffuse, vUv );
        vec3 reflected = mix(base.rgb, color, tintWeight);
        gl_FragColor = vec4( reflected, 1.0 );
      }
    `,
  };
}

export interface PlanarReflectionSystem {
  group: THREE.Group;
  reflectors: Reflector[];
  update(px: number, py: number, pz: number, isOrbit: boolean): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
}

export function buildPlanarReflections(
  buildingZones: InteriorWorldSystem['buildingZones'],
  extraReflectors: Reflector[] = []
): PlanarReflectionSystem {
  const group = new THREE.Group();
  group.name = 'PlanarReflections';

  const reflectors: Reflector[] = [...extraReflectors];
  let enabled = true;

  // 1. LPU Central Plaza Reflecting Pool & Fountain at (26, -38)
  const poolX = 26;
  const poolZ = -38;
  const poolW = 22;
  const poolD = 12;

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    roughness: 0.45,
    metalness: 0.05,
  });
  // Raised stone basin perimeter
  const rimN = new THREE.Mesh(new THREE.BoxGeometry(poolW + 1.2, 0.35, 0.7), rimMat);
  rimN.position.set(poolX, 0.18, poolZ - poolD * 0.5 - 0.3);
  const rimS = rimN.clone();
  rimS.position.set(poolX, 0.18, poolZ + poolD * 0.5 + 0.3);
  const rimW = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, poolD + 0.6), rimMat);
  rimW.position.set(poolX - poolW * 0.5 - 0.3, 0.18, poolZ);
  const rimE = rimW.clone();
  rimE.position.set(poolX + poolW * 0.5 + 0.3, 0.18, poolZ);

  // Glowing underwater cyan rim accent (blooms nicely at Dusk/Night!)
  const poolLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.25, 1.5, 2.0),
    toneMapped: false,
  });
  const ledStripN = new THREE.Mesh(
    new THREE.BoxGeometry(poolW - 0.2, 0.06, 0.12),
    poolLedMat
  );
  ledStripN.position.set(poolX, 0.22, poolZ - poolD * 0.5 + 0.08);
  const ledStripS = ledStripN.clone();
  ledStripS.position.set(poolX, 0.22, poolZ + poolD * 0.5 - 0.08);

  // Central 3-tier fountain sculpture inside pool
  const fBase = new THREE.Mesh(
    new THREE.CylinderGeometry(1.4, 1.8, 0.6, 20),
    rimMat
  );
  fBase.position.set(poolX, 0.35, poolZ);
  const fCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.6, 1.6, 16),
    rimMat
  );
  fCol.position.set(poolX, 1.2, poolZ);
  const fBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 0.65, 0.35, 20),
    rimMat
  );
  fBowl.position.set(poolX, 1.85, poolZ);
  const fTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 14, 12),
    new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      metalness: 0.85,
      roughness: 0.18,
    })
  );
  fTop.position.set(poolX, 2.35, poolZ);

  group.add(rimN, rimS, rimW, rimE, ledStripN, ledStripS, fBase, fCol, fBowl, fTop);

  // Real-time Planar Reflector Water Surface in the Central Plaza Pool
  const plazaReflector = new Reflector(new THREE.PlaneGeometry(poolW, poolD), {
    color: 0x165e88,
    textureWidth: 768,
    textureHeight: 768,
    clipBias: 0.003,
    multisample: 2,
    shader: createLinearReflectorShader(0.24),
  });
  plazaReflector.rotation.x = -Math.PI / 2;
  plazaReflector.position.set(poolX, 0.21, poolZ);
  plazaReflector.name = 'CentralPlazaWaterReflector';
  group.add(plazaReflector);
  reflectors.push(plazaReflector);

  // Fallback matte water plane when reflections are toggled off
  const plazaWaterFallback = new THREE.Mesh(
    new THREE.PlaneGeometry(poolW, poolD),
    new THREE.MeshPhysicalMaterial({
      color: 0x1d7cb5,
      roughness: 0.08,
      clearcoat: 1.0,
    })
  );
  plazaWaterFallback.rotation.x = -Math.PI / 2;
  plazaWaterFallback.position.set(poolX, 0.19, poolZ);
  group.add(plazaWaterFallback);

  // 2. Dynamic Polished Marble Lobby Floor Reflector (snaps to nearest enterable school!)
  // Ground floor lobby spans x in [-4.3 .. +4.3], z in [-5.5 .. +10.6]
  const lobbyW = 8.6;
  const lobbyD = 15.8;
  const lobbyReflector = new Reflector(
    new THREE.PlaneGeometry(lobbyW, lobbyD),
    {
      color: 0xb8b2a6,
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.003,
      multisample: 2,
      shader: createLinearReflectorShader(0.45),
    }
  );
  lobbyReflector.rotation.x = -Math.PI / 2;
  lobbyReflector.position.set(0, 0.212, 0);
  lobbyReflector.visible = false;
  lobbyReflector.name = 'LobbyMarbleReflector';
  group.add(lobbyReflector);
  reflectors.push(lobbyReflector);

  const update = (px: number, py: number, pz: number, isOrbit: boolean) => {
    for (const r of reflectors) {
      if (r !== lobbyReflector) {
        r.visible = enabled;
      }
    }
    plazaWaterFallback.visible = !enabled;

    if (!enabled || isOrbit || py > 5.5) {
      lobbyReflector.visible = false;
      return;
    }

    // Find nearest enterable building within 50m and snap the lobby reflector inside it
    let bestZone: InteriorWorldSystem['buildingZones'][number] | null = null;
    let bestD2 = 52 * 52;
    for (const bz of buildingZones) {
      const cx = (bz.minX + bz.maxX) * 0.5;
      const cz = (bz.minZ + bz.maxZ) * 0.5;
      const d2 = (cx - px) * (cx - px) + (cz - pz) * (cz - pz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestZone = bz;
      }
    }

    if (bestZone) {
      const cx = (bestZone.minX + bestZone.maxX) * 0.5;
      const cz = (bestZone.minZ + bestZone.maxZ) * 0.5;
      lobbyReflector.position.set(cx, 0.208, cz + 2.55);
      lobbyReflector.visible = true;
    } else {
      lobbyReflector.visible = false;
    }
  };

  const setEnabled = (next: boolean) => {
    enabled = next;
    for (const r of reflectors) {
      r.visible = next;
    }
    if (!next) lobbyReflector.visible = false;
  };

  return {
    group,
    reflectors,
    update,
    setEnabled,
    isEnabled: () => enabled,
  };
}
