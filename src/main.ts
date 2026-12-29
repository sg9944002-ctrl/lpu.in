import './styles.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { PlayerController } from './player/PlayerController';
import { createColorGradingController } from './postprocessing/ColorGradingPass';
import { createMotionBlurController } from './postprocessing/MotionBlurPass';
import { Minimap } from './ui/Minimap';
import { TourOverlay } from './ui/TourOverlay';
import type { CameraMode } from './types/campus';
import type { ElevatorUnit, LightSwitchUnit } from './types/interior';
import { buildCampusWorld, loadCampusGeoJson } from './world/campusBuilder';
import { buildCampusDetails } from './world/campusDetails';
import { findNearestBuilding } from './world/collision';
import { buildEnterableBuildings } from './world/enterableBuildings';
import {
  findNearestElevator,
  findNearestLightSwitch,
  toggleLightSwitch,
  updateInteriorSystems,
} from './world/interiorPhysics';
import { buildCampusLandmarks, type CampusLandmark } from './world/landmarks';
import { buildPlanarReflections } from './world/planarReflections';
import { buildRainSystem } from './world/rainSystem';
import { buildSuperNpcSystem } from './world/superNpcs';
import { createCampusTextures } from './world/textures';
import { buildVolumetricLightSystem } from './world/volumetricLights';

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) throw new Error('Missing #app root element');

  app.innerHTML = `
    <div id="loading-overlay" class="loading-overlay">
      <div class="spinner"></div>
      <div style="font-size: 16px; font-weight: 700;">Loading LPU 3D Campus...</div>
      <div style="font-size: 12px; color: #94a3b8;">Building enterable schools, classrooms, lifts, stairs & OSM map</div>
    </div>

    <div id="hotspot-layer" class="hotspot-layer"></div>

    <div class="hud-layer">
      <div class="top-left-card">
        <div class="brand-row">
          <span class="brand-badge">LPU 3D</span>
          <span class="brand-title">Lovely Professional University</span>
        </div>
        <div class="brand-subtitle">Transforming Education Transforming India &bull; Phagwara, Punjab</div>
        <div id="stats-row" class="stats-row"></div>
      </div>

      <div id="nearby-badge" class="nearby-badge">
        Exploring <span>Lovely Professional University</span>
      </div>

      <div class="minimap-wrapper">
        <div class="minimap-header">
          <span>CAMPUS RADAR</span>
          <span id="coords-label">0m, 0m</span>
        </div>
        <canvas id="minimap-canvas" class="minimap-canvas"></canvas>
      </div>

      <div id="crosshair" class="crosshair"></div>

      <div class="bottom-dock">
        <div id="interact-prompt" class="interact-prompt"></div>
        <div id="active-scene-title" class="active-scene-title">School of Engineering &amp; Design (Enterable)</div>
        <div id="scene-strip" class="scene-strip"></div>
        <div class="tour-bar">
          <button id="btn-prev" class="tour-btn" type="button" title="Previous Landmark">&laquo;</button>
          <button id="btn-scenes" class="tour-btn" type="button">Scenes</button>
          <span class="tour-sep"></span>
          <button id="btn-tp" class="tour-btn active" type="button">3rd Person</button>
          <button id="btn-fp" class="tour-btn" type="button">1st Person</button>
          <button id="btn-orbit" class="tour-btn" type="button">Orbit (M)</button>
          <span class="tour-sep"></span>
          <button id="btn-zoom-out" class="tour-btn" type="button">-</button>
          <button id="btn-zoom-in" class="tour-btn" type="button">+</button>
          <button id="btn-jump" class="tour-btn" type="button">Jump</button>
          <button id="btn-web" class="tour-btn" type="button">Web-Zip</button>
          <button id="btn-night" class="tour-btn" type="button">Night (N)</button>
          <button id="btn-reflect" class="tour-btn active" type="button">Reflect (R)</button>
          <button id="btn-volumetric" class="tour-btn active" type="button">Volumetric (B)</button>
          <button id="btn-rain" class="tour-btn active" type="button">Rain (T)</button>
          <button id="btn-blur" class="tour-btn active" type="button">Blur (X)</button>
          <button id="btn-grade" class="tour-btn active" type="button">Filmic (C)</button>
          <button id="btn-lock" class="tour-btn" type="button">Lock</button>
          <button id="btn-full" class="tour-btn" type="button">Full</button>
          <button id="btn-next" class="tour-btn" type="button" title="Next Landmark">&raquo;</button>
        </div>
        <div class="controls-hint">
          <span class="keycap">WASD</span>Walk / Climb Wall
          &nbsp;<span class="keycap">Space</span>Super Jump / Flip
          &nbsp;<span class="keycap">Q / R-Click</span>Web-Zip
          &nbsp;<span class="keycap">E</span>Switch / Lift
          &nbsp;<span class="keycap">N</span>Day/Night
          &nbsp;<span class="keycap">R</span>Reflect
          &nbsp;<span class="keycap">B</span>Volumetric
          &nbsp;<span class="keycap">T</span>Rain
          &nbsp;<span class="keycap">X</span>Motion Blur
          &nbsp;<span class="keycap">C</span>Color Grade
          &nbsp;<span class="keycap">V</span>View
          &nbsp;<span class="keycap">M</span>Orbit
        </div>
      </div>
    </div>
  `;

  // Scene & Renderer
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bd2f9);
  scene.fog = new THREE.FogExp2(0xcde8fb, 0.00045);

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.2,
    3200
  );

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  renderer.domElement.className = 'webgl-canvas';
  app.prepend(renderer.domElement);

  // Procedural PBR Image-Based Lighting (IBL) for realistic reflections on glass, water & metals
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.68;
  pmrem.dispose();

  // Sunny Punjab daytime lighting
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x556b48, 0.95);
  hemiLight.position.set(0, 220, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff9eb, 2.3);
  sunLight.position.set(110, 175, 85);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 480;
  const shadowSpan = 85;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0008;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Pooled interior room PointLights (4 active lights follow nearest lit rooms for 60 FPS)
  const pooledRoomLights: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const pl = new THREE.PointLight(0xfff7ed, 0, 18, 1.6);
    scene.add(pl);
    pooledRoomLights.push(pl);
  }

  // 1. Build enterable multi-floor school buildings
  const { group: enterableGroup, system: interiorSystem } =
    buildEnterableBuildings();
  scene.add(enterableGroup);

  // 2. Load GeoJSON & build remaining exterior campus (skipping replaced footprints)
  const geojson = await loadCampusGeoJson();
  const textures = createCampusTextures();
  const { group: campusGroup, worldData, waterReflectors } = buildCampusWorld(
    geojson,
    textures,
    interiorSystem.excludedOsmIds
  );
  scene.add(campusGroup);

  const planarSystem = buildPlanarReflections(
    interiorSystem.buildingZones,
    waterReflectors
  );
  scene.add(planarSystem.group);

  // Remove exterior solid polygon colliders for buildings that now have walkable interiors
  const filteredColliders = worldData.colliders.filter(
    (c) => !interiorSystem.excludedOsmIds.has(c.id.replace(/_\d+$/, ''))
  );
  worldData.colliders = filteredColliders;

  const detailsGroup = buildCampusDetails(worldData);
  scene.add(detailsGroup);

  const volumetricSystem = buildVolumetricLightSystem(
    worldData,
    worldData.colliders
  );
  scene.add(volumetricSystem.group);

  const rainSystem = buildRainSystem(2600);
  scene.add(rainSystem.group);

  const superNpcs = buildSuperNpcSystem();
  scene.add(superNpcs.group);

  const landmarks = buildCampusLandmarks(worldData.colliders);

  // Populate stats pills (including live GPU draw-call pill)
  const statsRow = document.getElementById('stats-row');
  if (statsRow) {
    const items = [
      `${worldData.stats.buildings} Buildings`,
      `4 Enterable Schools`,
      `${interiorSystem.lightSwitches.length} Classrooms`,
      `${superNpcs.getCount()} Super-NPCs`,
    ];
    statsRow.innerHTML =
      items
        .map((label) => `<span class="stat-pill">${label}</span>`)
        .join('') +
      `<span id="gpu-draws-pill" class="stat-pill">GPU Instanced</span>`;
  }
  const gpuDrawsPill = document.getElementById('gpu-draws-pill');

  const btnTp = document.getElementById('btn-tp') as HTMLButtonElement;
  const btnFp = document.getElementById('btn-fp') as HTMLButtonElement;
  const btnOrbit = document.getElementById('btn-orbit') as HTMLButtonElement;
  const btnLock = document.getElementById('btn-lock') as HTMLButtonElement;
  const btnPrev = document.getElementById('btn-prev') as HTMLButtonElement;
  const btnNext = document.getElementById('btn-next') as HTMLButtonElement;
  const btnScenes = document.getElementById('btn-scenes') as HTMLButtonElement;
  const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
  const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  const btnJump = document.getElementById('btn-jump') as HTMLButtonElement;
  const btnWeb = document.getElementById('btn-web') as HTMLButtonElement;
  const btnNight = document.getElementById('btn-night') as HTMLButtonElement;
  const btnReflect = document.getElementById('btn-reflect') as HTMLButtonElement;
  const btnVolumetric = document.getElementById('btn-volumetric') as HTMLButtonElement;
  const btnRain = document.getElementById('btn-rain') as HTMLButtonElement;
  const btnBlur = document.getElementById('btn-blur') as HTMLButtonElement;
  const btnGrade = document.getElementById('btn-grade') as HTMLButtonElement;
  const btnFull = document.getElementById('btn-full') as HTMLButtonElement;

  const crosshair = document.getElementById('crosshair') as HTMLElement;
  const nearbyBadge = document.getElementById('nearby-badge') as HTMLElement;
  const coordsLabel = document.getElementById('coords-label') as HTMLElement;
  const activeSceneTitle = document.getElementById('active-scene-title') as HTMLElement;
  const sceneStrip = document.getElementById('scene-strip') as HTMLElement;
  const hotspotLayer = document.getElementById('hotspot-layer') as HTMLElement;
  const interactPrompt = document.getElementById('interact-prompt') as HTMLElement;

  let activeSwitch: LightSwitchUnit | null = null;
  let activeLift: ElevatorUnit | null = null;
  let toastMessage = '';
  let toastTimer = 0;

  const updateModeUI = (mode: CameraMode) => {
    btnTp.classList.toggle('active', mode === 'third-person');
    btnFp.classList.toggle('active', mode === 'first-person');
    btnOrbit.classList.toggle('active', mode === 'orbit');
    crosshair.classList.toggle('visible', mode === 'first-person');

    const span = mode === 'orbit' ? 180 : 85;
    sunLight.shadow.normalBias = mode === 'orbit' ? 0.1 : 0.04;
    if (sunLight.shadow.camera.right !== span) {
      sunLight.shadow.camera.left = -span;
      sunLight.shadow.camera.right = span;
      sunLight.shadow.camera.top = span;
      sunLight.shadow.camera.bottom = -span;
      sunLight.shadow.camera.updateProjectionMatrix();
    }
  };

  const handleInteract = () => {
    if (activeSwitch) {
      const nextState = toggleLightSwitch(activeSwitch);
      toastMessage = `${activeSwitch.roomName}: Lights ${nextState ? 'ON' : 'OFF'}`;
      toastTimer = 2.0;
      return;
    }
    if (activeLift) {
      const nextFloor =
        (activeLift.targetFloorIdx + 1) % activeLift.floorHeights.length;
      activeLift.targetFloorIdx = nextFloor;
      toastMessage = `Lift moving to Floor ${activeLift.floorLabels[nextFloor]}`;
      toastTimer = 2.0;
    }
  };

  const player = new PlayerController({
    camera,
    domElement: renderer.domElement,
    scene,
    colliders: worldData.colliders,
    interiorSystem,
    spawnPoint: landmarks[0]?.walkPos ?? worldData.spawnPoint,
    worldBounds: worldData.bounds,
    onModeChange: updateModeUI,
    onPointerLockChange: (locked) => {
      btnLock.classList.toggle('active', locked);
      btnLock.textContent = locked ? 'Locked' : 'Lock';
    },
    onInteract: handleInteract,
    onPowerNotice: (msg) => {
      toastMessage = msg;
      toastTimer = 1.4;
    },
  });

  // Start facing the open glass doors of School of Engineering & Design!
  player.yaw = landmarks[0]?.yaw ?? 0;

  let activeLandmarkIdx = 0;
  const sceneChips: HTMLButtonElement[] = [];

  const tourOverlay = new TourOverlay(hotspotLayer, landmarks, (lm) => {
    const idx = landmarks.findIndex((item) => item.id === lm.id);
    if (idx >= 0) selectLandmark(idx);
  });

  const selectLandmark = (idx: number) => {
    activeLandmarkIdx = (idx + landmarks.length) % landmarks.length;
    const lm: CampusLandmark = landmarks[activeLandmarkIdx];
    activeSceneTitle.textContent = lm.name;
    tourOverlay.setActiveLandmark(lm.id);
    sceneChips.forEach((chip, i) =>
      chip.classList.toggle('active', i === activeLandmarkIdx)
    );
    player.teleportTo(
      lm.walkPos,
      lm.yaw,
      lm.preferredMode,
      lm.pinPos,
      lm.orbitOffset
    );
  };

  landmarks.forEach((lm, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `scene-chip${idx === 0 ? ' active' : ''}`;
    chip.innerHTML = `<small>${lm.zone}</small>${lm.name}`;
    chip.addEventListener('click', () => {
      selectLandmark(idx);
    });
    sceneStrip.appendChild(chip);
    sceneChips.push(chip);
  });
  tourOverlay.setActiveLandmark(landmarks[0].id);

  btnTp.addEventListener('click', () => player.setMode('third-person'));
  btnFp.addEventListener('click', () => player.setMode('first-person'));
  btnOrbit.addEventListener('click', () => player.toggleOrbitMode());
  btnLock.addEventListener('click', () => player.requestPointerLock());
  btnPrev.addEventListener('click', () => selectLandmark(activeLandmarkIdx - 1));
  btnNext.addEventListener('click', () => selectLandmark(activeLandmarkIdx + 1));
  btnZoomIn.addEventListener('click', () => player.zoomBy(-1));
  btnZoomOut.addEventListener('click', () => player.zoomBy(1));
  btnJump.addEventListener('click', () => player.triggerSuperJump());
  btnWeb.addEventListener('click', () => player.triggerWebZip());
  btnScenes.addEventListener('click', () => {
    const open = sceneStrip.classList.toggle('open');
    btnScenes.classList.toggle('active', open);
  });
  btnFull.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    } else {
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  });

  // Click delegation for dynamic elevator floor buttons in interactPrompt
  interactPrompt.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const floorAttr = target.getAttribute('data-floor');
    if (floorAttr !== null && activeLift) {
      const fIdx = parseInt(floorAttr, 10);
      if (!Number.isNaN(fIdx)) {
        activeLift.targetFloorIdx = fIdx;
        toastMessage = `Lift moving to Floor ${activeLift.floorLabels[fIdx]}`;
        toastTimer = 2.0;
      }
      return;
    }
    if (target.closest('[data-toggle-switch]') && activeSwitch) {
      handleInteract();
    }
  });

  const minimapCanvas = document.getElementById(
    'minimap-canvas'
  ) as HTMLCanvasElement;
  const minimap = new Minimap(minimapCanvas, worldData);

  // Selective HDR Emissive Bloom Post-Processing
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.42, // Bloom strength
    0.35, // Radius
    1.05  // HDR threshold: only emissive > 1.05 blooms!
  );
  composer.addPass(bloomPass);
  const motionBlur = createMotionBlurController();
  composer.addPass(motionBlur.pass);
  composer.addPass(new OutputPass());
  const colorGrading = createColorGradingController();
  composer.addPass(colorGrading.pass);

  // Collect materials tagged for Day/Night emissive scaling
  const facadeMats: THREE.MeshPhysicalMaterial[] = [];
  const streetLampMats: THREE.MeshStandardMaterial[] = [];
  const floodlightMats: THREE.MeshStandardMaterial[] = [];
  let skyDomeMat: THREE.ShaderMaterial | null = null;
  let cloudSpriteMat: THREE.SpriteMaterial | null = null;

  scene.traverse((obj) => {
    const m = (obj as THREE.Mesh).material;
    const mats = Array.isArray(m) ? m : m ? [m] : [];
    for (const mat of mats) {
      if (mat.userData?.isCampusFacade) {
        facadeMats.push(mat as THREE.MeshPhysicalMaterial);
      } else if (mat.userData?.isStreetLampBulb) {
        streetLampMats.push(mat as THREE.MeshStandardMaterial);
      } else if (mat.userData?.isFloodlight) {
        floodlightMats.push(mat as THREE.MeshStandardMaterial);
      } else if (mat.userData?.isSkyDome) {
        skyDomeMat = mat as THREE.ShaderMaterial;
      } else if (mat.userData?.isCloud) {
        cloudSpriteMat = mat as THREE.SpriteMaterial;
      }
    }
  });

  let isNightMode = false;
  const setDayNightMode = (night: boolean) => {
    isNightMode = night;
    btnNight.classList.toggle('active', night);
    btnNight.textContent = night ? 'Day (N)' : 'Night (N)';

    if (night) {
      scene.background = new THREE.Color(0x060b18);
      scene.fog = new THREE.FogExp2(0x0a1326, 0.00072);
      scene.environmentIntensity = 0.28;
      hemiLight.intensity = 0.28;
      hemiLight.color.setHex(0x3b82f6);
      hemiLight.groundColor.setHex(0x0f172a);
      sunLight.intensity = 0.32;
      sunLight.color.setHex(0x93c5fd);
      bloomPass.strength = 0.62;

      if (skyDomeMat) {
        skyDomeMat.uniforms.topColor.value.setHex(0x020617);
        skyDomeMat.uniforms.midColor.value.setHex(0x0f172a);
        skyDomeMat.uniforms.bottomColor.value.setHex(0x1e293b);
      }
      if (cloudSpriteMat) cloudSpriteMat.opacity = 0.14;
      for (const fm of facadeMats) fm.emissiveIntensity = 2.05;
      for (const sm of streetLampMats) sm.emissiveIntensity = 3.2;
      for (const fl of floodlightMats) fl.emissiveIntensity = 3.5;
    } else {
      scene.background = new THREE.Color(0x9bd2f9);
      scene.fog = new THREE.FogExp2(0xcde8fb, 0.00045);
      scene.environmentIntensity = 0.68;
      hemiLight.intensity = 0.95;
      hemiLight.color.setHex(0xe0f2fe);
      hemiLight.groundColor.setHex(0x556b48);
      sunLight.intensity = 2.3;
      sunLight.color.setHex(0xfff9eb);
      bloomPass.strength = 0.4;

      if (skyDomeMat) {
        skyDomeMat.uniforms.topColor.value.setHex(0x1d6fe8);
        skyDomeMat.uniforms.midColor.value.setHex(0x6ec1f8);
        skyDomeMat.uniforms.bottomColor.value.setHex(0xdcf0ff);
      }
      if (cloudSpriteMat) cloudSpriteMat.opacity = 0.72;
      for (const fm of facadeMats) fm.emissiveIntensity = 0.35;
      for (const sm of streetLampMats) sm.emissiveIntensity = 1.55;
      for (const fl of floodlightMats) fl.emissiveIntensity = 2.2;
    }
    volumetricSystem.setDayNight(night);
    toastMessage = night ? 'Night Mode: Emissive Lights Active' : 'Daytime Mode';
    toastTimer = 2.0;
  };

  btnNight.addEventListener('click', () => setDayNightMode(!isNightMode));
  const toggleReflections = () => {
    const next = !planarSystem.isEnabled();
    planarSystem.setEnabled(next);
    btnReflect.classList.toggle('active', next);
    toastMessage = next
      ? 'Planar Reflections: ON (Water & Lobby)'
      : 'Planar Reflections: OFF';
    toastTimer = 2.0;
  };
  const toggleVolumetric = () => {
    const next = !volumetricSystem.isEnabled();
    volumetricSystem.setEnabled(next);
    btnVolumetric.classList.toggle('active', next);
    toastMessage = next
      ? 'Volumetric Lighting: ON'
      : 'Volumetric Lighting: OFF';
    toastTimer = 2.0;
  };
  const roadMat = (campusGroup.getObjectByName('Roads') as THREE.Mesh | undefined)
    ?.material as THREE.MeshStandardMaterial | undefined;
  const walkwayMat = (
    campusGroup.getObjectByName('Walkways') as THREE.Mesh | undefined
  )?.material as THREE.MeshStandardMaterial | undefined;
  const applyRainSurface = (wet: boolean) => {
    if (roadMat) roadMat.roughness = wet ? 0.45 : 1.0;
    if (walkwayMat) walkwayMat.roughness = wet ? 0.55 : 1.0;
  };
  applyRainSurface(true);

  const toggleRain = () => {
    const next = !rainSystem.isEnabled();
    rainSystem.setEnabled(next);
    applyRainSurface(next);
    btnRain.classList.toggle('active', next);
    toastMessage = next ? 'Rain Particles: ON' : 'Rain Particles: OFF';
    toastTimer = 2.0;
  };
  const toggleMotionBlur = () => {
    const next = !motionBlur.isEnabled();
    motionBlur.setEnabled(next);
    btnBlur.classList.toggle('active', next);
    toastMessage = next ? 'Motion Blur: ON' : 'Motion Blur: OFF';
    toastTimer = 2.0;
  };
  const cycleColorGrade = () => {
    const id = colorGrading.cyclePreset();
    const label = colorGrading.getLabel();
    btnGrade.classList.toggle('active', id !== 'off');
    btnGrade.textContent = `${label} (C)`;
    toastMessage = `Color Grade: ${label}`;
    toastTimer = 2.0;
  };
  btnReflect.addEventListener('click', toggleReflections);
  btnVolumetric.addEventListener('click', toggleVolumetric);
  btnRain.addEventListener('click', toggleRain);
  btnBlur.addEventListener('click', toggleMotionBlur);
  btnGrade.addEventListener('click', cycleColorGrade);
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyN') {
      setDayNightMode(!isNightMode);
    } else if (e.code === 'KeyR') {
      toggleReflections();
    } else if (e.code === 'KeyB') {
      toggleVolumetric();
    } else if (e.code === 'KeyT') {
      toggleRain();
    } else if (e.code === 'KeyX') {
      toggleMotionBlur();
    } else if (e.code === 'KeyC') {
      cycleColorGrade();
    }
  });

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  window.addEventListener('resize', () => {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();
    renderer.setSize(viewW, viewH);
    composer.setSize(viewW, viewH);
  });

  const loadingOverlay = document.getElementById('loading-overlay');
  if (loadingOverlay) {
    loadingOverlay.classList.add('hidden');
  }

  let prevTime = performance.now();
  let hudAccum = 0;

  const animate = (now: number) => {
    requestAnimationFrame(animate);
    const dt = Math.min((now - prevTime) * 0.001, 0.05);
    prevTime = now;

    updateInteriorSystems(dt, now * 0.001, interiorSystem);
    superNpcs.update(dt, now * 0.001);
    volumetricSystem.update(now * 0.001);
    player.update(dt);
    motionBlur.update(
      dt,
      camera,
      player.position,
      player.getPowerState(),
      player.getMode() === 'orbit'
    );

    // Update 4 pooled room lights to nearest lit classrooms
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;
    const isIndoorsNow = interiorSystem.buildingZones.some(
      (z) =>
        px >= z.minX &&
        px <= z.maxX &&
        pz >= z.minZ &&
        pz <= z.maxZ &&
        py < z.roofY - 0.5
    );
    const rainFocus = player.getShadowFocusPoint();
    rainSystem.update(
      dt,
      now * 0.001,
      rainFocus.x,
      player.getMode() === 'orbit' ? camera.position.y * 0.25 : py,
      rainFocus.z,
      isIndoorsNow && player.getMode() !== 'orbit'
    );
    planarSystem.update(px, py, pz, player.getMode() === 'orbit');
    const sortedLit = interiorSystem.lightSwitches
      .filter((sw) => sw.isOn)
      .map((sw) => ({
        sw,
        d2:
          (sw.lightCenter.x - px) ** 2 +
          (sw.lightCenter.y - (py + 2)) ** 2 * 2 +
          (sw.lightCenter.z - pz) ** 2,
      }))
      .sort((a, b) => a.d2 - b.d2);

    for (let i = 0; i < pooledRoomLights.length; i++) {
      const pl = pooledRoomLights[i];
      const entry = sortedLit[i];
      if (entry && entry.d2 < 36 * 36) {
        pl.position.set(
          entry.sw.lightCenter.x,
          entry.sw.lightCenter.y,
          entry.sw.lightCenter.z
        );
        pl.intensity = 18;
      } else {
        pl.intensity = 0;
      }
    }

    const focus = player.getShadowFocusPoint();
    const snapX = Math.round(focus.x / 2) * 2;
    const snapZ = Math.round(focus.z / 2) * 2;
    sunLight.target.position.set(snapX, 0, snapZ);
    sunLight.position.set(snapX + 110, 175, snapZ + 85);

    minimap.update(px, pz, player.getHeadingRadians());
    tourOverlay.update(camera, viewW, viewH);

    if (toastTimer > 0) toastTimer = Math.max(0, toastTimer - dt);

    hudAccum += dt;
    if (hudAccum > 0.1) {
      hudAccum = 0;
      const floorNum = Math.round(py / 4.2);
      const floorLabel = floorNum <= 0 ? 'G' : `${floorNum}F`;
      coordsLabel.textContent = `${Math.round(px)}m, ${Math.round(-pz)}m (${Math.round(py)}m↑)`;

      // Check indoor building zone
      const insideZone = interiorSystem.buildingZones.find(
        (z) =>
          px >= z.minX &&
          px <= z.maxX &&
          pz >= z.minZ &&
          pz <= z.maxZ &&
          py < z.roofY - 0.5
      );
      const rooftopZone = interiorSystem.buildingZones.find(
        (z) =>
          px >= z.minX &&
          px <= z.maxX &&
          pz >= z.minZ &&
          pz <= z.maxZ &&
          py >= z.roofY - 0.5
      );

      activeSwitch = findNearestLightSwitch(
        px,
        py,
        pz,
        interiorSystem.lightSwitches
      );
      activeLift = activeSwitch
        ? null
        : findNearestElevator(px, py, pz, interiorSystem.elevators);

      if (toastTimer > 0 && toastMessage) {
        interactPrompt.classList.add('visible');
        interactPrompt.innerHTML = `<span>${toastMessage}</span>`;
      } else if (activeSwitch) {
        interactPrompt.classList.add('visible');
        interactPrompt.innerHTML = `<button class="floor-btn active" data-toggle-switch="1" type="button">E</button> <span>Toggle Light (${activeSwitch.isOn ? 'ON' : 'OFF'}) — ${activeSwitch.roomName}</span>`;
      } else if (activeLift) {
        interactPrompt.classList.add('visible');
        const floorBtns = activeLift.floorLabels
          .map(
            (lbl, idx) =>
              `<button class="floor-btn${idx === activeLift!.targetFloorIdx ? ' active' : ''}" data-floor="${idx}" type="button">${lbl}</button>`
          )
          .join('');
        interactPrompt.innerHTML = `<span><span class="keycap">E</span>Lift Floor:</span> ${floorBtns}`;
      } else {
        interactPrompt.classList.remove('visible');
      }

      const pState = player.getPowerState();
      const heroNear = superNpcs.findNearest(px, py, pz, 40);

      if (pState === 'climbing') {
        nearbyBadge.innerHTML = `Spider-Climb: <span>Climbing Wall</span> (${Math.round(py)}m)`;
      } else if (pState === 'webbing') {
        nearbyBadge.innerHTML = `Web-Zip: <span>Swinging Across LPU</span>`;
      } else if (insideZone) {
        nearbyBadge.innerHTML = `Inside: <span>${insideZone.name}</span> &bull; Floor ${floorLabel}`;
      } else if (rooftopZone) {
        nearbyBadge.innerHTML = `Rooftop: <span>${rooftopZone.name}</span> (${Math.round(py)}m)`;
      } else if (heroNear) {
        nearbyBadge.innerHTML = `Hero Nearby: <span>${heroNear.name}</span> &bull; ${heroNear.powerLabel}`;
      } else {
        const nearest = findNearestBuilding(px, pz, worldData.colliders, 35);
        if (nearest) {
          nearbyBadge.innerHTML = `Near: <span>${nearest.name}</span> (${nearest.levels}F)`;
        } else {
          nearbyBadge.innerHTML = `Spider-LPU: <span>Lovely Professional University</span>`;
        }
      }
    }

    renderer.info.reset();
    composer.render();

    if (gpuDrawsPill && hudAccum === 0) {
      gpuDrawsPill.textContent = `Draws: ${renderer.info.render.calls} | Tris: ${Math.round(renderer.info.render.triangles / 1000)}k`;
    }
  };

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Campus initialization failed:', err);
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.innerHTML = `
      <div style="color:#f87171;font-weight:700;">Failed to load LPU Campus Map</div>
      <div style="color:#cbd5e1;font-size:13px;max-width:440px;text-align:center;">${String(err)}</div>
    `;
  }
});
