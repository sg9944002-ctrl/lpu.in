import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BuildingCollider, CameraMode, Vec2 } from '../types/campus';
import type { InteriorWorldSystem } from '../types/interior';
import {
  findExteriorWallContact,
  findWebAnchor,
  resolvePlayerCollisions,
  type WallClimbContact,
} from '../world/collision';
import {
  findInteriorWallContact,
  resolveVerticalSupport,
  resolveWallBoxCollisions,
} from '../world/interiorPhysics';

export type SpiderPowerState = 'ground' | 'air' | 'climbing' | 'webbing';

export interface PlayerControllerOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  scene: THREE.Scene;
  colliders: BuildingCollider[];
  interiorSystem?: InteriorWorldSystem;
  spawnPoint: Vec2;
  worldBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  onModeChange?: (mode: CameraMode) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onInteract?: () => void;
  onPowerNotice?: (msg: string) => void;
}

export class PlayerController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private colliders: BuildingCollider[];
  private interiorSystem?: InteriorWorldSystem;
  private worldBounds: PlayerControllerOptions['worldBounds'];
  private onModeChange?: (mode: CameraMode) => void;
  private onPointerLockChange?: (locked: boolean) => void;
  private onInteract?: () => void;
  private onPowerNotice?: (msg: string) => void;

  public position = new THREE.Vector3();
  /** Yaw in radians: 0 looks toward -Z (North), positive rotates left (CCW) */
  public yaw = 0;
  public pitch = -0.22;

  private mode: CameraMode = 'third-person';
  private lastWalkMode: 'third-person' | 'first-person' = 'third-person';

  private keys = new Set<string>();
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private isPointerLocked = false;

  private thirdPersonDist = 8.5;
  private walkAnimTime = 0;

  // Spider-Man vertical & superpower physics
  private vy = 0;
  private isGrounded = true;
  private jumpsUsed = 0;
  private flipAngle = 0;
  private isFlipping = false;
  private isClimbing = false;
  private activeWallContact: WallClimbContact | null = null;
  private climbCooldown = 0;

  // Web-Zip state
  private webActive = false;
  private webTimer = 0;
  private webAnchor = new THREE.Vector3();
  private webLine: THREE.Line;

  private avatar: THREE.Group;
  private bodyTilt: THREE.Group;
  private leftLeg: THREE.Mesh;
  private rightLeg: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Mesh;
  private orbitControls: OrbitControls;

  private readonly playerRadius = 0.65;
  private readonly walkSpeed = 9.5;
  private readonly sprintSpeed = 24.0;
  private readonly climbSpeed = 12.5;
  private readonly climbSprintSpeed = 20.0;
  private readonly gravity = -28.0;
  private readonly jumpVelocity = 20.5;
  private readonly doubleJumpVelocity = 19.5;

  constructor(opts: PlayerControllerOptions) {
    this.camera = opts.camera;
    this.domElement = opts.domElement;
    this.colliders = opts.colliders;
    this.interiorSystem = opts.interiorSystem;
    this.worldBounds = opts.worldBounds;
    this.onModeChange = opts.onModeChange;
    this.onPointerLockChange = opts.onPointerLockChange;
    this.onInteract = opts.onInteract;
    this.onPowerNotice = opts.onPowerNotice;

    this.position.set(opts.spawnPoint.x, 0, opts.spawnPoint.z);

    // Build Spider-Man Suit 3D Avatar
    this.avatar = new THREE.Group();
    this.avatar.name = 'SpiderManPlayerAvatar';
    this.bodyTilt = new THREE.Group();
    this.avatar.add(this.bodyTilt);

    const spiderRed = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.42,
      metalness: 0.12,
    });
    const spiderBlue = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.48,
      metalness: 0.15,
    });
    const spiderDark = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.5,
    });
    const eyeWhite = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.65,
    });

    const legGeo = new THREE.CapsuleGeometry(0.115, 0.46, 4, 8);
    this.leftLeg = new THREE.Mesh(legGeo, spiderBlue);
    this.leftLeg.position.set(-0.14, 0.36, 0);
    this.leftLeg.castShadow = true;

    this.rightLeg = new THREE.Mesh(legGeo, spiderBlue);
    this.rightLeg.position.set(0.14, 0.36, 0);
    this.rightLeg.castShadow = true;

    const bootGeo = new THREE.BoxGeometry(0.21, 0.22, 0.27);
    const bootL = new THREE.Mesh(bootGeo, spiderRed);
    bootL.position.set(0, -0.22, -0.04);
    this.leftLeg.add(bootL);
    const bootR = new THREE.Mesh(bootGeo, spiderRed);
    bootR.position.set(0, -0.22, -0.04);
    this.rightLeg.add(bootR);

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.24, 0.5, 6, 12),
      spiderRed
    );
    torso.position.set(0, 1.04, 0);
    torso.castShadow = true;

    // Spider emblem on chest and back
    const chestSpider = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      spiderDark
    );
    chestSpider.scale.set(1, 1.35, 0.4);
    chestSpider.position.set(0, 1.1, -0.22);

    const backSpider = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      spiderDark
    );
    backSpider.scale.set(1.1, 1.35, 0.4);
    backSpider.position.set(0, 1.08, 0.22);

    // Arms + Web-shooter cuffs
    const armGeo = new THREE.CapsuleGeometry(0.08, 0.43, 4, 8);
    this.leftArm = new THREE.Mesh(armGeo, spiderBlue);
    this.leftArm.position.set(-0.33, 1.06, 0);
    this.leftArm.castShadow = true;

    this.rightArm = new THREE.Mesh(armGeo, spiderBlue);
    this.rightArm.position.set(0.33, 1.06, 0);
    this.rightArm.castShadow = true;

    const gloveGeo = new THREE.SphereGeometry(0.09, 8, 8);
    const gloveL = new THREE.Mesh(gloveGeo, spiderRed);
    gloveL.position.set(0, -0.25, 0);
    this.leftArm.add(gloveL);
    const gloveR = new THREE.Mesh(gloveGeo, spiderRed);
    gloveR.position.set(0, -0.25, 0);
    this.rightArm.add(gloveR);

    // Spider-Man Masked Head + White Lenses
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 16, 12),
      spiderRed
    );
    head.position.set(0, 1.6, 0);
    head.castShadow = true;

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.055, 0.04),
        eyeWhite
      );
      eye.position.set(sx * 0.08, 1.62, -0.19);
      eye.rotation.z = sx * 0.34;
      this.bodyTilt.add(eye);
    }

    this.bodyTilt.add(
      this.leftLeg,
      this.rightLeg,
      this.leftArm,
      this.rightArm,
      torso,
      chestSpider,
      backSpider,
      head
    );
    this.avatar.position.copy(this.position);
    opts.scene.add(this.avatar);

    // 3D Web-Line mesh for Spider-Man Web-Zip
    const webGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.webLine = new THREE.Line(
      webGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    this.webLine.visible = false;
    opts.scene.add(this.webLine);

    // OrbitControls for 'M' overview mode
    this.orbitControls = new OrbitControls(this.camera, this.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.maxPolarAngle = Math.PI * 0.48;
    this.orbitControls.minDistance = 15;
    this.orbitControls.maxDistance = 1600;
    this.orbitControls.enabled = false;

    this.bindEvents();
    this.syncCameraImmediate();
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public getPowerState(): SpiderPowerState {
    if (this.webActive) return 'webbing';
    if (this.isClimbing) return 'climbing';
    if (!this.isGrounded) return 'air';
    return 'ground';
  }

  public getHeadingRadians(): number {
    return -this.yaw;
  }

  public setMode(nextMode: CameraMode): void {
    if (this.mode === nextMode) return;

    if (this.mode !== 'orbit') {
      this.lastWalkMode = this.mode;
    }

    this.mode = nextMode;

    if (nextMode === 'orbit') {
      if (document.pointerLockElement === this.domElement) {
        document.exitPointerLock?.();
      }
      this.avatar.visible = true;
      this.orbitControls.enabled = true;
      this.orbitControls.target.set(
        this.position.x,
        this.position.y + 4,
        this.position.z
      );
      this.camera.position.set(
        this.position.x + 160,
        this.position.y + 220,
        this.position.z + 180
      );
      this.orbitControls.update();
    } else {
      this.orbitControls.enabled = false;
      this.avatar.visible = nextMode === 'third-person';
      if (nextMode === 'first-person') {
        this.pitch = Math.max(-0.6, Math.min(0.6, this.pitch));
      } else {
        this.pitch = -0.24;
      }
      this.syncCameraImmediate();
    }

    this.onModeChange?.(nextMode);
  }

  public toggleOrbitMode(): void {
    if (this.mode === 'orbit') {
      this.setMode(this.lastWalkMode);
    } else {
      this.setMode('orbit');
    }
  }

  public toggleViewMode(): void {
    if (this.mode === 'orbit') {
      this.setMode(
        this.lastWalkMode === 'third-person' ? 'first-person' : 'third-person'
      );
    } else if (this.mode === 'third-person') {
      this.setMode('first-person');
    } else {
      this.setMode('third-person');
    }
  }

  public requestPointerLock(): void {
    if (this.mode === 'orbit') {
      this.setMode(this.lastWalkMode);
    }
    try {
      this.domElement.requestPointerLock?.();
    } catch {
      // Ignore if pointer lock is unavailable
    }
  }

  public zoomBy(delta: number): void {
    if (this.mode === 'orbit') {
      const offset = this.camera.position.clone().sub(this.orbitControls.target);
      const len = offset.length();
      const nextLen = Math.max(20, Math.min(1400, len + delta * 35));
      offset.setLength(nextLen);
      this.camera.position.copy(this.orbitControls.target).add(offset);
      this.orbitControls.update();
    } else if (this.mode === 'third-person') {
      this.thirdPersonDist = Math.max(
        3.5,
        Math.min(24, this.thirdPersonDist + delta * 1.6)
      );
    }
  }

  public teleportTo(
    walkPos: Vec2,
    yaw: number,
    mode: CameraMode,
    orbitTarget?: Vec2,
    orbitOffset?: { x: number; y: number; z: number }
  ): void {
    const resolved = resolvePlayerCollisions(
      walkPos,
      this.playerRadius,
      this.colliders,
      0
    );
    this.position.set(resolved.x, 0, resolved.z);
    this.vy = 0;
    this.isGrounded = true;
    this.isClimbing = false;
    this.webActive = false;
    this.webLine.visible = false;
    this.yaw = yaw;
    this.pitch = mode === 'first-person' ? 0 : -0.22;
    this.avatar.position.copy(this.position);
    this.avatar.rotation.y = yaw;

    if (mode === 'orbit') {
      this.setMode('orbit');
      const target = orbitTarget ?? resolved;
      const off = orbitOffset ?? { x: 130, y: 120, z: 140 };
      this.orbitControls.target.set(target.x, 8, target.z);
      this.camera.position.set(target.x + off.x, off.y, target.z + off.z);
      this.orbitControls.update();
    } else {
      this.setMode(mode);
      this.syncCameraImmediate();
    }
  }

  public triggerSuperJump(): void {
    if (this.mode === 'orbit') return;
    if (this.isClimbing && this.activeWallContact) {
      // Wall-jump upward & slightly away from wall
      this.isClimbing = false;
      this.climbCooldown = 0.28;
      this.vy = this.jumpVelocity;
      this.position.x += this.activeWallContact.nx * 0.85;
      this.position.z += this.activeWallContact.nz * 0.85;
      this.isGrounded = false;
      this.jumpsUsed = 1;
      this.isFlipping = true;
      this.flipAngle = 0;
      this.onPowerNotice?.('Wall Leap!');
      return;
    }

    if (this.isGrounded) {
      this.vy = this.jumpVelocity;
      this.isGrounded = false;
      this.jumpsUsed = 1;
      this.onPowerNotice?.('Super Jump!');
    } else if (this.jumpsUsed < 2) {
      this.vy = this.doubleJumpVelocity;
      this.jumpsUsed = 2;
      this.isFlipping = true;
      this.flipAngle = 0;
      this.onPowerNotice?.('Spider Flip (Double Jump)!');
    }
  }

  public triggerWebZip(): void {
    if (this.mode === 'orbit') return;
    const lookDir = new THREE.Vector3();
    this.camera.getWorldDirection(lookDir);

    const extraZones =
      this.interiorSystem?.buildingZones.map((z) => ({
        name: z.name,
        minX: z.minX,
        maxX: z.maxX,
        minZ: z.minZ,
        maxZ: z.maxZ,
        roofY: z.roofY,
      })) ?? [];

    const anchor = findWebAnchor(
      this.position.x,
      this.position.y + 1.5,
      this.position.z,
      lookDir.x,
      Math.max(0.1, lookDir.y + 0.15),
      lookDir.z,
      this.colliders,
      extraZones
    );

    if (anchor) {
      this.webAnchor.set(anchor.x, anchor.y, anchor.z);
      this.webActive = true;
      this.webTimer = 0.48;
      this.isClimbing = false;
      this.isGrounded = false;
      this.jumpsUsed = 1;
      this.onPowerNotice?.(`Web-Zip → ${anchor.label}`);
    } else {
      // Forward web-boost sling
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      this.webAnchor.set(
        this.position.x + fwdX * 32,
        this.position.y + 14,
        this.position.z + fwdZ * 32
      );
      this.webActive = true;
      this.webTimer = 0.34;
      this.isClimbing = false;
      this.isGrounded = false;
      this.jumpsUsed = 1;
      this.onPowerNotice?.('Web Sling Boost!');
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.domElement.addEventListener('mousedown', this.handleMouseDown);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.domElement.addEventListener('wheel', this.handleWheel, {
      passive: true,
    });
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.domElement.removeEventListener('mousedown', this.handleMouseDown);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    document.removeEventListener(
      'pointerlockchange',
      this.handlePointerLockChange
    );
    this.orbitControls.dispose();
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keys.add(code);

    if (code === 'Space') {
      e.preventDefault();
    }

    if (e.repeat) return;
    if (code === 'KeyM') {
      this.toggleOrbitMode();
    } else if (code === 'KeyV') {
      this.toggleViewMode();
    } else if (code === 'KeyE') {
      this.onInteract?.();
    } else if (code === 'Space') {
      this.triggerSuperJump();
    } else if (code === 'KeyQ') {
      this.triggerWebZip();
    } else if (code === 'KeyL') {
      if (document.pointerLockElement === this.domElement) {
        document.exitPointerLock?.();
      } else {
        this.requestPointerLock();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.mode === 'orbit') return;
    if (e.button === 2) {
      this.triggerWebZip();
      return;
    }
    if (e.button === 0) {
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.mode === 'orbit') return;

    let dx = 0;
    let dy = 0;

    if (this.isPointerLocked) {
      dx = e.movementX || 0;
      dy = e.movementY || 0;
    } else if (this.isDragging) {
      dx = e.clientX - this.lastMouseX;
      dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else {
      return;
    }

    const sensitivity = 0.0028;
    this.yaw -= dx * sensitivity;

    const minPitch = this.mode === 'first-person' ? -1.35 : -1.15;
    const maxPitch = this.mode === 'first-person' ? 1.35 : 0.45;
    this.pitch = Math.max(
      minPitch,
      Math.min(maxPitch, this.pitch - dy * sensitivity)
    );
  };

  private handleMouseUp = (): void => {
    this.isDragging = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.mode === 'third-person') {
      this.thirdPersonDist = Math.max(
        3.5,
        Math.min(24, this.thirdPersonDist + e.deltaY * 0.01)
      );
    }
  };

  private handlePointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    this.onPointerLockChange?.(this.isPointerLocked);
  };

  private syncCameraImmediate(): void {
    if (this.mode === 'first-person') {
      this.camera.position.set(
        this.position.x,
        this.position.y + 1.68,
        this.position.z
      );
      const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(euler);
    } else if (this.mode === 'third-person') {
      const horizDist = Math.cos(this.pitch) * this.thirdPersonDist;
      const vertDist = -Math.sin(this.pitch) * this.thirdPersonDist + 1.8;
      const camX = this.position.x + Math.sin(this.yaw) * horizDist;
      const camZ = this.position.z + Math.cos(this.yaw) * horizDist;
      const camY = Math.max(this.position.y + 1.2, this.position.y + vertDist);
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(
        this.position.x,
        this.position.y + 1.45,
        this.position.z
      );
    }
  }

  public getShadowFocusPoint(): Vec2 {
    if (this.mode === 'orbit') {
      return {
        x: this.orbitControls.target.x,
        z: this.orbitControls.target.z,
      };
    }
    return { x: this.position.x, z: this.position.z };
  }

  private findAnyWallContact(): WallClimbContact | null {
    const reach = this.playerRadius + 0.55;
    const ext = findExteriorWallContact(
      this.position.x,
      this.position.y,
      this.position.z,
      reach,
      this.colliders
    );
    if (ext) return ext;

    if (this.interiorSystem) {
      return findInteriorWallContact(
        this.position.x,
        this.position.y,
        this.position.z,
        reach,
        this.interiorSystem.wallColliders,
        this.interiorSystem.buildingZones
      );
    }
    return null;
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    if (this.climbCooldown > 0) {
      this.climbCooldown = Math.max(0, this.climbCooldown - clampedDt);
    }

    if (this.mode === 'orbit') {
      this.webLine.visible = false;
      this.orbitControls.update();
      return;
    }

    let forward = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    const isSprinting =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const isMoving = forward !== 0 || strafe !== 0;

    // 1. Web-Zip Flight Physics
    if (this.webActive) {
      this.webTimer -= clampedDt;
      const toTarget = this.webAnchor.clone().sub(this.position);
      const dist = toTarget.length();

      if (this.webTimer <= 0 || dist < 3.0) {
        this.webActive = false;
        this.webLine.visible = false;
        this.vy = Math.max(this.vy, 9.5);
      } else {
        toTarget.normalize();
        const zipSpeed = 52.0;
        const nextX = this.position.x + toTarget.x * zipSpeed * clampedDt;
        const nextZ = this.position.z + toTarget.z * zipSpeed * clampedDt;
        const resolved = resolvePlayerCollisions(
          { x: nextX, z: nextZ },
          this.playerRadius,
          this.colliders,
          this.position.y
        );
        this.position.x = resolved.x;
        this.position.z = resolved.z;
        this.position.y += toTarget.y * zipSpeed * clampedDt;
        this.vy = 6.0;

        this.avatar.rotation.y = Math.atan2(-toTarget.x, -toTarget.z);
        this.bodyTilt.rotation.x = -0.55;
        this.rightArm.rotation.x = -2.45;
        this.leftArm.rotation.x = 0.4;

        this.webLine.visible = true;
        this.webLine.geometry.setFromPoints([
          new THREE.Vector3(
            this.position.x,
            this.position.y + 1.4,
            this.position.z
          ),
          this.webAnchor,
        ]);
      }
    } else {
      this.webLine.visible = false;

      // 2. Check Wall-Climb Engagement (touching a building wall while pressing forward)
      const wallContact =
        this.climbCooldown <= 0 ? this.findAnyWallContact() : null;

      if (wallContact && forward > 0) {
        if (!this.isClimbing) {
          this.isClimbing = true;
          this.vy = 0;
          this.isGrounded = false;
          this.jumpsUsed = 0;
          this.onPowerNotice?.(`Wall-Climbing: ${wallContact.buildingName}`);
        }
        this.activeWallContact = wallContact;
      } else if (!wallContact) {
        this.isClimbing = false;
        this.activeWallContact = null;
      }

      if (this.isClimbing && this.activeWallContact) {
        const wc = this.activeWallContact;
        const cSpeed = isSprinting ? this.climbSprintSpeed : this.climbSpeed;

        // Climb vertically with W / S, shimmy horizontally with A / D
        this.position.y += forward * cSpeed * clampedDt;

        // Tangent along wall
        const tx = -wc.nz;
        const tz = wc.nx;
        const shimmyX = this.position.x + tx * strafe * (cSpeed * 0.65) * clampedDt;
        const shimmyZ = this.position.z + tz * strafe * (cSpeed * 0.65) * clampedDt;

        const pad = 180;
        const clampedX = Math.max(
          this.worldBounds.minX - pad,
          Math.min(this.worldBounds.maxX + pad, shimmyX)
        );
        const clampedZ = Math.max(
          this.worldBounds.minZ - pad,
          Math.min(this.worldBounds.maxZ + pad, shimmyZ)
        );
        this.position.x = clampedX;
        this.position.z = clampedZ;

        // Face directly into the wall while climbing
        this.avatar.rotation.y = Math.atan2(wc.nx, wc.nz);
        this.bodyTilt.rotation.x = -0.18;

        if (isMoving) {
          this.walkAnimTime += clampedDt * (isSprinting ? 18 : 12);
          const climbSwing = Math.sin(this.walkAnimTime) * 0.75;
          this.leftArm.rotation.x = -2.1 + climbSwing;
          this.rightArm.rotation.x = -2.1 - climbSwing;
          this.leftLeg.rotation.x = -climbSwing * 0.65;
          this.rightLeg.rotation.x = climbSwing * 0.65;
        }

        // Mantle onto rooftop when reaching top edge
        if (this.position.y >= wc.topY - 0.15) {
          this.position.y = wc.topY + 0.05;
          this.position.x -= wc.nx * 1.1;
          this.position.z -= wc.nz * 1.1;
          this.isClimbing = false;
          this.activeWallContact = null;
          this.isGrounded = true;
          this.vy = 0;
          this.onPowerNotice?.('Rooftop Reached!');
        } else if (this.position.y <= 0.05 && forward < 0) {
          this.position.y = 0;
          this.isClimbing = false;
          this.activeWallContact = null;
          this.isGrounded = true;
        }
      } else {
        // 3. Standard Ground & Mid-Air Horizontal Movement
        if (isMoving) {
          const len = Math.hypot(forward, strafe);
          const nf = forward / len;
          const ns = strafe / len;
          const speed = isSprinting ? this.sprintSpeed : this.walkSpeed;

          const fwdX = -Math.sin(this.yaw);
          const fwdZ = -Math.cos(this.yaw);
          const rightX = Math.cos(this.yaw);
          const rightZ = -Math.sin(this.yaw);

          const moveX = fwdX * nf + rightX * ns;
          const moveZ = fwdZ * nf + rightZ * ns;

          const targetX = this.position.x + moveX * speed * clampedDt;
          const targetZ = this.position.z + moveZ * speed * clampedDt;

          const pad = 180;
          const clampedX = Math.max(
            this.worldBounds.minX - pad,
            Math.min(this.worldBounds.maxX + pad, targetX)
          );
          const clampedZ = Math.max(
            this.worldBounds.minZ - pad,
            Math.min(this.worldBounds.maxZ + pad, targetZ)
          );

          let resolved = resolvePlayerCollisions(
            { x: clampedX, z: clampedZ },
            this.playerRadius,
            this.colliders,
            this.position.y
          );
          if (this.interiorSystem) {
            resolved = resolveWallBoxCollisions(
              resolved,
              this.position.y,
              this.playerRadius * 0.72,
              this.interiorSystem.wallColliders
            );
          }

          this.position.x = resolved.x;
          this.position.z = resolved.z;

          const targetRot = Math.atan2(-moveX, -moveZ);
          let diff = targetRot - this.avatar.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.avatar.rotation.y += diff * Math.min(1, clampedDt * 12);

          if (this.isGrounded) {
            this.walkAnimTime += clampedDt * (isSprinting ? 15 : 10);
            const swing = Math.sin(this.walkAnimTime) * 0.55;
            this.leftLeg.rotation.x = swing;
            this.rightLeg.rotation.x = -swing;
            this.leftArm.rotation.x = -swing * 0.7;
            this.rightArm.rotation.x = swing * 0.7;
            this.bodyTilt.rotation.x = isSprinting ? -0.18 : 0;
          }
        } else if (this.isGrounded) {
          this.leftLeg.rotation.x *= 0.82;
          this.rightLeg.rotation.x *= 0.82;
          this.leftArm.rotation.x *= 0.82;
          this.rightArm.rotation.x *= 0.82;
          this.bodyTilt.rotation.x *= 0.82;
        }

        // 4. Gravity & Vertical Floor / Stair / Lift / Rooftop Support
        const support = resolveVerticalSupport(
          this.position.x,
          this.position.z,
          this.position.y,
          this.interiorSystem,
          this.colliders
        );

        if (support.activeElevator && this.vy <= 0) {
          this.position.y = support.y;
          this.vy = 0;
          this.isGrounded = true;
          this.jumpsUsed = 0;
          this.isFlipping = false;
        } else {
          this.vy += this.gravity * clampedDt;
          this.position.y += this.vy * clampedDt;

          if (this.position.y <= support.y) {
            this.position.y = support.y;
            this.vy = 0;
            this.isGrounded = true;
            this.jumpsUsed = 0;
            this.isFlipping = false;
            this.flipAngle = 0;
          } else {
            this.isGrounded = false;
          }
        }

        // Mid-air Spider-Flip animation
        if (!this.isGrounded) {
          if (this.isFlipping) {
            this.flipAngle -= clampedDt * 12.5;
            this.bodyTilt.rotation.x = this.flipAngle;
            if (this.flipAngle <= -Math.PI * 2) {
              this.isFlipping = false;
              this.flipAngle = 0;
            }
          } else {
            this.bodyTilt.rotation.x = -0.22;
          }
          this.leftLeg.rotation.x = -0.45;
          this.rightLeg.rotation.x = 0.35;
          this.leftArm.rotation.x = -1.1;
          this.rightArm.rotation.x = -1.1;
        }
      }
    }

    this.avatar.position.copy(this.position);

    if (this.mode === 'first-person') {
      const bob =
        isMoving && this.isGrounded
          ? Math.sin(this.walkAnimTime * 2) * 0.04
          : 0;
      this.camera.position.set(
        this.position.x,
        this.position.y + 1.68 + bob,
        this.position.z
      );
      const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(euler);
    } else {
      const insideBuilding =
        this.interiorSystem?.buildingZones.some(
          (bz) =>
            this.position.x >= bz.minX &&
            this.position.x <= bz.maxX &&
            this.position.z >= bz.minZ &&
            this.position.z <= bz.maxZ &&
            this.position.y < bz.roofY - 0.5
        ) ?? false;
      const activeDist = insideBuilding
        ? Math.min(this.thirdPersonDist, 4.2)
        : this.thirdPersonDist;
      const horizDist = Math.cos(this.pitch) * activeDist;
      const vertDist = -Math.sin(this.pitch) * activeDist + 1.8;
      const desiredX = this.position.x + Math.sin(this.yaw) * horizDist;
      const desiredZ = this.position.z + Math.cos(this.yaw) * horizDist;
      const desiredY = Math.max(
        this.position.y + 1.15,
        this.position.y + vertDist
      );

      const lerpAlpha = Math.min(1, clampedDt * 14);
      this.camera.position.x += (desiredX - this.camera.position.x) * lerpAlpha;
      this.camera.position.y += (desiredY - this.camera.position.y) * lerpAlpha;
      this.camera.position.z += (desiredZ - this.camera.position.z) * lerpAlpha;
      this.camera.lookAt(
        this.position.x,
        this.position.y + 1.45,
        this.position.z
      );
    }
  }
}
