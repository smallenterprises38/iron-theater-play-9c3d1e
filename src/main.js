import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { buildTerrainAndEnvironment, getHeight, HALF_WORLD } from './terrain.js';
import { buildVillageAndProps } from './buildings.js';
import { UnitVisualFactory } from './units.js';
import { VFXManager } from './vfx.js';
import { BattlefieldSim } from './sim.js';
import { BattlefieldPresentation } from './presentation/battlefield-presentation.js';
import { FIXED_STEP_SECONDS, FixedStepClock } from './simulation/clock.js';
import { DEFAULT_SEED } from './simulation/random.js';
import { CombatAudio } from './audio.js';
import { HUDController } from './ui.js';

const canvas = document.getElementById('gl-canvas');
const loadBar = document.getElementById('load-bar-fill');
const loadStatus = document.getElementById('load-status');
const loadOverlay = document.getElementById('loading-overlay');

function setProgress(pct, text) {
  loadBar.style.width = pct + '%';
  loadStatus.textContent = text;
}

// --- RENDERER (ACES Filmic PBR + High-Res Soft Shadows) ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
// Warm European late-afternoon atmospheric haze (ZERO cyan/teal!)
scene.background = new THREE.Color('#9ea49b');
scene.fog = new THREE.FogExp2('#8e8c80', 0.0022);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 420);

// --- LIGHTING: Warm Late-Afternoon Sun + Hemisphere Fill + Real Poly Haven HDRI IBL ---
const sun = new THREE.DirectionalLight(0xffe0b2, 3.25);
sun.position.set(96, 56, 54);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
const S_EXT = 115;
sun.shadow.camera.left = -S_EXT;
sun.shadow.camera.right = S_EXT;
sun.shadow.camera.top = S_EXT;
sun.shadow.camera.bottom = -S_EXT;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun);

const hemi = new THREE.HemisphereLight(0xb8c0b4, 0x24281d, 0.30);
scene.add(hemi);

// --- ELEVATED BIRD'S-EYE TACTICAL CAMERA CONTROLLER ---
const camState = {
  target: new THREE.Vector3(-4, 2.0, 2),
  goalTarget: new THREE.Vector3(-4, 2.0, 2),
  dist: 56,
  goalDist: 56,
  yaw: 0.35,
  goalYaw: 0.35,
  pitch: 0.68, // ~39 deg elevated bird's-eye angle (WARNO / CoH3 look!)
  goalPitch: 0.68,
  focusOn(x, z, d = 48) {
    this.goalTarget.set(x, getHeight(x, z), z);
    this.goalDist = d;
  },
  setImmediate(x, z, dist, yaw, pitch) {
    const y = getHeight(x, z);
    this.target.set(x, y, z);
    this.goalTarget.set(x, y, z);
    this.dist = this.goalDist = dist;
    this.yaw = this.goalYaw = yaw;
    this.pitch = this.goalPitch = pitch;
    this.apply();
  },
  apply() {
    const hDist = Math.cos(this.pitch) * this.dist;
    const vDist = Math.sin(this.pitch) * this.dist;
    camera.position.set(
      this.target.x + Math.sin(this.yaw) * hDist,
      this.target.y + vDist,
      this.target.z + Math.cos(this.yaw) * hDist
    );
    camera.lookAt(this.target.x, this.target.y + 1.1, this.target.z);
  }
};
camState.apply();

// Camera Input (Drag to pan, Right-drag / Q-E to orbit, Wheel / Pinch to zoom)
let dragging = false, dragBtn = 0, downX = 0, downY = 0, lastX = 0, lastY = 0, moved = false;
let pinchDist = 0;
const keys = {};

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  dragBtn = e.button;
  downX = lastX = e.clientX;
  downY = lastY = e.clientY;
  moved = false;
});
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) moved = true;

  if (dragBtn === 2 || e.shiftKey) {
    camState.goalYaw -= dx * 0.006;
    camState.goalPitch = THREE.MathUtils.clamp(camState.goalPitch + dy * 0.004, 0.24, 1.25);
  } else {
    const panScale = camState.dist * 0.0016;
    const cosY = Math.cos(camState.yaw), sinY = Math.sin(camState.yaw);
    camState.goalTarget.x -= (dx * cosY + dy * sinY) * panScale;
    camState.goalTarget.z -= (-dx * sinY + dy * cosY) * panScale;
    camState.goalTarget.x = THREE.MathUtils.clamp(camState.goalTarget.x, -HALF_WORLD + 14, HALF_WORLD - 14);
    camState.goalTarget.z = THREE.MathUtils.clamp(camState.goalTarget.z, -HALF_WORLD + 14, HALF_WORLD - 14);
  }
});
window.addEventListener('pointerup', (e) => {
  if (dragging && !moved && dragBtn === 0 && window._hud && window._terrainMesh) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(window._terrainMesh);
    if (hits.length) {
      window._hud.handleWorldClick(hits[0].point.x, hits[0].point.z);
    }
  }
  dragging = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camState.goalDist = THREE.MathUtils.clamp(camState.goalDist * (1 + e.deltaY * 0.001), 10, 145);
}, { passive: false });

canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  }
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (pinchDist > 0) {
      camState.goalDist = THREE.MathUtils.clamp(camState.goalDist * (pinchDist / d), 10, 145);
    }
    pinchDist = d;
  }
}, { passive: true });

window.addEventListener('keydown', (e) => { keys[e.key.toLowerCase()] = true; });
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- ASYNC ASSET LOADER ---
async function boot() {
  const gltfLoader = new GLTFLoader();
  const rgbeLoader = new RGBELoader();
  let texResolve = null;
  const texReady = new Promise((res) => { texResolve = res; });
  const texManager = new THREE.LoadingManager(() => { if (texResolve) texResolve(); });
  const texLoader = new THREE.TextureLoader(texManager);

  const loadGLB = (url) => new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej));
  const loadHDR = (url) => new Promise((res, rej) => rgbeLoader.load(url, res, undefined, rej));

  try {
    setProgress(15, 'Loading European HDRI environment...');
    const pmrem = new THREE.PMREMGenerator(renderer);
    const hdrTex = await loadHDR('./assets/hdri/environment.hdr');
    const envRT = pmrem.fromEquirectangular(hdrTex);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.40;
    scene.background = envRT.texture;
    scene.backgroundBlurriness = 0.06;
    scene.backgroundIntensity = 0.88;
    hdrTex.dispose();
    pmrem.dispose();

    setProgress(40, 'Loading rigged soldiers & PBR armored vehicles...');
    const [
      soldierGltf, rifleGltf, mrapGltf,
      mbtHullGltf, mbtTurrGltf,
      ifvHullGltf, ifvTurrGltf,
      spgHullGltf, spgTurrGltf,
      pineGltf, oakGltf, shrubGltf, boulderGltf
    ] = await Promise.all([
      loadGLB('./assets/models/soldier.glb'),
      loadGLB('./assets/models/rifle.glb'),
      loadGLB('./assets/models/recon_mrap.glb'),
      loadGLB('./assets/models/mbt_hull.glb'),
      loadGLB('./assets/models/mbt_turret.glb'),
      loadGLB('./assets/models/ifv_hull.glb'),
      loadGLB('./assets/models/ifv_turret.glb'),
      loadGLB('./assets/models/spg_hull.glb'),
      loadGLB('./assets/models/spg_turret.glb'),
      loadGLB('./assets/models/pine_tree.glb'),
      loadGLB('./assets/models/oak_tree.glb'),
      loadGLB('./assets/models/shrub_01.glb'),
      loadGLB('./assets/models/boulder_01.glb'),
    ]);

    const models = {
      soldier:   soldierGltf,
      rifle:     rifleGltf.scene,
      reconMrap: mrapGltf,
      mbtHull:   mbtHullGltf.scene,
      mbtTurret: mbtTurrGltf.scene,
      ifvHull:   ifvHullGltf.scene,
      ifvTurret: ifvTurrGltf.scene,
      spgHull:   spgHullGltf.scene,
      spgTurret: spgTurrGltf.scene,
      pineTree:  pineGltf.scene,
      oakTree:   oakGltf.scene,
      shrub:     shrubGltf.scene,
      boulder:   boulderGltf.scene,
    };

    setProgress(72, 'Sculpting PBR valley terrain, river & bridges...');
    const env = buildTerrainAndEnvironment(scene, texLoader, models);
    window._terrainMesh = env.terrainMesh;

    setProgress(86, 'Constructing destructible European village...');
    const village = buildVillageAndProps(scene, texLoader);

    setProgress(95, 'Deploying armored & infantry formations...');
    const vfx = new VFXManager(scene, texLoader);
    const audio = new CombatAudio();
    const visualFactory = new UnitVisualFactory(scene, models, texLoader);
    let hud = null;
    const clock = new FixedStepClock();
    const requestedSeed = new URLSearchParams(location.search).get('seed');
    const seedValue = requestedSeed !== null && requestedSeed.trim() !== '' ? Number(requestedSeed) : DEFAULT_SEED;
    const seed = Number.isInteger(seedValue) && seedValue >= 0 && seedValue <= 0xffffffff ? seedValue : DEFAULT_SEED;
    const sim = new BattlefieldSim({ buildings: village.buildings, seed });
    const presentation = new BattlefieldPresentation({
      sim, scene, visualFactory, buildingVisuals: village.buildingVisuals, vfx, audio,
      onFeed: (msg, fac) => { if (hud) hud.pushFeed(msg, fac); },
    });
    // Fixed simulation writes state/events; rendering reads snapshots only.
    function advanceSimulation(dt) {
      const events = sim.update(dt);
      presentation.capture(sim, events);
    }
    let prev = performance.now();
    function setPaused(p) {
      clock.setPaused(p);
      prev = performance.now(); // Discard time spent paused or waiting for the next RAF.
    }
    hud = new HUDController(sim, audio, camState, id => presentation.getUnitPose(id));
    window._hud = hud;

    // Expose deterministic QA & inspection hook
    window.__IRON_THEATER__ = {
      ready: false,
      setPaused,
      seed, clock,
      getGameplaySnapshot() { return sim.getGameplaySnapshot(); },
      sim, vfx, village, camState, renderer, scene, camera, presentation,
      setCamera(x, z, dist, yaw, pitch) {
        camState.setImmediate(x, z, dist, yaw, pitch);
        renderer.render(scene, camera);
      },
      stepSim(seconds, stepDt = FIXED_STEP_SECONDS) {
        if (!Number.isFinite(seconds) || seconds < 0 || stepDt !== FIXED_STEP_SECONDS) {
          throw new RangeError('stepSim requires nonnegative seconds and the fixed 20 Hz step');
        }
        const steps = Math.round(seconds / FIXED_STEP_SECONDS);
        if (!Number.isSafeInteger(steps) || Math.abs(steps * FIXED_STEP_SECONDS - seconds) > 1e-8) {
          throw new RangeError('stepSim duration must be a multiple of 0.05 seconds');
        }
        setPaused(true);
        clock.stepTicks(steps, advanceSimulation);
        const visualTime = presentation.present(1, sim.selectedUnit?.id, { snap: true });
        env.update(0, visualTime);
        hud.update();
        renderer.render(scene, camera);
        return steps;
      }
    };

    setProgress(98, 'Finalizing PBR textures...');
    await Promise.race([texReady, new Promise(r => setTimeout(r, 4000))]);
    renderer.render(scene, camera);
    setProgress(100, 'Battlefield ready.');
    window.__IRON_THEATER__.ready = true;
    loadOverlay.classList.add('done');

    // Main loop
    prev = performance.now();

    let uiAcc = 0;
    function tick(now) {
      requestAnimationFrame(tick);
      const elapsed = Math.max(0, (now - prev) / 1000);
      prev = now;
      if (clock.paused) return;
      const dt = Math.min(0.05, elapsed); // Presentation/camera delta only.

      // Keyboard camera pan/orbit
      const kPan = camState.dist * 0.72 * dt;
      const cosY = Math.cos(camState.yaw), sinY = Math.sin(camState.yaw);
      if (keys['w'] || keys['arrowup'])    { camState.goalTarget.x -= sinY * kPan; camState.goalTarget.z -= cosY * kPan; }
      if (keys['s'] || keys['arrowdown'])  { camState.goalTarget.x += sinY * kPan; camState.goalTarget.z += cosY * kPan; }
      if (keys['a'] || keys['arrowleft'])  { camState.goalTarget.x -= cosY * kPan; camState.goalTarget.z += sinY * kPan; }
      if (keys['d'] || keys['arrowright']) { camState.goalTarget.x += cosY * kPan; camState.goalTarget.z -= sinY * kPan; }
      if (keys['q']) camState.goalYaw += 1.2 * dt;
      if (keys['e']) camState.goalYaw -= 1.2 * dt;
      camState.goalTarget.x = THREE.MathUtils.clamp(camState.goalTarget.x, -HALF_WORLD + 14, HALF_WORLD - 14);
      camState.goalTarget.z = THREE.MathUtils.clamp(camState.goalTarget.z, -HALF_WORLD + 14, HALF_WORLD - 14);
      camState.goalTarget.y = getHeight(camState.goalTarget.x, camState.goalTarget.z);

      camState.target.lerp(camState.goalTarget, Math.min(1, dt * 8));
      camState.dist = THREE.MathUtils.lerp(camState.dist, camState.goalDist, Math.min(1, dt * 9));
      camState.yaw = THREE.MathUtils.lerp(camState.yaw, camState.goalYaw, Math.min(1, dt * 9));
      camState.pitch = THREE.MathUtils.lerp(camState.pitch, camState.goalPitch, Math.min(1, dt * 9));
      camState.apply();

      clock.advance(elapsed, advanceSimulation);
      const visualTime = presentation.present(clock.alpha, sim.selectedUnit?.id);
      env.update(dt, visualTime);

      uiAcc += dt;
      if (uiAcc > 0.15) {
        uiAcc = 0;
        hud.update();
      }
      renderer.render(scene, camera);
    }
    requestAnimationFrame(tick);
  } catch (err) {
    console.error('Iron Theater boot error:', err);
    loadStatus.textContent = 'Error loading assets: ' + err.message;
  }
}

boot();
