import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { SpiderPowerState } from '../player/PlayerController';

const MotionBlurShader = {
  name: 'CampusMotionBlurShader',
  uniforms: {
    tDiffuse: { value: null },
    uPanVelocity: { value: new THREE.Vector2(0, 0) },
    uRadialStrength: { value: 0 },
    uEnabled: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uPanVelocity;
    uniform float uRadialStrength;
    uniform float uEnabled;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uEnabled < 0.5) {
        gl_FragColor = base;
        return;
      }

      // Radial vector from screen center (stronger near edges, sharp in center)
      vec2 fromCenter = vUv - vec2(0.5);
      float edgeMask = smoothstep(0.08, 0.72, length(fromCenter));
      vec2 vel = uPanVelocity + fromCenter * (uRadialStrength * edgeMask);

      float mag = length(vel);
      if (mag < 0.0008) {
        gl_FragColor = base;
        return;
      }

      // Clamp max blur travel for clean, artifact-free streaks
      vec2 clampedVel = vel * min(1.0, 0.048 / mag);

      const int SAMPLES = 9;
      vec4 accum = vec4(0.0);
      float weightSum = 0.0;

      for (int i = 0; i < SAMPLES; i++) {
        float t = float(i) / float(SAMPLES - 1) - 0.5;
        float w = 1.0 - abs(t) * 0.85;
        vec2 sampleUv = clamp(vUv + clampedVel * t, vec2(0.001), vec2(0.999));
        accum += texture2D(tDiffuse, sampleUv) * w;
        weightSum += w;
      }

      gl_FragColor = accum / weightSum;
    }
  `,
};

export interface MotionBlurController {
  pass: ShaderPass;
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    powerState: SpiderPowerState,
    isOrbit: boolean
  ): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
}

export function createMotionBlurController(): MotionBlurController {
  const pass = new ShaderPass(MotionBlurShader);

  let enabled = true;
  let initialized = false;
  const prevCamFwd = new THREE.Vector3();
  const prevPlayerPos = new THREE.Vector3();
  const camFwd = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const camDiff = new THREE.Vector3();
  const velVec = new THREE.Vector3();

  const smoothPan = new THREE.Vector2(0, 0);
  let smoothRadial = 0;

  const update = (
    dt: number,
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    powerState: SpiderPowerState,
    isOrbit: boolean
  ) => {
    pass.uniforms.uEnabled.value = enabled ? 1.0 : 0.0;
    if (!enabled || dt <= 0.0001) return;

    camera.getWorldDirection(camFwd);
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    if (!initialized) {
      prevCamFwd.copy(camFwd);
      prevPlayerPos.copy(playerPos);
      initialized = true;
      return;
    }

    // 1. Camera angular pan velocity
    camDiff.copy(camFwd).sub(prevCamFwd);
    const invDt = Math.min(60, 1 / dt);
    const panX = -camDiff.dot(camRight) * invDt * 0.0042;
    const panY = -camDiff.dot(camUp) * invDt * 0.0042;

    // 2. Player world velocity for Sprint / Super-Jump / Web-Zip radial blur
    velVec.copy(playerPos).sub(prevPlayerPos).multiplyScalar(invDt);
    const speed = velVec.length();

    let targetRadial = 0;
    if (!isOrbit) {
      if (powerState === 'webbing') {
        targetRadial = 0.095;
      } else if (speed > 10.5) {
        // Scales from 0 at ~10.5 m/s up to ~0.068 at high sprint/fall speeds
        targetRadial = Math.min(0.072, (speed - 10.5) * 0.0028);
      }
    }

    const alpha = Math.min(1, dt * 14);
    smoothPan.x += (panX - smoothPan.x) * alpha;
    smoothPan.y += (panY - smoothPan.y) * alpha;
    smoothRadial += (targetRadial - smoothRadial) * Math.min(1, dt * 10);

    pass.uniforms.uPanVelocity.value.copy(smoothPan);
    pass.uniforms.uRadialStrength.value = smoothRadial;

    prevCamFwd.copy(camFwd);
    prevPlayerPos.copy(playerPos);
  };

  return {
    pass,
    update,
    setEnabled: (next: boolean) => {
      enabled = next;
      pass.uniforms.uEnabled.value = next ? 1.0 : 0.0;
    },
    isEnabled: () => enabled,
  };
}
