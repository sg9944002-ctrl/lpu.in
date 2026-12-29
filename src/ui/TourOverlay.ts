import * as THREE from 'three';
import type { CampusLandmark } from '../world/landmarks';

interface PinEntry {
  landmark: CampusLandmark;
  el: HTMLButtonElement;
  worldPos: THREE.Vector3;
}

export class TourOverlay {
  private container: HTMLElement;
  private pins: PinEntry[] = [];
  private projVec = new THREE.Vector3();
  private camDir = new THREE.Vector3();
  private toPin = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    landmarks: CampusLandmark[],
    onSelect: (landmark: CampusLandmark) => void
  ) {
    this.container = container;

    for (const lm of landmarks) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotspot-pin';
      btn.innerHTML = `
        <span class="hotspot-label">${lm.name}</span>
        <span class="hotspot-dot"><span class="hotspot-inner"></span></span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(lm);
      });
      this.container.appendChild(btn);

      this.pins.push({
        landmark: lm,
        el: btn,
        worldPos: new THREE.Vector3(lm.pinPos.x, lm.pinHeight, lm.pinPos.z),
      });
    }
  }

  public setActiveLandmark(id: string): void {
    for (const p of this.pins) {
      p.el.classList.toggle('active', p.landmark.id === id);
    }
  }

  public update(
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ): void {
    camera.getWorldDirection(this.camDir);

    for (const p of this.pins) {
      this.toPin.copy(p.worldPos).sub(camera.position);
      const dist = this.toPin.length();

      // Hide pins behind camera or beyond horizon
      if (this.toPin.dot(this.camDir) <= 0 || dist > 1350 || dist < 10) {
        p.el.style.display = 'none';
        continue;
      }

      this.projVec.copy(p.worldPos).project(camera);
      if (this.projVec.z < -1 || this.projVec.z > 1) {
        p.el.style.display = 'none';
        continue;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * width;
      const sy = (-this.projVec.y * 0.5 + 0.5) * height;

      if (sx < -80 || sx > width + 80 || sy < -40 || sy > height + 40) {
        p.el.style.display = 'none';
        continue;
      }

      p.el.style.display = 'flex';
      p.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      const opacity = dist > 900 ? Math.max(0.25, 1 - (dist - 900) / 450) : 1;
      p.el.style.opacity = opacity.toFixed(2);
    }
  }
}
