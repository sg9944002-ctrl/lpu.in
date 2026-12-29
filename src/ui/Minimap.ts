import type { CampusWorldData, Vec2 } from '../types/campus';

export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cacheCanvas: HTMLCanvasElement;
  private cacheSpanX: number;
  private cacheSpanZ: number;
  private cacheMinX: number;
  private cacheMinZ: number;

  private readonly viewRadiusMeters = 190;

  constructor(canvas: HTMLCanvasElement, worldData: CampusWorldData) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to acquire minimap 2D context');
    this.ctx = ctx;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displaySize = 202;
    this.canvas.width = displaySize * dpr;
    this.canvas.height = displaySize * dpr;

    const pad = 120;
    this.cacheMinX = worldData.bounds.minX - pad;
    this.cacheMinZ = worldData.bounds.minZ - pad;
    this.cacheSpanX = worldData.bounds.maxX + pad - this.cacheMinX;
    this.cacheSpanZ = worldData.bounds.maxZ + pad - this.cacheMinZ;

    this.cacheCanvas = document.createElement('canvas');
    const cacheSize = 1800;
    this.cacheCanvas.width = cacheSize;
    this.cacheCanvas.height = cacheSize;

    this.renderStaticCache(worldData);
  }

  private toCacheX(x: number): number {
    return ((x - this.cacheMinX) / this.cacheSpanX) * this.cacheCanvas.width;
  }

  private toCacheY(z: number): number {
    return ((z - this.cacheMinZ) / this.cacheSpanZ) * this.cacheCanvas.height;
  }

  private drawPolygon(
    c: CanvasRenderingContext2D,
    poly: Vec2[],
    holes: Vec2[][] = []
  ): void {
    if (poly.length < 3) return;
    c.beginPath();
    c.moveTo(this.toCacheX(poly[0].x), this.toCacheY(poly[0].z));
    for (let i = 1; i < poly.length; i++) {
      c.lineTo(this.toCacheX(poly[i].x), this.toCacheY(poly[i].z));
    }
    c.closePath();

    for (const hole of holes) {
      if (hole.length < 3) continue;
      c.moveTo(this.toCacheX(hole[0].x), this.toCacheY(hole[0].z));
      for (let i = 1; i < hole.length; i++) {
        c.lineTo(this.toCacheX(hole[i].x), this.toCacheY(hole[i].z));
      }
      c.closePath();
    }
  }

  private renderStaticCache(worldData: CampusWorldData): void {
    const c = this.cacheCanvas.getContext('2d');
    if (!c) return;

    const w = this.cacheCanvas.width;
    const h = this.cacheCanvas.height;
    const pxPerMeter = w / this.cacheSpanX;

    // Background
    c.fillStyle = '#141e2b';
    c.fillRect(0, 0, w, h);

    // Areas: green, water, parking, sports
    for (const area of worldData.minimapAreas) {
      this.drawPolygon(c, area.polygon);
      if (area.kind === 'green') c.fillStyle = 'rgba(74, 124, 68, 0.55)';
      else if (area.kind === 'water') c.fillStyle = 'rgba(42, 133, 184, 0.75)';
      else if (area.kind === 'parking') c.fillStyle = 'rgba(71, 85, 105, 0.6)';
      else c.fillStyle = 'rgba(34, 139, 94, 0.65)';
      c.fill('evenodd');
    }

    // Roads & Walkways
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const path of worldData.minimapPaths) {
      if (path.points.length < 2) continue;
      c.beginPath();
      c.moveTo(
        this.toCacheX(path.points[0].x),
        this.toCacheY(path.points[0].z)
      );
      for (let i = 1; i < path.points.length; i++) {
        c.lineTo(
          this.toCacheX(path.points[i].x),
          this.toCacheY(path.points[i].z)
        );
      }
      c.strokeStyle = path.kind === 'road' ? '#64748b' : '#94a3b8';
      c.lineWidth = Math.max(1.5, path.width * pxPerMeter);
      c.stroke();
    }

    // Buildings
    for (const b of worldData.minimapBuildings) {
      this.drawPolygon(c, b.polygon, b.holes);
      c.fillStyle = '#d4a373';
      c.fill('evenodd');
      c.strokeStyle = '#f8fafc';
      c.lineWidth = 0.8;
      c.stroke();
    }
  }

  public update(playerX: number, playerZ: number, headingRadians: number): void {
    const c = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    c.clearRect(0, 0, w, h);
    c.fillStyle = '#141e2b';
    c.fillRect(0, 0, w, h);

    // Slice of cacheCanvas centered on player
    const cx = this.toCacheX(playerX);
    const cy = this.toCacheY(playerZ);
    const halfSpanPxX = (this.viewRadiusMeters / this.cacheSpanX) * this.cacheCanvas.width;
    const halfSpanPxY = (this.viewRadiusMeters / this.cacheSpanZ) * this.cacheCanvas.height;

    c.drawImage(
      this.cacheCanvas,
      cx - halfSpanPxX,
      cy - halfSpanPxY,
      halfSpanPxX * 2,
      halfSpanPxY * 2,
      0,
      0,
      w,
      h
    );

    // Subtle radar rings
    c.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.25, 0, Math.PI * 2);
    c.arc(w / 2, h / 2, w * 0.44, 0, Math.PI * 2);
    c.stroke();

    // North badge
    c.fillStyle = 'rgba(15, 23, 42, 0.78)';
    c.fillRect(w / 2 - 11, 4, 22, 16);
    c.fillStyle = '#f59e0b';
    c.font = `bold ${Math.round(w * 0.055)}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('N', w / 2, 12);

    // Player heading chevron at center
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(headingRadians);

    // View cone
    const coneGrad = c.createRadialGradient(0, 0, 2, 0, 0, w * 0.19);
    coneGrad.addColorStop(0, 'rgba(245, 158, 11, 0.42)');
    coneGrad.addColorStop(1, 'rgba(245, 158, 11, 0.0)');
    c.fillStyle = coneGrad;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, w * 0.19, -Math.PI * 0.68, -Math.PI * 0.32);
    c.closePath();
    c.fill();

    // Arrowhead
    const r = Math.max(7, w * 0.038);
    c.beginPath();
    c.moveTo(0, -r * 1.25);
    c.lineTo(r * 0.85, r * 0.9);
    c.lineTo(0, r * 0.42);
    c.lineTo(-r * 0.85, r * 0.9);
    c.closePath();
    c.fillStyle = '#f59e0b';
    c.fill();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.6;
    c.stroke();

    c.restore();
  }
}
