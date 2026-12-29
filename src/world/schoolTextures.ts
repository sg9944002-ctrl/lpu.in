import * as THREE from 'three';
import type { SchoolTheme } from '../types/interior';

export interface SchoolTextureSet {
  floorTile: THREE.CanvasTexture;
  interiorWall: THREE.CanvasTexture;
  woodDesk: THREE.CanvasTexture;
  monitors: Record<SchoolTheme, THREE.CanvasTexture>;
  projectors: Record<SchoolTheme, THREE.CanvasTexture>;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D context');
  return [c, ctx];
}

function toTex(c: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTileFloorTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#e2dcd0';
  ctx.fillRect(0, 0, 256, 256);
  const tile = 64;
  for (let y = 0; y < 256; y += tile) {
    for (let x = 0; x < 256; x += tile) {
      const shade = (x / tile + y / tile) % 2 === 0 ? '#ebe6dc' : '#ddd6c8';
      ctx.fillStyle = shade;
      ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
    }
  }
  return toTex(c, 4, 4);
}

function createInteriorWallTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#f1efe9';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#d6d0c4';
  ctx.fillRect(0, 114, 128, 14);
  return toTex(c, 2, 1);
}

function createWoodTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#a47148';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(70, 40, 15, 0.14)';
  for (let y = 0; y < 128; y += 8) {
    ctx.fillRect(0, y, 128, 2);
  }
  return toTex(c, 1, 1);
}

function createMonitorTexture(theme: SchoolTheme): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 160);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, 256, 160);

  // Top window bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 18);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(8, 6, 6, 6);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(18, 6, 6, 6);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(28, 6, 6, 6);

  if (theme === 'cse') {
    // Live Code IDE & AI Terminal
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('model_train.py — LPU CSE Lab', 42, 13);
    const lines = [
      ['#22d3ee', 'import torch, three'],
      ['#a78bfa', 'def train_campus_ai(epochs=50):'],
      ['#4ade80', '  loss = 0.0142 | acc: 98.4%'],
      ['#fbbf24', '  for layer in net.blocks:'],
      ['#e2e8f0', '    out = layer.forward(x)'],
      ['#38bdf8', '  return out.cpu()'],
      ['#4ade80', '[OK] GPU Cluster Active'],
    ];
    lines.forEach(([col, txt], i) => {
      ctx.fillStyle = col;
      ctx.font = '10px monospace';
      ctx.fillText(txt, 10, 36 + i * 17);
    });
  } else if (theme === 'management') {
    // Financial Candlestick & KPI Dashboard
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('NIFTY 50 & Business Analytics', 42, 13);
    const bars = [35, 52, 44, 68, 82, 74, 95, 88, 104];
    bars.forEach((h, i) => {
      ctx.fillStyle = i % 3 === 1 ? '#ef4444' : '#22c55e';
      ctx.fillRect(16 + i * 24, 140 - h, 14, h);
    });
  } else if (theme === 'pharmacy') {
    // Spectroscopy & Molecular Readout
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('HPLC Bio-Assay Monitor', 42, 13);
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 10; x < 246; x += 4) {
      const peak =
        Math.exp(-Math.pow((x - 95) / 14, 2)) * 70 +
        Math.exp(-Math.pow((x - 175) / 18, 2)) * 52;
      const y = 132 - peak - Math.sin(x * 0.2) * 3;
      if (x === 10) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    // Engineering CAD Wireframe
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('AutoCAD 3D Structural Truss', 42, 13);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 34, 208, 108);
    ctx.beginPath();
    ctx.moveTo(24, 142);
    ctx.lineTo(128, 44);
    ctx.lineTo(232, 142);
    ctx.moveTo(76, 93);
    ctx.lineTo(180, 93);
    ctx.stroke();
  }

  return toTex(c, 1, 1);
}

function createProjectorTexture(theme: SchoolTheme): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 256);

  // Header bar
  const headerColors: Record<SchoolTheme, string> = {
    cse: '#1d4ed8',
    management: '#b45309',
    pharmacy: '#047857',
    engineering: '#334155',
  };
  ctx.fillStyle = headerColors[theme];
  ctx.fillRect(0, 0, 512, 46);

  const titles: Record<SchoolTheme, string> = {
    cse: 'School of Computer Science — Deep Learning & OS',
    management: 'Mittals School of Business — Global Market Strategy',
    pharmacy: 'School of Pharmaceutical Sciences — Drug Synthesis',
    engineering: 'School of Engineering & Design — Structural Mechanics',
  };

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(titles[theme], 18, 29);

  // Diagram content
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 15px sans-serif';
  if (theme === 'cse') {
    ctx.fillText('1. Neural Network Forward Pass & Backpropagation', 22, 82);
    ctx.fillText('2. Distributed Campus Cloud Architecture', 22, 112);
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(110 + i * 130, 182, 24, 0, Math.PI * 2);
      ctx.stroke();
      if (i < 2) {
        ctx.beginPath();
        ctx.moveTo(134 + i * 130, 182);
        ctx.lineTo(216 + i * 130, 182);
        ctx.stroke();
      }
    }
  } else if (theme === 'management') {
    ctx.fillText('Quarterly Revenue vs ROI Growth Projection', 22, 82);
    [60, 95, 120, 148].forEach((val, idx) => {
      ctx.fillStyle = '#d97706';
      ctx.fillRect(46 + idx * 96, 230 - val, 52, val);
    });
  } else if (theme === 'pharmacy') {
    ctx.fillText('Active Pharmaceutical Ingredient (API) Ring Structure', 22, 82);
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const x = 160 + Math.cos(ang) * 44;
      const y = 175 + Math.sin(ang) * 44;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#065f46';
    ctx.fillText('C6H5-NH-CO-CH3  |  Purity: 99.6%', 240, 180);
  } else {
    ctx.fillText('Cantilever Load & CAD Finite Element Mesh', 22, 82);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    for (let x = 40; x <= 440; x += 50) {
      ctx.strokeRect(x, 125, 50, 75);
      ctx.beginPath();
      ctx.moveTo(x, 125);
      ctx.lineTo(x + 50, 200);
      ctx.stroke();
    }
  }

  return toTex(c, 1, 1);
}

export function createSignBannerTexture(
  title: string,
  subtitle: string,
  accentColor: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, 16, 128);
  ctx.fillRect(0, 118, 512, 10);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(title, 34, 56);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(subtitle, 34, 94);

  return toTex(c, 1, 1);
}

export function createSchoolTextures(): SchoolTextureSet {
  return {
    floorTile: createTileFloorTexture(),
    interiorWall: createInteriorWallTexture(),
    woodDesk: createWoodTexture(),
    monitors: {
      cse: createMonitorTexture('cse'),
      management: createMonitorTexture('management'),
      pharmacy: createMonitorTexture('pharmacy'),
      engineering: createMonitorTexture('engineering'),
    },
    projectors: {
      cse: createProjectorTexture('cse'),
      management: createProjectorTexture('management'),
      pharmacy: createProjectorTexture('pharmacy'),
      engineering: createProjectorTexture('engineering'),
    },
  };
}
