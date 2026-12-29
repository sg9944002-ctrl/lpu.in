import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export type ColorGradePresetId =
  | 'filmic'
  | 'cyber'
  | 'golden'
  | 'monsoon'
  | 'off';

interface GradeParams {
  label: string;
  contrast: number;
  saturation: number;
  vibrance: number;
  temperature: number; // -1 cool .. +1 warm
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  vignette: number;
  enabled: number;
}

const PRESETS: Record<ColorGradePresetId, GradeParams> = {
  filmic: {
    label: 'Filmic LPU',
    contrast: 1.07,
    saturation: 1.1,
    vibrance: 0.18,
    temperature: 0.06,
    shadowTint: [0.95, 0.98, 1.05],
    highlightTint: [1.04, 1.01, 0.96],
    vignette: 0.22,
    enabled: 1,
  },
  cyber: {
    label: 'Cyber Neon',
    contrast: 1.15,
    saturation: 1.26,
    vibrance: 0.24,
    temperature: -0.14,
    shadowTint: [0.88, 0.96, 1.14],
    highlightTint: [1.06, 0.98, 1.1],
    vignette: 0.3,
    enabled: 1,
  },
  golden: {
    label: 'Golden Hour',
    contrast: 1.08,
    saturation: 1.14,
    vibrance: 0.2,
    temperature: 0.24,
    shadowTint: [1.02, 0.96, 0.92],
    highlightTint: [1.12, 1.02, 0.86],
    vignette: 0.26,
    enabled: 1,
  },
  monsoon: {
    label: 'Monsoon Teal',
    contrast: 1.11,
    saturation: 1.04,
    vibrance: 0.15,
    temperature: -0.18,
    shadowTint: [0.88, 1.02, 1.08],
    highlightTint: [0.96, 1.02, 1.05],
    vignette: 0.28,
    enabled: 1,
  },
  off: {
    label: 'Off',
    contrast: 1.0,
    saturation: 1.0,
    vibrance: 0.0,
    temperature: 0.0,
    shadowTint: [1, 1, 1],
    highlightTint: [1, 1, 1],
    vignette: 0.0,
    enabled: 0,
  },
};

const PRESET_ORDER: ColorGradePresetId[] = [
  'filmic',
  'golden',
  'monsoon',
  'cyber',
  'off',
];

const ColorGradingShader = {
  name: 'CampusColorGradingShader',
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: PRESETS.filmic.contrast },
    uSaturation: { value: PRESETS.filmic.saturation },
    uVibrance: { value: PRESETS.filmic.vibrance },
    uTemperature: { value: PRESETS.filmic.temperature },
    uShadowTint: { value: new THREE.Vector3(...PRESETS.filmic.shadowTint) },
    uHighlightTint: {
      value: new THREE.Vector3(...PRESETS.filmic.highlightTint),
    },
    uVignette: { value: PRESETS.filmic.vignette },
    uEnabled: { value: 1.0 },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uTemperature;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    uniform float uEnabled;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      if (uEnabled < 0.5) {
        gl_FragColor = tex;
        return;
      }

      vec3 col = tex.rgb;

      // 1. White-balance temperature shift
      col.r *= 1.0 + uTemperature * 0.16;
      col.b *= 1.0 - uTemperature * 0.16;

      // 2. Split-toning (cool/warm shadow & highlight tinting)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 splitTint = mix(uShadowTint, uHighlightTint, smoothstep(0.15, 0.85, luma));
      col *= splitTint;

      // 3. Contrast around mid-grey
      col = (col - 0.5) * uContrast + 0.5;
      col = clamp(col, 0.0, 1.0);

      // 4. Smart Vibrance (boosts muted tones without oversaturating already vivid colors)
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float sat = maxC - minC;
      float vibBoost = 1.0 + uVibrance * (1.0 - sat);
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, uSaturation * vibBoost);

      // 5. Subtle cinematic lens vignette
      vec2 centered = vUv - vec2(0.5);
      float dist = dot(centered, centered);
      float vig = 1.0 - smoothstep(0.18, 0.72, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }
  `,
};

export interface ColorGradingController {
  pass: ShaderPass;
  setPreset(id: ColorGradePresetId): void;
  cyclePreset(): ColorGradePresetId;
  getPreset(): ColorGradePresetId;
  getLabel(): string;
}

export function createColorGradingController(): ColorGradingController {
  const pass = new ShaderPass(ColorGradingShader);
  let current: ColorGradePresetId = 'filmic';

  const setPreset = (id: ColorGradePresetId) => {
    current = id;
    const p = PRESETS[id];
    pass.uniforms.uContrast.value = p.contrast;
    pass.uniforms.uSaturation.value = p.saturation;
    pass.uniforms.uVibrance.value = p.vibrance;
    pass.uniforms.uTemperature.value = p.temperature;
    pass.uniforms.uShadowTint.value.set(...p.shadowTint);
    pass.uniforms.uHighlightTint.value.set(...p.highlightTint);
    pass.uniforms.uVignette.value = p.vignette;
    pass.uniforms.uEnabled.value = p.enabled;
  };

  const cyclePreset = (): ColorGradePresetId => {
    const idx = PRESET_ORDER.indexOf(current);
    const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    setPreset(next);
    return next;
  };

  return {
    pass,
    setPreset,
    cyclePreset,
    getPreset: () => current,
    getLabel: () => PRESETS[current].label,
  };
}
