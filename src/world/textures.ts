import * as THREE from 'three';

export interface PbrMaterialMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface CampusTextures {
  asphalt: PbrMaterialMaps;
  walkway: PbrMaterialMaps;
  grass: PbrMaterialMaps;
  sportsTurf: PbrMaterialMaps;
  sportsCourt: PbrMaterialMaps;
  parking: PbrMaterialMaps;
  roof: PbrMaterialMaps;
  waterBump: THREE.CanvasTexture;
  facades: PbrMaterialMaps[];
}

function makeCanvas(
  width: number,
  height: number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D canvas context for procedural texture');
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createAsphaltMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(101);

  aCtx.fillStyle = '#2d323b';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(220,220,220)'; // ~0.86 roughness
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(120,120,120)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 34 + Math.floor(rand() * 34);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    aCtx.fillRect(x, y, 2, 2);

    const rv = 185 + Math.floor(rand() * 60);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);

    const bv = 90 + Math.floor(rand() * 140);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Painted center dashed markings (smoother satin paint)
  aCtx.fillStyle = 'rgba(235, 240, 248, 0.32)';
  rCtx.fillStyle = 'rgb(125,125,125)';
  bCtx.fillStyle = 'rgb(155,155,155)';
  for (let y = 8; y < size; y += 32) {
    aCtx.fillRect(size / 2 - 2, y, 4, 16);
    rCtx.fillRect(size / 2 - 2, y, 4, 16);
    bCtx.fillRect(size / 2 - 2, y, 4, 16);
  }

  return {
    map: configureTexture(albedoC, 1, 1, true),
    roughnessMap: configureTexture(roughC, 1, 1, false),
    bumpMap: configureTexture(bumpC, 1, 1, false),
  };
}

function createWalkwayMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(202);

  aCtx.fillStyle = '#9a958b';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(235,235,235)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(65,65,65)'; // Recessed grout lines
  bCtx.fillRect(0, 0, size, size);

  const tile = 32;
  for (let row = 0; row < size / tile; row++) {
    const offset = (row % 2) * (tile / 2);
    for (let col = -1; col < size / tile + 1; col++) {
      const shade = 186 + Math.floor(rand() * 20);
      aCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 12})`;
      aCtx.fillRect(col * tile + offset + 1, row * tile + 1, tile - 2, tile - 2);

      const rv = 170 + Math.floor(rand() * 45);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(col * tile + offset + 1, row * tile + 1, tile - 2, tile - 2);

      const bv = 165 + Math.floor(rand() * 35);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(col * tile + offset + 1, row * tile + 1, tile - 2, tile - 2);
    }
  }

  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    aCtx.fillRect(x, y, 1, 1);
  }

  return {
    map: configureTexture(albedoC, 1, 1, true),
    roughnessMap: configureTexture(roughC, 1, 1, false),
    bumpMap: configureTexture(bumpC, 1, 1, false),
  };
}

function createGrassMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(303);

  aCtx.fillStyle = '#3f6f3b';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(232,232,232)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(110,110,110)';
  bCtx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 32) {
    aCtx.fillStyle = x % 64 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    aCtx.fillRect(x, 0, 32, size);
  }

  for (let i = 0; i < 5000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const g = 92 + Math.floor(rand() * 52);
    const r = Math.floor(g * 0.56);
    const b = Math.floor(g * 0.44);
    aCtx.fillStyle = `rgb(${r},${g},${b})`;
    aCtx.fillRect(x, y, 2, 3);

    const bv = 100 + Math.floor(rand() * 120);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 3);
  }

  return {
    map: configureTexture(albedoC, 12, 12, true),
    roughnessMap: configureTexture(roughC, 12, 12, false),
    bumpMap: configureTexture(bumpC, 12, 12, false),
  };
}

function createSportsTurfMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(404);

  aCtx.fillStyle = '#2d7a45';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(120,120,120)';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 32) {
    aCtx.fillStyle = y % 64 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    aCtx.fillRect(0, y, size, 32);
    rCtx.fillStyle = y % 64 === 0 ? 'rgb(185,185,185)' : 'rgb(220,220,220)';
    rCtx.fillRect(0, y, size, 32);
  }

  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(134, 239, 172, 0.08)' : 'rgba(20, 83, 45, 0.14)';
    aCtx.fillRect(x, y, 2, 2);
    const bv = 105 + Math.floor(rand() * 80);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: configureTexture(albedoC, 4, 4, true),
    roughnessMap: configureTexture(roughC, 4, 4, false),
    bumpMap: configureTexture(bumpC, 4, 4, false),
  };
}

function createSportsCourtMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#b4533c';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(168,168,168)'; // Acrylic sports surface
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  aCtx.strokeStyle = 'rgba(255,255,255,0.88)';
  aCtx.lineWidth = 4;
  aCtx.strokeRect(10, 10, size - 20, size - 20);
  aCtx.beginPath();
  aCtx.moveTo(10, size / 2);
  aCtx.lineTo(size - 10, size / 2);
  aCtx.stroke();
  aCtx.beginPath();
  aCtx.arc(size / 2, size / 2, 28, 0, Math.PI * 2);
  aCtx.stroke();

  rCtx.strokeStyle = 'rgb(95,95,95)'; // Glossy court paint lines
  rCtx.lineWidth = 4;
  rCtx.strokeRect(10, 10, size - 20, size - 20);

  return {
    map: configureTexture(albedoC, 1, 1, true),
    roughnessMap: configureTexture(roughC, 1, 1, false),
    bumpMap: configureTexture(bumpC, 1, 1, false),
  };
}

function createParkingMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(505);

  aCtx.fillStyle = '#3b424d';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(120,120,120)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 50 + Math.floor(rand() * 25);
    aCtx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
    aCtx.fillRect(x, y, 2, 2);
    const bv = 95 + Math.floor(rand() * 110);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  aCtx.strokeStyle = 'rgba(248, 250, 252, 0.38)';
  aCtx.lineWidth = 3;
  rCtx.strokeStyle = 'rgb(120,120,120)';
  rCtx.lineWidth = 3;
  for (let x = 32; x < size; x += 64) {
    for (const targetCtx of [aCtx, rCtx]) {
      targetCtx.beginPath();
      targetCtx.moveTo(x, 12);
      targetCtx.lineTo(x, 96);
      targetCtx.moveTo(x, 160);
      targetCtx.lineTo(x, 244);
      targetCtx.stroke();
    }
  }

  return {
    map: configureTexture(albedoC, 2, 2, true),
    roughnessMap: configureTexture(roughC, 2, 2, false),
    bumpMap: configureTexture(bumpC, 2, 2, false),
  };
}

function createRoofMaps(): PbrMaterialMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const rand = seededRand(606);

  aCtx.fillStyle = '#8b9098';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(225,225,225)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(135,135,135)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 122 + Math.floor(rand() * 32);
    aCtx.fillStyle = `rgb(${v},${v},${v + 2})`;
    aCtx.fillRect(x, y, 2, 2);

    const bv = 100 + Math.floor(rand() * 90);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  aCtx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = 'rgb(70,70,70)';
  bCtx.lineWidth = 2;
  for (let p = 0; p < size; p += 64) {
    aCtx.strokeRect(p, 0, 64, size);
    bCtx.strokeRect(p, 0, 64, size);
  }

  return {
    map: configureTexture(albedoC, 2, 2, true),
    roughnessMap: configureTexture(roughC, 2, 2, false),
    bumpMap: configureTexture(bumpC, 2, 2, false),
  };
}

function createWaterBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave =
        Math.sin((x / size) * Math.PI * 8 + Math.cos((y / size) * Math.PI * 6)) *
          0.5 +
        Math.sin((y / size) * Math.PI * 10) * 0.5;
      const v = Math.max(0, Math.min(255, Math.round(128 + wave * 60)));
      const idx = (y * size + x) * 4;
      img.data[idx] = v;
      img.data[idx + 1] = v;
      img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(c, 6, 6, false);
}

interface FacadePalette {
  wall: string;
  trim: string;
  windowTop: string;
  windowBottom: string;
  mullion: string;
}

const FACADE_PALETTES: FacadePalette[] = [
  {
    wall: '#b8533c',
    trim: '#8f3c2a',
    windowTop: '#162c46',
    windowBottom: '#3b73a8',
    mullion: '#e2e8f0',
  },
  {
    wall: '#dfd2bc',
    trim: '#c2b093',
    windowTop: '#1e3a5f',
    windowBottom: '#4b86b4',
    mullion: '#f8fafc',
  },
  {
    wall: '#cbd5e1',
    trim: '#94a3b8',
    windowTop: '#102a43',
    windowBottom: '#38bdf8',
    mullion: '#64748b',
  },
  {
    wall: '#c96f4b',
    trim: '#9a4d30',
    windowTop: '#1e293b',
    windowBottom: '#3b6488',
    mullion: '#e2e8f0',
  },
  {
    wall: '#b0bac5',
    trim: '#8592a1',
    windowTop: '#0f2942',
    windowBottom: '#2d6291',
    mullion: '#e2e8f0',
  },
];

function createFacadeMaps(
  palette: FacadePalette,
  seed: number
): PbrMaterialMaps {
  const width = 256;
  const height = 256;
  const [albedoC, aCtx] = makeCanvas(width, height);
  const [roughC, rCtx] = makeCanvas(width, height);
  const [metalC, mCtx] = makeCanvas(width, height);
  const [bumpC, bCtx] = makeCanvas(width, height);
  const [emissiveC, eCtx] = makeCanvas(width, height);
  const rand = seededRand(seed);

  // Masonry / Stucco base (matte, non-metal, non-emissive, raised relief)
  aCtx.fillStyle = palette.wall;
  aCtx.fillRect(0, 0, width, height);
  rCtx.fillStyle = 'rgb(224,224,224)'; // ~0.88 roughness for brick/stone
  rCtx.fillRect(0, 0, width, height);
  mCtx.fillStyle = 'rgb(0,0,0)'; // Dielectric wall
  mCtx.fillRect(0, 0, width, height);
  bCtx.fillStyle = 'rgb(185,185,185)'; // Outer wall plane
  bCtx.fillRect(0, 0, width, height);
  eCtx.fillStyle = 'rgb(0,0,0)'; // Non-emissive walls
  eCtx.fillRect(0, 0, width, height);

  // Subtle stucco/brick micro-relief
  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * width);
    const y = Math.floor(rand() * height);
    aCtx.fillStyle =
      rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    aCtx.fillRect(x, y, 2, 2);

    const bv = 165 + Math.floor(rand() * 45);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  const rows = 4;
  const cols = 4;
  const cellW = width / cols;
  const cellH = height / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    // Spandrel concrete band
    aCtx.fillStyle = palette.trim;
    aCtx.fillRect(0, y0, width, 7);
    bCtx.fillStyle = 'rgb(215,215,215)';
    bCtx.fillRect(0, y0, width, 7);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      const wx = x0 + 9;
      const wy = y0 + 14;
      const ww = cellW - 18;
      const wh = cellH - 22;

      // Window recess frame
      aCtx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      aCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      bCtx.fillStyle = 'rgb(75,75,75)'; // Deep window recess in bump map
      bCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Glossy Glass Pane (roughness ~ 0.08, subtle metallic reflection ~ 0.25)
      const grad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, palette.windowTop);
      grad.addColorStop(1, palette.windowBottom);
      aCtx.fillStyle = grad;
      aCtx.fillRect(wx, wy, ww, wh);

      rCtx.fillStyle = 'rgb(22,22,22)'; // Very glossy glass!
      rCtx.fillRect(wx, wy, ww, wh);
      mCtx.fillStyle = 'rgb(64,64,64)'; // Tinted reflective coating
      mCtx.fillRect(wx, wy, ww, wh);
      bCtx.fillStyle = 'rgb(95,95,95)';
      bCtx.fillRect(wx, wy, ww, wh);

      const litRoll = rand();
      if (litRoll > 0.56) {
        const isWarm = litRoll > 0.72;
        aCtx.fillStyle = isWarm
          ? 'rgba(253, 224, 71, 0.25)'
          : 'rgba(186, 230, 253, 0.22)';
        aCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Selective window emissive glow
        eCtx.fillStyle = isWarm ? '#fbbf24' : '#7dd3fc';
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      } else if (litRoll > 0.42) {
        // Dim interior glow
        eCtx.fillStyle = '#334155';
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }

      // Brushed Aluminum Mullions (roughness ~ 0.28, metalness ~ 0.82)
      aCtx.fillStyle = palette.mullion;
      aCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      aCtx.fillRect(wx, wy + wh * 0.52, ww, 1.5);

      rCtx.fillStyle = 'rgb(72,72,72)';
      rCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      rCtx.fillRect(wx, wy + wh * 0.52, ww, 1.5);

      mCtx.fillStyle = 'rgb(210,210,210)';
      mCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      mCtx.fillRect(wx, wy + wh * 0.52, ww, 1.5);

      bCtx.fillStyle = 'rgb(145,145,145)';
      bCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      bCtx.fillRect(wx, wy + wh * 0.52, ww, 1.5);
    }
  }

  return {
    map: configureTexture(albedoC, 1, 1, true),
    roughnessMap: configureTexture(roughC, 1, 1, false),
    metalnessMap: configureTexture(metalC, 1, 1, false),
    bumpMap: configureTexture(bumpC, 1, 1, false),
    emissiveMap: configureTexture(emissiveC, 1, 1, true),
  };
}

export function createCampusTextures(): CampusTextures {
  return {
    asphalt: createAsphaltMaps(),
    walkway: createWalkwayMaps(),
    grass: createGrassMaps(),
    sportsTurf: createSportsTurfMaps(),
    sportsCourt: createSportsCourtMaps(),
    parking: createParkingMaps(),
    roof: createRoofMaps(),
    waterBump: createWaterBumpTexture(),
    facades: FACADE_PALETTES.map((palette, i) =>
      createFacadeMaps(palette, 900 + i * 73)
    ),
  };
}
