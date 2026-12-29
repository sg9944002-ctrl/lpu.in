import * as THREE from 'three';

export interface RainSystem {
  group: THREE.Group;
  update(
    dt: number,
    elapsedSec: number,
    centerX: number,
    centerY: number,
    centerZ: number,
    isIndoors: boolean
  ): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
}

export function buildRainSystem(streakCount = 2600): RainSystem {
  const group = new THREE.Group();
  group.name = 'CampusRainSystem';

  const spanXZ = 92;
  const spanY = 44;

  // 1. GPU-Wrapped 3D Rain Streaks (LineSegments, 1 draw call, zero per-frame vertex upload)
  const vertCount = streakCount * 2;
  const positions = new Float32Array(vertCount * 3);
  const speeds = new Float32Array(vertCount);
  const endFlags = new Float32Array(vertCount);

  let s = 424242;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < streakCount; i++) {
    const x = rand() * spanXZ;
    const y = rand() * spanY;
    const z = rand() * spanXZ;
    const speed = 26 + rand() * 11;

    const base = i * 2;
    for (let v = 0; v < 2; v++) {
      const idx = (base + v) * 3;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;
      speeds[base + v] = speed;
      endFlags[base + v] = v; // 0 = tip, 1 = tail
    }
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  rainGeo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(endFlags, 1));
  // Large bounding sphere so frustum culling never drops the wrapped rain volume
  rainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000);

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uSpanXZ: { value: spanXZ },
      uSpanY: { value: spanY },
      uColor: { value: new THREE.Color(0xcfe8ff) },
      uOpacity: { value: 0.58 },
    },
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute float aEnd;

      uniform float uTime;
      uniform vec3 uCenter;
      uniform float uSpanXZ;
      uniform float uSpanY;

      varying float vEnd;

      void main() {
        vEnd = aEnd;
        float halfXZ = uSpanXZ * 0.5;
        float halfY = uSpanY * 0.5;

        // Wind-slanted fall wrapped continuously around camera/player focus
        float wx = mod(position.x - uTime * 3.4 - uCenter.x + halfXZ, uSpanXZ) - halfXZ + uCenter.x;
        float wz = mod(position.z - uTime * 1.9 - uCenter.z + halfXZ, uSpanXZ) - halfXZ + uCenter.z;
        float wy = mod(position.y - uTime * aSpeed - uCenter.y + halfY, uSpanY) - halfY + uCenter.y;

        // Clamp above ground level (y = 0)
        if (wy < 0.15) wy += uSpanY;

        // Offset tail upward + against wind direction to form a slanted rain streak
        float streakLen = 1.25;
        vec3 finalPos = vec3(
          wx + aEnd * 0.14,
          wy + aEnd * streakLen,
          wz + aEnd * 0.08
        );

        gl_Position = projectionMatrix * viewMatrix * vec4(finalPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vEnd;

      void main() {
        float alpha = uOpacity * mix(0.9, 0.15, vEnd);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.name = 'RainStreaks';
  group.add(rainLines);

  // 2. GPU-Instanced Ground Splash Ripples (140 rings, 1 draw call)
  const splashCount = 140;
  const splashGeo = new THREE.RingGeometry(0.18, 0.28, 12);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashMesh.frustumCulled = false;
  splashMesh.name = 'RainSplashRipples';
  group.add(splashMesh);

  const splashSeeds = Array.from({ length: splashCount }, () => ({
    ox: (rand() - 0.5) * 44,
    oz: (rand() - 0.5) * 44,
    phase: rand(),
    speed: 1.6 + rand() * 1.1,
  }));
  const dummy = new THREE.Object3D();

  let enabled = true;
  let currentOpacity = 0.58;

  const update = (
    dt: number,
    elapsedSec: number,
    centerX: number,
    centerY: number,
    centerZ: number,
    isIndoors: boolean
  ) => {
    group.visible = enabled;
    if (!enabled) return;

    // Smoothly soften rain streaks when walking inside an enterable building
    const targetOpacity = isIndoors ? 0.12 : 0.62;
    currentOpacity += (targetOpacity - currentOpacity) * Math.min(1, dt * 6);
    rainMat.uniforms.uOpacity.value = currentOpacity;
    rainMat.uniforms.uTime.value = elapsedSec;
    rainMat.uniforms.uCenter.value.set(
      centerX,
      Math.max(12, centerY + 10),
      centerZ
    );

    // Update ground splash rings around player outdoors
    splashMesh.visible = !isIndoors;
    if (!isIndoors) {
      const snapX = Math.round(centerX / 4) * 4;
      const snapZ = Math.round(centerZ / 4) * 4;
      for (let i = 0; i < splashCount; i++) {
        const sp = splashSeeds[i];
        const t = (elapsedSec * sp.speed + sp.phase) % 1;
        const scale = 0.25 + t * 1.4;
        dummy.position.set(snapX + sp.ox, 0.175, snapZ + sp.oz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(scale, 1, scale * (1 - t * 0.25));
        dummy.updateMatrix();
        splashMesh.setMatrixAt(i, dummy.matrix);
      }
      splashMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    update,
    setEnabled: (next: boolean) => {
      enabled = next;
      group.visible = next;
    },
    isEnabled: () => enabled,
  };
}
