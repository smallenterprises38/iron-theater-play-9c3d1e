import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PROFILES, resolveQuality, renderPixelRatio, shadowMapSize, terrainAxis, particleSlot, makeRandom } from './render-quality.js';
import { attachTerrainMaterial } from './terrain-material.js';
import { makeContactTexture, createContactShadow, projectContactShadow } from './contact-shadow.js';

const wrap = document.getElementById('canvas-wrap');
const loaderEl = document.getElementById('loader');
const loaderBar = document.getElementById('loader-bar');
const loaderStatus = document.getElementById('loader-status');
const statsPill = document.getElementById('stats-pill');
const params = new URLSearchParams(location.search);
const requestedQuality = params.get('quality') || 'auto';
const qualityKey = resolveQuality(requestedQuality, {
  coarse: matchMedia('(pointer: coarse)').matches,
  touchPoints: navigator.maxTouchPoints || 0,
  phoneUA: /iPhone|iPad|Android/i.test(navigator.userAgent),
  deviceMemory: navigator.deviceMemory, width: window.innerWidth,
});
const quality = PROFILES[qualityKey];
const rawSeed = params.get('seed');
const seedNumber = rawSeed === null || rawSeed.trim() === '' ? 2026 : Number(rawSeed);
const seed = Number.isInteger(seedNumber) && seedNumber >= 0 && seedNumber <= 0xffffffff ? seedNumber : 2026;
const random = makeRandom(seed);
const detailCount = n => Math.max(1, Math.round(n * quality.particleScale));
const qualitySelect = document.getElementById('quality-select');
if (qualitySelect) {
  qualitySelect.value = Object.hasOwn(PROFILES, requestedQuality) ? requestedQuality : 'auto';
  qualitySelect.addEventListener('change', () => {
    const url = new URL(location.href);
    if (qualitySelect.value === 'auto') url.searchParams.delete('quality');
    else url.searchParams.set('quality', qualitySelect.value);
    location.assign(url.href);
  });
}

function setProgress(pct, msg) {
  loaderBar.style.width = Math.min(100, Math.max(4, pct)) + '%';
  loaderStatus.textContent = msg;
}

// ============================================================================
// 1. RENDERER, SCENE, CAMERA, POST-PROCESSING (GTAO + Subtle Bloom + ACES)
// ============================================================================
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
let pixelRatio = renderPixelRatio(window.innerWidth, window.innerHeight, window.devicePixelRatio, quality);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xacb5b4);
scene.fog = new THREE.FogExp2(0xacb5b4, 0.0062);

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.25, 320);
camera.position.set(-20.5, 22.0, 22.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.46;
controls.minDistance = 4.0;
controls.maxDistance = 68;
controls.target.set(1.5, 1.2, -1.0);

const vfxScene = new THREE.Scene();
vfxScene.fog = scene.fog;
const hdrBuffers = renderer.extensions.has('EXT_color_buffer_float');
const useAO = quality.ao && hdrBuffers;
const useBloom = quality.bloom && hdrBuffers;
let composer = null, gtaoPass = null;
if (useAO || useBloom) {
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.addPass(new RenderPass(scene, camera));
  if (useAO) {
    gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.updateGtaoMaterial({
      radius: 0.65, distanceExponent: 1.8, thickness: 1.05, scale: 1.0,
      samples: quality.aoSamples, distanceFallOff: 1.0, screenSpaceRadius: false,
    });
    gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4,
      radiusExponent: 2, rings: 2, samples: quality.aoSamples });
    gtaoPass.blendIntensity = 0.60;
    composer.addPass(gtaoPass);
  }
  const vfxPass = new RenderPass(vfxScene, camera);
  vfxPass.clear = false;
  vfxPass.clearDepth = false;
  composer.addPass(vfxPass);
  if (useBloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.16, 0.40, 1.2));
  composer.addPass(new OutputPass());
  // Composer alone owns the physical-pixel size of every pass.
  composer.setSize(window.innerWidth, window.innerHeight);
}
// Accumulate draw calls across all passes; do not report only the final quad.
renderer.info.autoReset = false;
let renderCalls = 0, renderTriangles = 0;
function renderFrame() {
  renderer.info.reset();
  if (composer) composer.render();
  else {
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.autoClear = false;
    renderer.render(vfxScene, camera);
    renderer.autoClear = true;
  }
  renderCalls = renderer.info.render.calls;
  renderTriangles = renderer.info.render.triangles;
}

// ============================================================================
// 2. DRAMATIC LOW-ANGLE EUROPEAN LATE-AFTERNOON SUNLIGHT & 4096 SHADOWS
// ============================================================================
const sun = new THREE.DirectionalLight(0xfff0d7, 3.45);
sun.position.set(46, 34, 26); // Low-angle warm sun -> long crisp CoH3 / Sudden Strike 4 shadows
sun.castShadow = true;
const shadowSize = shadowMapSize(quality, renderer.capabilities.maxTextureSize);
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.near = 6;
sun.shadow.camera.far = 135;
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
sun.shadow.bias = -0.00022;
sun.shadow.normalBias = 0.035;
scene.add(sun);

// Cool sky / deep warm-earth ambient fill so shadows stay rich & dark
scene.add(new THREE.HemisphereLight(0xc3d7ed, 0x726655, 0.76));
const bounce = new THREE.DirectionalLight(0xf1dfc2, 0.18);
bounce.position.set(-30, 10, -24);
scene.add(bounce);

// ============================================================================
// 3. TERRAIN HEIGHT & RUTTED CROSSROADS LAYOUT
// ============================================================================
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z) {
  return smoothNoise(x, z) * 0.55 + smoothNoise(x * 2.13 + 7.1, z * 2.13 - 3.4) * 0.30 + smoothNoise(x * 4.5 - 2.3, z * 4.5 + 5.7) * 0.15;
}
function getRoadEWCenter(x) { return Math.sin(x * 0.042) * 1.15; }
function getRoadNSCenter(z) { return Math.sin(z * 0.048) * 1.05; }
function getRoadDistance(x, z) {
  const dEW = Math.abs(z - getRoadEWCenter(x));
  const dNS = Math.abs(x - getRoadNSCenter(z));
  return Math.min(dEW, dNS);
}
function getTerrainHeight(x, z) {
  const rDist = getRoadDistance(x, z);
  const flatRoad = THREE.MathUtils.smoothstep(rDist, 3.2, 8.2);
  const villageFlat = THREE.MathUtils.smoothstep(Math.hypot(x, z), 18, 36);
  const hill = (fbm(x * 0.025 + 3.1, z * 0.025 - 1.7) - 0.42) * 6.5;
  const micro = (fbm(x * 0.18, z * 0.18) - 0.5) * 0.28;
  const ditch = Math.exp(-Math.pow((rDist - 4.5) / 1.05, 2)) * -0.24;
  const crown = Math.exp(-Math.pow(rDist / 2.2, 2)) * 0.08;
  // Deep physical tank track ruts along both road lanes
  const rut1 = Math.exp(-Math.pow((rDist - 1.15) / 0.30, 2)) * -0.075;
  const rut2 = Math.exp(-Math.pow((rDist - 2.25) / 0.28, 2)) * -0.055;
  // Subtle shell craters in the NE square
  const crater1 = Math.exp(-Math.pow(Math.hypot(x - 6.8, z + 3.8) / 1.65, 2)) * -0.24;
  const crater2 = Math.exp(-Math.pow(Math.hypot(x - 11.2, z + 1.5) / 1.35, 2)) * -0.18;
  return (hill * villageFlat + micro) * flatRoad + ditch + crown + rut1 + rut2 + crater1 + crater2;
}
function getTerrainNormal(x, z) {
  const e = 0.35;
  return new THREE.Vector3(
    getTerrainHeight(x - e, z) - getTerrainHeight(x + e, z),
    2 * e,
    getTerrainHeight(x, z - e) - getTerrainHeight(x, z + e)
  ).normalize();
}

// ============================================================================
// 4. LOADERS & MATERIAL HELPERS
// ============================================================================
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const rgbeLoader = new RGBELoader();

function loadTex(url, isColor = true, repeat = 1) {
  return new Promise((resolve, reject) => {
    texLoader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (repeat !== 1) t.repeat.set(repeat, repeat);
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
      resolve(t);
    }, undefined, reject);
  });
}
function loadGLB(url) { return new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej)); }

function enableShadows(obj, cast = true, receive = true, envIntensity = 0.45) {
  obj.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = cast;
      c.receiveShadow = receive;
      if (c.material) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const m of mats) {
          if (m.map) m.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
          m.envMapIntensity = envIntensity;
        }
      }
    }
  });
}

// Weather & desaturate architectural kit materials so buildings match the gritty Abrams tank
const weatheredMatCache = new Map();
function weatherBuildingClone(obj, tintHex, roughnessMin = 0.86, envIntensity = 0.35) {
  const tint = new THREE.Color(tintHex);
  obj.traverse((c) => {
    if (!c.isMesh || !c.material) return;
    c.castShadow = true;
    c.receiveShadow = true;
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    const cloned = mats.map((m) => {
      const key = m.uuid + '_' + tintHex + '_' + roughnessMin + '_' + envIntensity;
      if (weatheredMatCache.has(key)) return weatheredMatCache.get(key);
      const nm = m.clone();
      if (nm.color) {
        const lum = nm.color.r * 0.299 + nm.color.g * 0.587 + nm.color.b * 0.114;
        if (lum > 0.15) nm.color.multiply(tint);
      }
      if (typeof nm.roughness === 'number') nm.roughness = Math.max(nm.roughness, roughnessMin);
      if (typeof nm.metalness === 'number') nm.metalness = Math.min(nm.metalness, 0.18);
      nm.envMapIntensity = envIntensity;
      if (nm.map) nm.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
      weatheredMatCache.set(key, nm);
      return nm;
    });
    c.material = Array.isArray(c.material) ? cloned : cloned[0];
  });
}

// ============================================================================
// 5. MULTI-LAYER PBR TERRAIN WITH TANK TRACK RUTS, MUD, PUDDLES & COBBLESTONE
// ============================================================================
async function buildTerrain() {
  const [grassD, forestD, cobbleD, mudD, rockD, grassN, cobbleN] = await Promise.all([
    loadTex('./assets/textures/aerial_grass_rock_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_leaves_01_diff.jpg', true),
    loadTex('./assets/textures/cobblestone_02_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_diff.jpg', true),
    loadTex('./assets/textures/aerial_rocks_02_diff.jpg', true),
    loadTex('./assets/textures/aerial_grass_rock_nor.jpg', false),
    loadTex('./assets/textures/cobblestone_02_nor.jpg', false),
  ]);
  const [grassA, forestA, cobbleA, mudA, rockA] = quality.arm ? await Promise.all([
    loadTex('./assets/textures/aerial_grass_rock_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_leaves_01_arm.jpg', false),
    loadTex('./assets/textures/cobblestone_02_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_arm.jpg', false),
    loadTex('./assets/textures/aerial_rocks_02_arm.jpg', false),
  ]) : [];
  const axis = terrainAxis(110, 26, quality.terrainInnerStep, quality.terrainOuterStep);
  const size = axis.length;
  const geo = new THREE.PlaneGeometry(220, 220, size - 1, size - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const splat = new Float32Array(pos.count * 4);

  for (let i = 0; i < pos.count; i++) {
    const x = axis[i % size], z = axis[Math.floor(i / size)];
    pos.setXYZ(i, x, getTerrainHeight(x, z), z);
    const rDist = getRoadDistance(x, z);
    const n = fbm(x * 0.14 + 4.2, z * 0.14 - 2.1);
    // Cobblestone town square + inner roads, transitioning into deeply rutted muddy country roads
    const inSquare = 1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 1.0, z + 0.5), 11.0, 22.0);
    const onRoad = 1.0 - THREE.MathUtils.smoothstep(rDist + (n - 0.5) * 0.55, 2.8, 3.9);
    const wCobble = onRoad * (0.38 + 0.62 * inSquare);
    const wRoadDirt = onRoad * (1.0 - wCobble * 0.72);
    const wVerge = THREE.MathUtils.smoothstep(rDist, 2.3, 3.4) * (1.0 - THREE.MathUtils.smoothstep(rDist, 4.1, 6.2));
    const wScorch = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 7.5, z + 4.2), 3.0, 8.5)) * 0.92;
    const wMud = Math.min(1.0, wRoadDirt * 0.95 + wVerge * 0.85 + wScorch);
    const forestMask = THREE.MathUtils.smoothstep(Math.hypot(x, z), 15.5, 26.0) * (1.0 - onRoad);
    const wForest = Math.min(1.0, forestMask * (0.55 + 0.45 * n));
    const wRock = THREE.MathUtils.smoothstep(1.0 - getTerrainNormal(x, z).y, 0.09, 0.25);
    splat[i * 4] = wCobble;
    splat[i * 4 + 1] = wMud;
    splat[i * 4 + 2] = wForest;
    splat[i * 4 + 3] = wRock;
  }
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  geo.computeVertexNormals();

  const mat = attachTerrainMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.42,
  }), { grassD, forestD, cobbleD, mudD, rockD, grassN, cobbleN, grassA, forestA, cobbleA, mudA, rockA }, quality);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// ============================================================================
// 6. WEATHERED EUROPEAN VILLAGE ARCHITECTURE (COHESIVE WITH ABRAMS REALISM)
// ============================================================================
function buildModularBuilding(kitRoot, roofMat, gableMat, stoneMat, opts) {
  const { baysX = 3, baysZ = 2, stories = 2, isFactory = false, damaged = false, tint = 0x7c766b, chimney = true } = opts;
  const group = new THREE.Group();
  const findPart = (name) => {
    const f = kitRoot.getObjectByName(name);
    if (!f) return null;
    const c = f.clone(true);
    c.position.set(0, 0, 0);
    c.rotation.set(0, 0, 0);
    return c;
  };
  const BAY = 3.0, W = baysX * BAY, D = baysZ * BAY, H = stories * BAY;

  function placeWallSide(count, sideX, sideZ, rotY, isFront) {
    const sideGroup = new THREE.Group();
    sideGroup.position.set(sideX, 0, sideZ);
    sideGroup.rotation.y = rotY;
    for (let floor = 0; floor < stories; floor++) {
      for (let b = 0; b < count; b++) {
        if (damaged && floor === stories - 1 && b === 0 && isFront) continue;
        const bayGroup = new THREE.Group();
        bayGroup.position.set((b + 1) * BAY - (count * BAY) / 2, floor * BAY, 0);
        const isDoorBay = isFront && floor === 0 && b === Math.floor(count / 2);
        const wall = findPart(isDoorBay ? 'wall_door_centered_large_01' : (floor === 0 ? 'wall_window_centered_large_01' : 'wall_window_centered_large_02')) || findPart('wall_standard_standard_01');
        const ins = findPart(isDoorBay ? 'door_centered_large_01' : (floor === 0 ? 'window_centered_large_01' : 'window_centered_large_02'));
        if (wall) bayGroup.add(wall);
        if (ins) bayGroup.add(ins);
        if (!isFactory) {
          if (floor === 0) { const dado = findPart('dado_standard_standard_01'); if (dado) bayGroup.add(dado); }
          const corn = findPart('cornice_standard_standard_01');
          if (corn) { corn.position.y = BAY - 0.1; bayGroup.add(corn); }
          if (floor === stories - 1) { const crown = findPart('crown_standard_standard_01'); if (crown) { crown.position.y = BAY; bayGroup.add(crown); } }
          if (b === 0) { const pier = findPart('wall_pier_standard_01'); if (pier) { pier.position.x = -BAY; bayGroup.add(pier); } }
        } else {
          const corn = findPart('cornice02_standard_standard_01');
          if (corn) { corn.position.y = BAY - 0.08; bayGroup.add(corn); }
        }
        sideGroup.add(bayGroup);
      }
    }
    group.add(sideGroup);
  }

  placeWallSide(baysX, 0, D / 2, 0, true);
  placeWallSide(baysX, 0, -D / 2, Math.PI, false);
  placeWallSide(baysZ, W / 2, 0, Math.PI / 2, false);
  placeWallSide(baysZ, -W / 2, 0, -Math.PI / 2, false);

  // Dark weathered stone foundation plinth so building grounds cleanly into uneven slopes
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.35, 1.4, D + 0.35), stoneMat);
  plinth.position.y = -0.58;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Interior dark core (prevents light leaks through windows/damage)
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.32, H - 0.25, D - 0.32),
    new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.98 })
  );
  core.position.y = (H - 0.25) / 2;
  group.add(core);

  // Pitched European roof with overhanging eaves + stone/brick chimney
  const ridgeH = Math.min(2.6, D * 0.40);
  const slopeLen = Math.hypot(D / 2 + 0.42, ridgeH);
  const slopeAng = Math.atan2(ridgeH, D / 2 + 0.42);
  const roofW = damaged ? W * 0.68 : W + 0.65;
  const roofOffX = damaged ? W * 0.16 : 0;

  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.16, slopeLen), roofMat);
    panel.position.set(roofOffX, H + ridgeH / 2 - 0.04, s * (D / 4 + 0.14));
    panel.rotation.x = s * slopeAng;
    panel.castShadow = true;
    panel.receiveShadow = true;
    group.add(panel);
  }
  // Ridge cap beam
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.08, 0.22, 0.28), stoneMat);
  ridgeCap.position.set(roofOffX, H + ridgeH + 0.02, 0);
  ridgeCap.castShadow = true;
  group.add(ridgeCap);

  // Gable triangles
  const gShape = new THREE.Shape();
  gShape.moveTo(-D / 2, 0); gShape.lineTo(D / 2, 0); gShape.lineTo(0, ridgeH); gShape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(gShape, { depth: 0.24, bevelEnabled: false });
  for (const sx of [-1, 1]) {
    if (damaged && sx === -1) continue;
    const gable = new THREE.Mesh(gGeo, gableMat);
    gable.rotation.y = Math.PI / 2;
    gable.position.set(sx * (W / 2 - 0.12), H - 0.05, 0);
    gable.castShadow = true;
    gable.receiveShadow = true;
    group.add(gable);
  }

  // Weathered masonry chimney stack
  if (chimney) {
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.85, 0.72), stoneMat);
    ch.position.set(roofOffX + (damaged ? 0.8 : -W * 0.24), H + ridgeH - 0.25, -0.45);
    ch.castShadow = true;
    ch.receiveShadow = true;
    group.add(ch);
    const chCap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.14, 0.86), stoneMat);
    chCap.position.set(ch.position.x, ch.position.y + 0.96, ch.position.z);
    group.add(chCap);
  }

  // Apply cohesive weathering/desaturation to all facade meshes
  weatherBuildingClone(group, tint, 0.87, 0.34);
  // Restore roof & stone plinth materials after weathering pass
  return group;
}

// Stone courtyard walls & weathered wooden paddock fences (Sudden Strike 4 / CoH3 village detail)
function addStoneWall(x1, z1, x2, z2, mat, height = 1.35) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
  const ang = Math.atan2(z2 - z1, x2 - x1);
  const g = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(len, height, 0.38), mat);
  wall.position.y = height / 2 - 0.12;
  wall.castShadow = true; wall.receiveShadow = true;
  g.add(wall);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.08, 0.12, 0.48), mat);
  cap.position.y = height - 0.08;
  cap.castShadow = true; cap.receiveShadow = true;
  g.add(cap);
  // End stone pillars
  for (const s of [-0.5, 0.5]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.52, height + 0.22, 0.52), mat);
    pil.position.set(s * len, (height + 0.22) / 2 - 0.12, 0);
    pil.castShadow = true; pil.receiveShadow = true;
    g.add(pil);
  }
  g.position.set(mx, getTerrainHeight(mx, mz), mz);
  g.rotation.y = -ang;
  scene.add(g);
}

function addWoodenFence(x1, z1, x2, z2, woodMat) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const posts = Math.max(2, Math.round(len / 2.2) + 1);
  const g = new THREE.Group();
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const px = THREE.MathUtils.lerp(x1, x2, t);
    const pz = THREE.MathUtils.lerp(z1, z2, t);
    const py = getTerrainHeight(px, pz);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.12, 0.11), woodMat);
    post.position.set(px, py + 0.50, pz);
    post.rotation.z = (hash2(px, pz) - 0.5) * 0.06;
    post.castShadow = true; post.receiveShadow = true;
    g.add(post);
  }
  const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
  const my = (getTerrainHeight(x1, z1) + getTerrainHeight(x2, z2)) * 0.5;
  const ang = Math.atan2(z2 - z1, x2 - x1);
  for (const ry of [0.36, 0.78]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.075, 0.045), woodMat);
    rail.position.set(mx, my + ry, mz);
    rail.rotation.y = -ang;
    rail.castShadow = true; rail.receiveShadow = true;
    g.add(rail);
  }
  scene.add(g);
}

// ============================================================================
// 7. SOFT DUSTY BATTLEFIELD SMOKE, FIRE, MUZZLE BLAST & TRACERS (ZERO BLACK DOTS!)
// ============================================================================
class CombatVFX {
  constructor(texs) {
    this.texSmoke = texs.smoke;
    this.texFire = texs.fire;
    this.texFlash = texs.flash;
    this.texCrater = texs.crater;
    this.particles = [];
    this.tracers = [];
    // Fixed light count avoids recompiling scene material variants per flash.
    this.lights = Array.from({ length: quality.lights }, () => {
      const light = new THREE.PointLight(0xffb858, 0, 26, 1.5);
      scene.add(light);
      return { light, age: 0, life: 0, intensity: 0 };
    });
    this.debris = [];
    this.craters = [];
    this.group = new THREE.Group();
    vfxScene.add(this.group);
    this.decalGroup = new THREE.Group();
    scene.add(this.decalGroup);
    vfxScene.add(new THREE.AmbientLight(0xffffff, 0.9));
    this.debrisGeo = new THREE.DodecahedronGeometry(0.11, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x6a6359, roughness: 0.94 });
  }

  removeParticle(index) {
    const p = this.particles[index];
    this.group.remove(p.sp); p.mat.dispose(); this.particles.splice(index, 1);
  }

  pulseLight(pos, color, intensity, distance, life) {
    let slot = this.lights.find(l => l.life <= 0);
    if (!slot) slot = this.lights.reduce((a, b) => a.light.intensity <= b.light.intensity ? a : b);
    slot.light.color.setHex(color);
    slot.light.position.copy(pos);
    slot.light.intensity = intensity;
    slot.light.distance = distance;
    slot.age = 0; slot.life = life; slot.intensity = intensity;
  }

  spawnSprite(tex, pos, vel, size0, size1, life, colorHex, opacity, additive = false, drag = 0.96, rise = 0.45, priority = additive ? 2 : 1) {
    const slot = particleSlot(this.particles, priority, quality);
    if (slot === -2) return;
    if (slot >= 0) this.removeParticle(slot);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(pos);
    sp.scale.setScalar(size0);
    mat.rotation = random() * Math.PI * 2;
    this.group.add(sp);
    this.particles.push({
      sp, mat, vel: vel.clone(), size0, size1, life, age: 0, maxOpacity: opacity, drag, rise, priority, additive,
      rotSpeed: (random() - 0.5) * 0.45,
    });
  }

  spawnMuzzleBlast(pos, dir, isCannon = true) {
    if (isCannon) {
      // Sudden Strike 4 style sharp golden-white muzzle blast + wide warm ground dust shockwave
      this.spawnSprite(this.texFlash, pos.clone().addScaledVector(dir, 0.35), dir.clone().multiplyScalar(2.4), 1.8, 3.9, 0.14, 0xfff3cc, 1.0, true, 0.85, 0);
      this.spawnSprite(this.texFire, pos.clone().addScaledVector(dir, 0.7), dir.clone().multiplyScalar(3.6), 1.3, 3.2, 0.22, 0xffae44, 0.92, true, 0.88, 0.15);
      // Forward muzzle smoke puff (warm dusty tan-grey)
      for (let i = 0; i < detailCount(10); i++) {
        const spread = new THREE.Vector3((random() - 0.5) * 2.2, random() * 0.9, (random() - 0.5) * 2.2);
        this.spawnSprite(this.texSmoke, pos.clone().addScaledVector(dir, 0.8 + random() * 1.1),
          dir.clone().multiplyScalar(3.0 + random() * 2.5).add(spread),
          1.2, 4.6 + random() * 1.8, 2.2 + random() * 1.4, 0xc4baaa, 0.44, false, 0.92, 0.45);
      }
      // Ground dust shockwave kicked up under the cannon barrel
      const groundPos = pos.clone();
      groundPos.y = getTerrainHeight(pos.x, pos.z) + 0.35;
      const dustCount = detailCount(12);
      for (let i = 0; i < dustCount; i++) {
        const a = (i / dustCount) * Math.PI * 2 + random() * 0.3;
        const spd = 2.6 + random() * 2.0;
        this.spawnSprite(this.texSmoke, groundPos.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, 0.1, Math.sin(a) * 0.7)),
          new THREE.Vector3(Math.cos(a) * spd, 0.4 + random() * 0.5, Math.sin(a) * spd),
          1.4, 5.2, 2.4 + random() * 1.1, 0xb8aa94, 0.38, false, 0.90, 0.28);
      }
      this.pulseLight(pos.clone().addScaledVector(dir, 1.2), 0xffb858, 18, 26, 0.22);
    } else {
      // M4A1 / Coax crisp golden flash
      this.spawnSprite(this.texFlash, pos, dir.clone().multiplyScalar(0.8), 0.34, 0.78, 0.06, 0xffe498, 0.95, true, 0.9, 0);
      this.spawnSprite(this.texSmoke, pos, new THREE.Vector3(0.3, 0.4, -0.2), 0.28, 1.0, 0.75, 0xc8bfb2, 0.22, false, 0.95, 0.35);
    }
  }

  removeTracer(index) {
    const tr = this.tracers[index];
    this.group.remove(tr.mesh); tr.mesh.geometry.dispose(); tr.mesh.material.dispose();
    this.tracers.splice(index, 1);
  }

  spawnTracer(start, end, isHeavy = false) {
    if (this.tracers.length >= quality.tracers) {
      if (!isHeavy) return;
      const lightIndex = this.tracers.findIndex(t => !t.isHeavy);
      this.removeTracer(lightIndex >= 0 ? lightIndex : 0);
    }
    const dir = new THREE.Vector3().subVectors(end, start);
    const dist = dir.length();
    if (dist < 0.001) return;
    dir.normalize();
    const len = isHeavy ? 3.2 : 1.7;
    const rad = isHeavy ? 0.055 : 0.022;
    const geo = new THREE.CylinderGeometry(rad, rad * 0.45, len, 6);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: isHeavy ? 0xffe49a : 0xffcc66,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(start);
    m.lookAt(end);
    this.group.add(m);
    this.tracers.push({ mesh: m, dir, speed: isHeavy ? 88 : 118, dist, traveled: 0, isHeavy, end: end.clone() });
  }

  spawnExplosion(pos, scale = 1.0, addCrater = true) {
    // Bright, short-lived fiery explosion core
    this.spawnSprite(this.texFlash, pos.clone().add(new THREE.Vector3(0, 0.9, 0)), new THREE.Vector3(0, 0.8, 0), 2.4 * scale, 6.2 * scale, 0.20, 0xfff0c0, 1.0, true, 0.88, 0.3);
    for (let i = 0; i < detailCount(6); i++) {
      const off = new THREE.Vector3((random() - 0.5) * 1.3 * scale, 0.5 + random() * 1.1 * scale, (random() - 0.5) * 1.3 * scale);
      this.spawnSprite(this.texFire, pos.clone().add(off),
        new THREE.Vector3((random() - 0.5) * 2.2, 2.0 + random() * 2.2, (random() - 0.5) * 2.2),
        1.5 * scale, 4.4 * scale, 0.55 + random() * 0.35, i % 2 === 0 ? 0xff9a2e : 0xffc855, 0.95, true, 0.92, 0.6);
    }
    // Soft sunlit dusty warm-grey billowing smoke clouds (CoH3 style — NO harsh black dots!)
    const smokeTints = [0xbdb4a5, 0xa59c8e, 0xc9c0b0, 0x8f8679, 0x777067];
    for (let i = 0; i < detailCount(10); i++) {
      const off = new THREE.Vector3((random() - 0.5) * 2.2 * scale, 0.5 + random() * 1.5 * scale, (random() - 0.5) * 2.2 * scale);
      const col = smokeTints[i % smokeTints.length];
      this.spawnSprite(this.texSmoke, pos.clone().add(off),
        new THREE.Vector3(0.9 + (random() - 0.5) * 2.2, 1.1 + random() * 1.6, -0.4 + (random() - 0.5) * 2.0),
        2.8 * scale, (9.2 + random() * 3.5) * scale, 5.5 + random() * 3.0, col, 0.58, false, 0.95, 0.38);
    }
    // Ground dust blast ring
    const blastDustCount = detailCount(6);
    for (let i = 0; i < blastDustCount; i++) {
      const a = (i / blastDustCount) * Math.PI * 2;
      this.spawnSprite(this.texSmoke, pos.clone().add(new THREE.Vector3(Math.cos(a) * 1.0, 0.35, Math.sin(a) * 1.0)),
        new THREE.Vector3(Math.cos(a) * 3.8 * scale, 0.45, Math.sin(a) * 3.8 * scale),
        1.6 * scale, 5.5 * scale, 2.8 + random() * 1.0, 0xb8ab96, 0.36, false, 0.90, 0.2);
    }
    // Soft warm dust embers rising from blast (NO dark dodecahedron dots!)
    for (let i = 0; i < detailCount(4); i++) {
      this.spawnSprite(this.texFire, pos.clone().add(new THREE.Vector3((random() - 0.5) * 1.2, 0.6 + random() * 0.8, (random() - 0.5) * 1.2)),
        new THREE.Vector3((random() - 0.5) * 1.8, 1.8 + random() * 1.5, (random() - 0.5) * 1.8),
        0.7 * scale, 1.9 * scale, 0.45, 0xffb84d, 0.85, true, 0.92, 0.4);
    }
    this.pulseLight(pos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xff8e30, 26 * scale, 30, 0.45);

    if (addCrater) {
      if (this.craters.length >= quality.craters) {
        const old = this.craters.shift();
        this.decalGroup.remove(old); old.geometry.dispose(); old.material.dispose();
      }
      const cGeo = new THREE.PlaneGeometry(3.4 * scale, 3.4 * scale, 6, 6);
      cGeo.rotateX(-Math.PI / 2);
      const cMat = new THREE.MeshStandardMaterial({ map: this.texCrater, transparent: true, opacity: 0.85, depthWrite: false, roughness: 0.98, polygonOffset: true, polygonOffsetFactor: -2 });
      const cm = new THREE.Mesh(cGeo, cMat);
      const yaw = random() * Math.PI * 2;
      projectContactShadow({ mesh: cm, local: cGeo.attributes.position.array.slice() }, pos.x, pos.z, yaw, getTerrainHeight);
      cGeo.computeVertexNormals(); cGeo.computeBoundingSphere();
      cm.receiveShadow = true;
      this.decalGroup.add(cm);
      this.craters.push(cm);
    }
  }

  // Continuous CoH3-style billowing sunlit dusty smoke & flickering fire at burning strongpoint
  spawnAmbientFireAndSmoke(pos, dt) {
    if (random() < dt * 10) {
      this.spawnSprite(this.texFire,
        pos.clone().add(new THREE.Vector3((random() - 0.5) * 0.85, 0.35 + random() * 0.35, (random() - 0.5) * 0.85)),
        new THREE.Vector3(0.25 + (random() - 0.5) * 0.4, 1.3 + random() * 0.9, -0.15 + (random() - 0.5) * 0.4),
        0.9, 2.2, 0.65 + random() * 0.3, random() > 0.35 ? 0xff9a28 : 0xffd260, 0.92, true, 0.95, 0.4, 0);
    }
    if (random() < dt * 5.2) {
      const tints = [0xa89f92, 0x938a7e, 0xbab1a3, 0x7b746b];
      this.spawnSprite(this.texSmoke,
        pos.clone().add(new THREE.Vector3((random() - 0.5) * 1.1, 1.0, (random() - 0.5) * 1.1)),
        new THREE.Vector3(1.15 + (random() - 0.5) * 0.5, 1.15 + random() * 0.65, -0.55 + (random() - 0.5) * 0.5),
        1.8, 7.6 + random() * 2.8, 5.2 + random() * 2.2, tints[Math.floor(random() * tints.length)], 0.38, false, 0.985, 0.25, 0);
    }
  }

  // Drifting sunlit battlefield haze clouds across the square (CoH3 atmosphere)
  spawnDriftingDustHaze(pos, dt) {
    if (random() < dt * 1.8) {
      this.spawnSprite(this.texSmoke,
        pos.clone().add(new THREE.Vector3((random() - 0.5) * 7.0, 0.7 + random() * 1.2, (random() - 0.5) * 6.0)),
        new THREE.Vector3(1.25, 0.22 + random() * 0.25, -0.45),
        3.5, 9.8, 6.5 + random() * 2.5, 0xc8bfb0, 0.24, false, 0.99, 0.08, 0);
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.removeParticle(i); continue;
      }
      const t = p.age / p.life;
      p.vel.multiplyScalar(Math.pow(p.drag, dt * 60));
      p.vel.y += p.rise * dt;
      p.sp.position.addScaledVector(p.vel, dt);
      p.sp.scale.setScalar(THREE.MathUtils.lerp(p.size0, p.size1, Math.pow(t, 0.65)));
      p.mat.rotation += p.rotSpeed * dt;
      const fadeIn = Math.min(1, t * (p.additive ? 12 : 5));
      const fadeOut = Math.pow(1 - t, p.additive ? 1.08 : 1.35);
      p.mat.opacity = p.maxOpacity * fadeIn * fadeOut;
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      const step = tr.speed * dt;
      tr.mesh.position.addScaledVector(tr.dir, step);
      tr.traveled += step;
      if (tr.traveled >= tr.dist) {
        if (tr.isHeavy) this.spawnExplosion(tr.end, 1.05, true);
        else this.spawnSprite(this.texSmoke, tr.end, new THREE.Vector3(0.4, 0.9, -0.2), 0.55, 1.9, 1.1, 0xbdb3a3, 0.42, false, 0.93, 0.35);
        this.removeTracer(i);
      }
    }
    for (const l of this.lights) {
      if (l.life <= 0) continue;
      l.age += dt;
      if (l.age >= l.life) { l.light.intensity = 0; l.life = 0; continue; }
      l.light.intensity = l.intensity * Math.pow(1 - l.age / l.life, 2);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      if (d.age >= d.life) { this.group.remove(d.mesh); this.debris.splice(i, 1); continue; }
      d.vel.y -= 13.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      const gy = getTerrainHeight(d.mesh.position.x, d.mesh.position.z) + 0.06;
      if (d.mesh.position.y < gy) { d.mesh.position.y = gy; d.vel.y *= -0.3; d.vel.x *= 0.6; d.vel.z *= 0.6; }
      d.mesh.rotation.x += 5 * dt; d.mesh.rotation.z += 4 * dt;
    }
  }
}

// ============================================================================
// 8. WEB AUDIO COMBAT SFX
// ============================================================================
class CombatAudio {
  constructor() { this.ctx = null; this.enabled = false; }
  toggle() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.enabled = !this.enabled;
    return this.enabled;
  }
  playCannon() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.42);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.55);
  }
  playRifle() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.10, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.018));
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1350;
    const g = this.ctx.createGain(); g.gain.value = 0.16;
    src.connect(f).connect(g).connect(this.ctx.destination); src.start(now);
  }
}
const audio = new CombatAudio();

// ============================================================================
// 9. CAMERA PRESETS (FRAMED LIKE SUDDEN STRIKE 4 & COMPANY OF HEROES 3)
// ============================================================================
const CAM_PRESETS = {
  overview: { pos: new THREE.Vector3(-18.5, 21.5, 21.5), target: new THREE.Vector3(1.8, 1.0, -1.5) },
  tank:     { pos: new THREE.Vector3(-10.8, 3.5, 6.2),   target: new THREE.Vector3(-1.2, 1.7, -1.0) },
  squad:    { pos: new THREE.Vector3(4.8, 2.35, 7.8),    target: new THREE.Vector3(3.1, 1.15, 4.1) },
  village:  { pos: new THREE.Vector3(-7.5, 12.5, 15.8),  target: new THREE.Vector3(5.2, 2.2, -4.8) },
  combat:   { pos: new THREE.Vector3(-4.8, 10.2, 11.8),  target: new THREE.Vector3(7.2, 1.8, -4.8) },
};
let camLerp = null;
function setCamera(name, instant = false) {
  const p = CAM_PRESETS[name]; if (!p) return;
  document.querySelectorAll('.cam-btn').forEach(b => b.classList.toggle('active', b.dataset.cam === name));
  if (instant) { camera.position.copy(p.pos); controls.target.copy(p.target); controls.update(); camLerp = null; }
  else camLerp = { pos: p.pos.clone(), target: p.target.clone(), t: 0 };
}

// ============================================================================
// 10. MAIN SCENE ASSEMBLY
// ============================================================================
let vfx, abramsRig, squadUnits = [], mixers = [], totalTriangles = 0;
let burningPos = new THREE.Vector3(8.2, 0.2, -5.2);
let burningLight = null;
let contactTexture = null;
let ready = false;
function addContact(x, z, yaw, rx, rz, opacity = quality.contactOpacity) {
  if (!contactTexture) contactTexture = makeContactTexture();
  const contact = createContactShadow(contactTexture, opacity, rx, rz);
  projectContactShadow(contact, x, z, yaw, getTerrainHeight);
  vfxScene.add(contact.mesh);
  return contact;
}

async function init() {
  setProgress(8, 'Loading European HDRI sky & rutted PBR terrain...');
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdrTex = await new Promise((res, rej) => rgbeLoader.load('./assets/hdri/environment.hdr', res, undefined, rej));
  const envRT = pmrem.fromEquirectangular(hdrTex);
  scene.environment = envRT.texture;
  // Keep environment reflections subtle so sunlit vs shadow contrast pops like CoH3/Sudden Strike 4
  scene.environmentIntensity = 0.72;
  hdrTex.dispose(); pmrem.dispose();

  await buildTerrain();

  setProgress(24, 'Loading Abrams M1A2 SEPv3, Cougar MRAP & NATO Infantry...');
  const [abramsGltf, mrapGltf, natoSoldierGltf, m4Gltf, vfxSmoke, vfxFire, vfxFlash, vfxCrater] = await Promise.all([
    loadGLB('./demo/assets/abrams_m1a2.glb'),
    loadGLB('./assets/models/recon_mrap.glb'),
    loadGLB('./demo/assets/soldier_nato_opt.glb'),
    loadGLB('./demo/assets/m4a1_carbine.glb'),
    loadTex('./demo/assets/vfx_smoke_dusty.png', true),
    loadTex('./demo/assets/vfx_fire_flame.png', true),
    loadTex('./assets/textures/vfx_flash.png', true),
    loadTex('./assets/textures/vfx_crater.png', true),
  ]);

  setProgress(52, 'Loading European architecture, sandbags & modern battlefield props...');
  const [
    aptGltf, facGltf, fortGltf, barrierGltf, sandbagsGltf, poleGltf,
    crateGltf, ammoGltf, barrelGltf, jerryGltf,
    clayRoofD, clayRoofN, clayRoofA, slateRoofD, slateRoofN, slateRoofA,
    stoneD, stoneN, stoneA, barkD, barkN,
  ] = await Promise.all([
    loadGLB('./demo/assets/ph_apartments_facade.glb'),
    loadGLB('./demo/assets/ph_factory_facade.glb'),
    loadGLB('./demo/assets/ph_fort.glb'),
    loadGLB('./demo/assets/ph_barrier.glb'),
    loadGLB('./demo/assets/g3d_sandbags.glb'),
    loadGLB('./demo/assets/g3d_utility_pole.glb'),
    loadGLB('./demo/assets/ph_crate.glb'),
    loadGLB('./demo/assets/ph_ammo_box.glb'),
    loadGLB('./demo/assets/ph_barrel.glb'),
    loadGLB('./demo/assets/ph_jerrycan.glb'),
    loadTex('./assets/textures/clay_roof_tiles_02_diff.jpg', true, 3),
    loadTex('./assets/textures/clay_roof_tiles_02_nor.jpg', false, 3),
    loadTex('./assets/textures/clay_roof_tiles_02_arm.jpg', false, 3),
    loadTex('./assets/textures/grey_roof_tiles_02_diff.jpg', true, 3),
    loadTex('./assets/textures/grey_roof_tiles_02_nor.jpg', false, 3),
    loadTex('./assets/textures/grey_roof_tiles_02_arm.jpg', false, 3),
    loadTex('./assets/textures/castle_wall_slates_diff.jpg', true, 2),
    loadTex('./assets/textures/castle_wall_slates_nor.jpg', false, 2),
    loadTex('./assets/textures/castle_wall_slates_arm.jpg', false, 2),
    loadTex('./assets/textures/bark_diff.jpg', true, 2),
    loadTex('./assets/textures/bark_nor.jpg', false, 2),
  ]);

  setProgress(76, 'Loading dense broadleaf trees, sunlit hedgerows & woodland foliage...');
  const [treeGltf, oakGltf, shrubGltf, rockGltf, fernGltf, grassGltf, stumpGltf, trunkGltf, branchGltf] = await Promise.all([
    quality.heroTrees > 0 ? loadGLB('./demo/assets/ph_tree_broadleaf.glb') : Promise.resolve(null),
    loadGLB('./assets/models/oak_tree.glb'),
    loadGLB('./assets/models/shrub_01.glb'),
    loadGLB('./demo/assets/ph_rock_moss.glb'),
    loadGLB('./demo/assets/ph_fern.glb'),
    loadGLB('./demo/assets/ph_grass.glb'),
    loadGLB('./demo/assets/ph_stump.glb'),
    loadGLB('./demo/assets/ph_dead_trunk.glb'),
    loadGLB('./demo/assets/ph_branches.glb'),
  ]);

  vfx = new CombatVFX({ smoke: vfxSmoke, fire: vfxFire, flash: vfxFlash, crater: vfxCrater });

  // Shared weathered European materials (NO bright orange, NO clean plastic!)
  const agedTerracottaRoof = new THREE.MeshStandardMaterial({
    map: clayRoofD, normalMap: clayRoofN, roughnessMap: clayRoofA, aoMap: clayRoofA,
    color: 0x8f6b56, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.30,
  });
  const agedSlateRoof = new THREE.MeshStandardMaterial({
    map: slateRoofD, normalMap: slateRoofN, roughnessMap: slateRoofA, aoMap: slateRoofA,
    color: 0x5c626a, roughness: 0.86, metalness: 0.08, envMapIntensity: 0.32,
  });
  const weatheredStoneMat = new THREE.MeshStandardMaterial({
    map: stoneD, normalMap: stoneN, roughnessMap: stoneA, aoMap: stoneA,
    color: 0x9c9487, roughness: 0.91, metalness: 0.02, envMapIntensity: 0.30,
  });
  const gablePlasterMat = new THREE.MeshStandardMaterial({
    map: stoneD, normalMap: stoneN, color: 0x91897d, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.28,
  });
  const weatheredWoodMat = new THREE.MeshStandardMaterial({
    map: barkD, normalMap: barkN, color: 0x6b5a47, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.28,
  });

  // --------------------------------------------------------------------------
  // A. COHESIVE WEATHERED EUROPEAN VILLAGE BLOCKS (8 BUILDINGS + COURTYARDS)
  // --------------------------------------------------------------------------
  const buildings = [
    // NW block — weathered stone/ochre townhouse + adjoining stone outbuilding
    { kit: aptGltf.scene, roof: agedSlateRoof,      opts: { baysX: 3, baysZ: 2, stories: 2, tint: 0xa69f93 }, x: -11.8, z: -8.6,  rot: 0.04 },
    // NE block — soot-stained brick hall + battle-damaged corner townhouse
    { kit: facGltf.scene, roof: agedSlateRoof,      opts: { baysX: 4, baysZ: 2, stories: 2, isFactory: true, tint: 0x9c8879 }, x: 0.8,   z: -12.6, rot: -0.02 },
    { kit: aptGltf.scene, roof: agedTerracottaRoof, opts: { baysX: 2, baysZ: 2, stories: 2, damaged: true, tint: 0x999084 }, x: 11.4,  z: -10.8, rot: -0.14 },
    // SW block — weathered European plaster cottage + rear barn
    { kit: aptGltf.scene, roof: agedSlateRoof,      opts: { baysX: 3, baysZ: 2, stories: 2, tint: 0xaba294 }, x: -11.8, z: 10.6,  rot: Math.PI + 0.03 },
    { kit: facGltf.scene, roof: agedTerracottaRoof, opts: { baysX: 2, baysZ: 2, stories: 1, isFactory: true, tint: 0x9a897b }, x: -19.2, z: 12.2,  rot: Math.PI / 2 },
    // SE block — European farmhouse flanking the lane
    { kit: facGltf.scene, roof: agedTerracottaRoof, opts: { baysX: 3, baysZ: 2, stories: 2, isFactory: true, tint: 0x9c8b7d }, x: 14.5,  z: 10.8,  rot: Math.PI - 0.08 },
  ];
  for (const b of buildings) {
    const m = buildModularBuilding(b.kit, b.roof, gablePlasterMat, weatheredStoneMat, b.opts);
    m.position.set(b.x, getTerrainHeight(b.x, b.z) - 0.08, b.z);
    m.rotation.y = b.rot;
    scene.add(m);
  }

  // Ruined stone fort archway & masonry courtyard walls at the damaged NE corner
  const fortArch = fortGltf.scene.getObjectByName('modular_fort_01_doorway_arch')?.clone(true);
  const fortWall = fortGltf.scene.getObjectByName('modular_fort_01_wall_02')?.clone(true);
  const fortCorner = fortGltf.scene.getObjectByName('modular_fort_01_wall_01')?.clone(true);
  if (fortArch) {
    fortArch.scale.setScalar(0.82);
    fortArch.position.set(10.8, getTerrainHeight(10.8, -6.4) - 0.05, -6.4);
    fortArch.rotation.y = -0.18;
    weatherBuildingClone(fortArch, 0x827d73, 0.92, 0.30);
    scene.add(fortArch);
  }
  if (fortWall) {
    fortWall.scale.setScalar(0.75);
    fortWall.position.set(6.4, getTerrainHeight(6.4, -7.2) - 0.08, -7.2);
    fortWall.rotation.y = 0.08;
    weatherBuildingClone(fortWall, 0x7a756b, 0.92, 0.30);
    scene.add(fortWall);
  }
  if (fortCorner) {
    fortCorner.scale.setScalar(0.68);
    fortCorner.position.set(-7.2, getTerrainHeight(-7.2, -5.2) - 0.08, -5.2);
    fortCorner.rotation.y = Math.PI / 2;
    weatherBuildingClone(fortCorner, 0x7e786e, 0.92, 0.30);
    scene.add(fortCorner);
  }

  // Continuous village stone courtyard walls & wooden paddock fences framing the lanes
  addStoneWall(-16.8, -5.0, -7.8, -5.0, weatheredStoneMat, 1.35);
  addStoneWall(-6.5, -13.5, -6.5, -5.6, weatheredStoneMat, 1.35);
  addStoneWall(14.0, -6.0, 23.0, -6.0, weatheredStoneMat, 1.25);
  addStoneWall(-17.0, 6.2, -7.6, 6.2, weatheredStoneMat, 1.25);
  addWoodenFence(-26.0, -4.8, -17.2, -4.8, weatheredWoodMat);
  addWoodenFence(-26.0, 5.8, -17.4, 5.8, weatheredWoodMat);
  addWoodenFence(5.2, 6.4, 13.8, 6.4, weatheredWoodMat);
  addWoodenFence(18.5, 5.6, 28.0, 5.6, weatheredWoodMat);
  addWoodenFence(-5.4, 14.2, -5.4, 24.5, weatheredWoodMat);
  addWoodenFence(5.2, 13.2, 5.2, 24.5, weatheredWoodMat);

  // --------------------------------------------------------------------------
  // B. MODERN UTILITY POLES WITH SAGGING OVERHEAD WIRES (CRISP LONG SHADOWS!)
  // --------------------------------------------------------------------------
  const poleBBox = new THREE.Box3().setFromObject(poleGltf.scene);
  const poleH = Math.max(0.1, poleBBox.max.y - poleBBox.min.y);
  const poleScale = 7.4 / poleH;
  const polePositions = [
    [-21.5, -4.4], [-9.2, -4.6], [5.8, -4.9], [19.2, -4.6],
    [-4.6, 10.5], [-4.4, 22.5],
  ];
  const poleTops = [];
  for (let i = 0; i < polePositions.length; i++) {
    const [px, pz] = polePositions[i];
    const py = getTerrainHeight(px, pz);
    const pole = poleGltf.scene.clone(true);
    pole.scale.setScalar(poleScale);
    pole.position.set(px, py - poleBBox.min.y * poleScale - 0.15, pz);
    pole.rotation.y = i < 4 ? Math.PI / 2 : 0;
    enableShadows(pole, true, true, 0.35);
    scene.add(pole);
    poleTops.push(new THREE.Vector3(px, py + 6.5, pz));
  }
  // Thin sagging utility wires along the E-W road poles
  const wireMat = new THREE.LineBasicMaterial({ color: 0x201e1c, transparent: true, opacity: 0.72 });
  for (let i = 0; i < 3; i++) {
    for (const offZ of [-0.55, 0.55]) {
      const a = poleTops[i].clone().add(new THREE.Vector3(0, 0, offZ));
      const b = poleTops[i + 1].clone().add(new THREE.Vector3(0, 0, offZ));
      const mid = a.clone().lerp(b, 0.5); mid.y -= 0.48;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(14)), wireMat));
    }
  }

  // --------------------------------------------------------------------------
  // C. M1A2 SEPv3 ABRAMS TANK (255k TRIS — ARTICULATED TURRET & SUSPENSION)
  // --------------------------------------------------------------------------
  const abramsRoot = abramsGltf.scene;
  enableShadows(abramsRoot, true, true, 0.55);
  const abramsPivot = new THREE.Group();
  const tankChassis = new THREE.Group();
  abramsPivot.add(tankChassis);
  const abramsModelWrap = new THREE.Group();
  abramsModelWrap.scale.setScalar(0.95);
  abramsModelWrap.add(abramsRoot);
  tankChassis.add(abramsModelWrap);

  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 0, 0);
  abramsRoot.add(turretPivot);
  const turretParts = [];
  abramsRoot.traverse((c) => {
    if (c.isMesh && /Turret|Gun|Barrel|M2|M240|CROWS|Loader|Commander|Smoke|Antenna|Basket|Mantlet|Optic|CITV|Hatch/i.test(c.name)) {
      turretParts.push(c);
    }
  });
  for (const tp of turretParts) turretPivot.attach(tp);

  const tankX = -4.2, tankZ = 0.6;
  abramsPivot.position.set(tankX, getTerrainHeight(tankX, tankZ) + 0.02, tankZ);
  abramsPivot.rotation.y = 1.28;
  const nT = getTerrainNormal(tankX, tankZ);
  abramsPivot.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nT));
  scene.add(abramsPivot);
  addContact(tankX, tankZ, 1.28, 2.7, 4.6);
  abramsRig = {
    pivot: abramsPivot, chassis: tankChassis, turret: turretPivot,
    baseYaw: 0.24, recoil: 0, pitchImpulse: 0, rollImpulse: 0,
    muzzleLocal: new THREE.Vector3(0, 2.18, 6.65),
  };
  turretPivot.rotation.y = abramsRig.baseYaw;

  // Cougar MRAP Recon Vehicle positioned in support along the southern lane
  const mrap = mrapGltf.scene;
  enableShadows(mrap, true, true, 0.50);
  mrap.scale.setScalar(1.04);
  const mrapX = 0.8, mrapZ = 10.6;
  mrap.position.set(mrapX, getTerrainHeight(mrapX, mrapZ) + 0.03, mrapZ);
  mrap.rotation.y = 0.22;
  scene.add(mrap);
  addContact(mrapX, mrapZ, 0.22, 1.7, 3.1);

  // --------------------------------------------------------------------------
  // D. MODERN NATO TACTICAL INFANTRY SQUAD (CC0 RIGGED SOLDIER + M4A1 CARBINE)
  // --------------------------------------------------------------------------
  const sBox = new THREE.Box3().setFromObject(natoSoldierGltf.scene);
  const rawSoldierH = Math.max(0.01, sBox.max.y - sBox.min.y);
  const soldierScale = 1.82 / rawSoldierH; // Realistic 1.82m human scale relative to Abrams!
  const soldierFootOff = -sBox.min.y * soldierScale;

  enableShadows(m4Gltf.scene, true, true, 0.55);

  const squadConfigs = [
    // 4 modern NATO soldiers taking cover behind burlap sandbags & concrete Jersey barriers
    { x: 1.6, z: 5.2, yaw: 2.35, role: 'rifleman',  anim: 'walk',  speed: 0.0, timePose: 0.38 },
    { x: 3.1, z: 4.3, yaw: 2.45, role: 'rifleman',  anim: 'walk',  speed: 0.0, timePose: 0.14 },
    { x: 4.7, z: 3.9, yaw: 2.55, role: 'pointman',  anim: 'run',   speed: 0.88, pathA: [4.7, 3.9], pathB: [6.4, 2.2] },
    { x: 6.1, z: 4.6, yaw: 2.65, role: 'support',   anim: 'walk',  speed: 0.0, timePose: 0.62 },
  ];

  for (const sc of squadConfigs) {
    const unitRoot = new THREE.Group();
    const model = SkeletonUtils.clone(natoSoldierGltf.scene);
    model.scale.setScalar(soldierScale);
    model.position.y = soldierFootOff;
    model.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        c.frustumCulled = false;
        if (c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          const cloned = mats.map((m) => {
            const nm = m.clone();
            nm.roughness = Math.max(nm.roughness ?? 0.85, 0.84);
            nm.metalness = Math.min(nm.metalness ?? 0.05, 0.12);
            nm.envMapIntensity = 0.48;
            if (nm.map) nm.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
            return nm;
          });
          c.material = Array.isArray(c.material) ? cloned : cloned[0];
        }
      }
    });

    // Equip modern M4A1 Tactical Carbine in ready-aim combat grip (exact 1:1 world scale!)
    const m4 = m4Gltf.scene.clone(true);
    m4.scale.setScalar(1.12);
    m4.position.set(0.18, 1.22, 0.34);
    m4.rotation.set(-0.08, -0.18, 0.04);
    unitRoot.add(m4);

    unitRoot.add(model);
    unitRoot.position.set(sc.x, getTerrainHeight(sc.x, sc.z), sc.z);
    unitRoot.rotation.y = sc.yaw;
    scene.add(unitRoot);

    const mixer = new THREE.AnimationMixer(model);
    const clip = natoSoldierGltf.animations.find(a => a.name.toLowerCase().includes(sc.anim)) || natoSoldierGltf.animations[0];
    let action = null;
    if (clip) {
      action = mixer.clipAction(clip);
      action.play();
      if (sc.speed === 0) {
        // Hold crisp tactical combat stride/brace stance behind sandbags
        action.time = sc.timePose * clip.duration;
        action.timeScale = 0.04;
      } else {
        action.timeScale = sc.speed;
      }
    }
    mixer.update(0);
    unitRoot.updateMatrixWorld(true);
    let hand = null;
    model.traverse(o => {
      const n = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (o.isBone && /(?:righthand|handright|handr|rhand)$/.test(n)) hand = o;
    });
    // Preserve the model's existing initial weapon transform; subsequent
    // animation follows the hand rather than leaving the prop at the root.
    if (hand) hand.attach(m4);
    const contact = addContact(sc.x, sc.z, sc.yaw, 0.66, 0.76, quality.contactOpacity * 0.86);
    mixers.push(mixer);
    squadUnits.push({
      root: unitRoot, model, cfg: sc, weapon: m4, handAttached: Boolean(hand), contact,
      phase: random() * Math.PI * 2,
      tMove: random(),
      dirMove: 1,
    });
  }

  // --------------------------------------------------------------------------
  // E. MODERN DEFENSIVE POSITIONS: BURLAP SANDBAGS, BARRIERS, CRATES & RUBBLE
  // --------------------------------------------------------------------------
  const sbBox = new THREE.Box3().setFromObject(sandbagsGltf.scene);
  const sbScale = 2.15 / Math.max(0.1, sbBox.max.x - sbBox.min.x);
  const placeSandbags = (x, z, rotY) => {
    const sb = sandbagsGltf.scene.clone(true);
    sb.scale.setScalar(sbScale);
    sb.position.set(x, getTerrainHeight(x, z) - sbBox.min.y * sbScale - 0.04, z);
    sb.rotation.y = rotY;
    enableShadows(sb, true, true, 0.35);
    scene.add(sb);
  };
  // Curved sandbag firing pit protecting the NATO infantry squad
  placeSandbags(1.9, 3.6, 0.52);
  placeSandbags(3.8, 2.7, 0.65);
  placeSandbags(5.7, 2.5, 0.42);
  placeSandbags(-7.4, -3.6, 0.12);

  const placeProp = (src, x, z, rotY, scale = 1.0, tintHex = null) => {
    const c = src.clone(true);
    c.scale.setScalar(scale);
    c.position.set(x, getTerrainHeight(x, z) - 0.02, z);
    c.rotation.y = rotY;
    if (tintHex) weatherBuildingClone(c, tintHex, 0.85, 0.38);
    else enableShadows(c, true, true, 0.40);
    scene.add(c);
    return c;
  };
  // Concrete Jersey barriers at the tactical checkpoint & NE engagement zone
  placeProp(barrierGltf.scene, 0.4, 4.5, 0.45, 0.92);
  placeProp(barrierGltf.scene, 7.2, -5.8, 0.25, 0.92);
  placeProp(barrierGltf.scene, 9.8, -5.4, -0.30, 0.92);
  placeProp(barrierGltf.scene, -6.2, 4.8, -0.22, 0.92);
  // Military supply crates, ammo cans, jerrycans & weathered olive/steel drums (NO bright red!)
  placeProp(crateGltf.scene, 2.5, 4.7, 0.52, 0.92);
  placeProp(crateGltf.scene, 4.2, 3.8, -0.32, 0.88);
  placeProp(ammoGltf.scene, 1.4, 4.3, 0.8, 1.05);
  placeProp(ammoGltf.scene, 3.4, 3.5, 0.2, 1.05);
  placeProp(jerryGltf.scene, 5.2, 3.4, 0.7, 1.05);
  placeProp(barrelGltf.scene, 6.3, -6.4, 0.2, 1.0, 0x3b4238);
  placeProp(barrelGltf.scene, 6.8, -6.1, 1.1, 1.0, 0x4a453c);
  placeProp(barrelGltf.scene, -7.8, -4.1, 0.4, 1.0, 0x3e4439);

  // Scattered CoH3-style grey/white brick & stone debris, rubble piles & charred timbers
  const rubbleGeo = new THREE.DodecahedronGeometry(0.24, 0);
  const rubbleMatLight = new THREE.MeshStandardMaterial({ color: 0x9b958b, roughness: 0.95, envMapIntensity: 0.25 });
  const rubbleMatDark  = new THREE.MeshStandardMaterial({ color: 0x5c564e, roughness: 0.96, envMapIntensity: 0.25 });
  const rubbleCenters = [[8.4, -5.8, 4.2, 36], [10.6, -7.4, 3.5, 28], [6.8, -3.8, 2.8, 20], [-6.8, -4.8, 2.4, 14]];
  const rubbleMatrices = [[], []];
  const rubbleTransform = new THREE.Object3D();
  for (const [cx, cz, rad, count] of rubbleCenters) {
    for (let i = 0; i < count; i++) {
      const a = hash2(cx + i * 1.7, cz - i * 2.3) * Math.PI * 2;
      const d = Math.sqrt(hash2(i * 3.1, cx)) * rad;
      const rx = cx + Math.cos(a) * d, rz = cz + Math.sin(a) * d;
      const sx = 0.45 + hash2(rx, rz) * 1.15;
      rubbleTransform.scale.set(sx, sx * 0.45, sx * 0.85);
      rubbleTransform.position.set(rx, getTerrainHeight(rx, rz) + 0.05, rz);
      rubbleTransform.rotation.set(hash2(i, 1) * 3, hash2(i, 2) * 3, hash2(i, 3) * 3);
      rubbleTransform.updateMatrix();
      rubbleMatrices[i % 3 === 0 ? 0 : 1].push(rubbleTransform.matrix.clone());
    }
  }
  for (const [i, mat] of [rubbleMatLight, rubbleMatDark].entries()) {
    const batch = new THREE.InstancedMesh(rubbleGeo, mat, rubbleMatrices[i].length);
    rubbleMatrices[i].forEach((matrix, j) => batch.setMatrixAt(j, matrix));
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    batch.castShadow = qualityKey !== 'mobile'; batch.receiveShadow = true;
    scene.add(batch);
  }
  // Charred wooden planks/beams near the burning NE strongpoint
  const charredMat = new THREE.MeshStandardMaterial({ color: 0x26211c, roughness: 0.98 });
  for (let i = 0; i < 8; i++) {
    const px = 7.4 + (hash2(i, 9) - 0.5) * 4.2;
    const pz = -5.6 + (hash2(9, i) - 0.5) * 3.4;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.6 + hash2(i, 4) * 1.2, 0.10, 0.14), charredMat);
    beam.position.set(px, getTerrainHeight(px, pz) + 0.07, pz);
    beam.rotation.set((hash2(i, 5) - 0.5) * 0.25, hash2(i, 6) * Math.PI, (hash2(i, 7) - 0.5) * 0.2);
    beam.castShadow = true; beam.receiveShadow = true;
    scene.add(beam);
  }

  // Flickering warm fire light at the NE burning wreck / barricade
  burningPos.y = getTerrainHeight(burningPos.x, burningPos.z) + 0.2;
  burningLight = new THREE.PointLight(0xff8c2b, 12, 18, 1.5);
  burningLight.position.set(burningPos.x, burningPos.y + 1.4, burningPos.z);
  scene.add(burningLight);

  // --------------------------------------------------------------------------
  // F. DENSE SUNLIT LEAFY HEDGEROWS & OVERLAPPING WOODLAND GROVES (ZERO EMPTY SPACE!)
  // --------------------------------------------------------------------------
  // Tint shrub_01 into lush sunlit European hedgerow green (like Sudden Strike 4)
  shrubGltf.scene.traverse((c) => {
    if (c.isMesh && c.material) {
      c.castShadow = true; c.receiveShadow = true;
      c.material.envMapIntensity = 0.35;
      if (c.material.color) c.material.color.multiply(new THREE.Color(0x7c9658));
    }
  });
  const shrubBox = new THREE.Box3().setFromObject(shrubGltf.scene);
  const shrubH = Math.max(0.1, shrubBox.max.y - shrubBox.min.y);

  function addHedgerowStrip(x1, z1, x2, z2, spacing = 3.2, baseScale = 2.65) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.round(len / spacing));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const hx = THREE.MathUtils.lerp(x1, x2, t) + (hash2(i * 3.7, x1) - 0.5) * 0.45;
      const hz = THREE.MathUtils.lerp(z1, z2, t) + (hash2(z1, i * 2.9) - 0.5) * 0.45;
      const sc = (baseScale / shrubH) * (0.90 + hash2(hx, hz) * 0.35);
      const bush = shrubGltf.scene.clone(true);
      bush.scale.set(sc * 1.15, sc * 0.65, sc * 1.15);
      bush.position.set(hx, getTerrainHeight(hx, hz) - shrubBox.min.y * sc - 0.12, hz);
      bush.rotation.y = hash2(hz, hx) * Math.PI * 2;
      scene.add(bush);
    }
  }
  // Thick continuous roadside hedgerows lining ALL 4 road approaches (Sudden Strike 4 style!)
  addHedgerowStrip(-30, -6.2, -17.5, -6.2, 3.8, 3.0);
  addHedgerowStrip(-30,  6.2, -17.5,  6.2, 3.8, 3.0);
  addHedgerowStrip(15.5, -6.2, 31, -6.2, 3.8, 3.0);
  addHedgerowStrip(15.5,  6.4, 31,  6.4, 3.8, 3.0);
  addHedgerowStrip(-6.2, 16.0, -6.2, 31.0, 4.0, 3.0);
  addHedgerowStrip( 6.2, 12.8,  6.2, 31.0, 4.0, 3.0);
  addHedgerowStrip(-5.5, -16.8, -5.5, -31.0, 4.5, 3.15);
  addHedgerowStrip( 6.8, -16.8,  6.8, -31.0, 4.5, 3.15);
  addHedgerowStrip( 9.5,  8.2,  15.2,  8.2, 3.2, 1.9);

  // Hero photogrammetry broadleaf trees right around the village crossroads (7 trees = 1.4M tris)
  treeGltf?.scene.traverse((c) => {
    if (c.isMesh && c.material) { c.castShadow = true; c.receiveShadow = true; c.material.envMapIntensity = 0.35; }
  });
  const heroTrees = [
    [-18.5, -2.5, 1.42], [18.2, -2.2, 1.40], [-10.5, 18.2, 1.38],
  ];
  for (let i = 0; i < quality.heroTrees; i++) {
    const [tx, tz, sc] = heroTrees[i];
    const t = treeGltf.scene.clone(true);
    t.scale.setScalar(sc);
    t.position.set(tx, getTerrainHeight(tx, tz) - 0.14, tz);
    t.rotation.y = i * 1.4;
    scene.add(t);
  }

  // Lush dense European oak woodland groves closing the entire perimeter & horizon (34 trees = only 46k tris!)
  oakGltf.scene.traverse((c) => {
    if (c.isMesh && c.material) {
      c.castShadow = qualityKey !== 'mobile'; c.receiveShadow = true;
      c.material.envMapIntensity = 0.32;
      if (c.material.color) c.material.color.multiply(new THREE.Color(0xb3bc95));
      if (c.material.emissive) c.material.emissive.multiplyScalar(0.4);
      c.material.roughness = 0.88;
    }
  });
  const oakBox = new THREE.Box3().setFromObject(oakGltf.scene);
  const oakH = Math.max(0.1, oakBox.max.y - oakBox.min.y);
  // On mobile the 10.8 MB hero GLB is never fetched. Estimate its original
  // base height from the established 10–13 m woodland silhouette.
  const heroBox = treeGltf ? new THREE.Box3().setFromObject(treeGltf.scene) : null;
  const heroH = heroBox ? Math.max(0.1, heroBox.max.y - heroBox.min.y) : 8.5;
  const replacementTrees = heroTrees.slice(quality.heroTrees).map(([x, z, scale]) => [x, z, heroH * scale]);
  const woodlandOaks = [
    ...replacementTrees,
    [-24, -9, 10.5], [-26, -16, 11.5], [-25, 3, 10.0], [-24, 11, 11.0], [-28, 18, 12.0],
    [-31, -3, 11.5], [-32, 8, 11.0], [-30, -19, 12.5], [-22, -24, 12.0], [-14, -22, 11.2],
    [-10, -27, 12.5], [-1, -24, 11.8], [3, -29, 12.5], [14, -25, 11.8], [21, -22, 11.5],
    [26, -16, 12.0], [24, -7, 11.0], [25, 2, 10.8], [24, 10, 11.2], [28, 16, 12.0],
    [30, -1, 12.2], [31, -12, 12.0], [11, 19, 10.8], [16, 24, 11.8], [-17, 24, 11.5],
    [-8, 25, 11.2], [2, 26, 11.5], [-27, -28, 13.0], [26, -28, 13.0], [-15, -31, 13.0],
    [9, -32, 13.0], [28, 24, 12.5], [-28, 26, 12.5], [18, -30, 12.8],
  ];
  for (let i = 0; i < woodlandOaks.length; i++) {
    const [ox, oz, targetH] = woodlandOaks[i];
    const osc = targetH / oakH;
    const o = oakGltf.scene.clone(true);
    o.scale.setScalar(osc);
    o.position.set(ox, getTerrainHeight(ox, oz) - oakBox.min.y * osc - 0.15, oz);
    o.rotation.y = hash2(ox, oz) * Math.PI * 2;
    scene.add(o);
  }

  // Mossy boulders, fallen trunk, stumps, branches & roadside ferns/grass tufts
  for (const [rx, rz, sc] of [[-14.5, -4.4, 0.85], [14.2, -4.4, 0.85], [11.5, 7.6, 0.78], [-10.5, 7.4, 0.82]]) {
    placeProp(rockGltf.scene, rx, rz, rx * 0.7, sc);
  }
  placeProp(trunkGltf.scene, -16.8, 8.2, 0.7, 1.05);
  placeProp(stumpGltf.scene, -14.8, 6.8, 0.4, 1.1);
  for (const [bx, bz] of [[-13.8, 4.6], [13.8, 3.8], [11.2, -3.6]]) {
    placeProp(branchGltf.scene, bx, bz, bx * 1.2, 1.05);
  }
  for (let i = 0; i < 16; i++) {
    const a = hash2(i * 3.1, 7.2) * Math.PI * 2;
    const rad = 5.5 + hash2(i * 1.9, 2.4) * 18.0;
    const fx = Math.cos(a) * rad, fz = Math.sin(a) * rad;
    if (getRoadDistance(fx, fz) < 4.8 || Math.hypot(fx - 3.2, fz - 5.2) < 6.5) continue;
    const fg = placeProp(i % 2 === 0 ? fernGltf.scene : grassGltf.scene, fx, fz, hash2(i, 9) * Math.PI * 2, 1.1 + hash2(i, 4) * 0.6); fg.traverse(c => { if (c.isMesh) c.castShadow = false; });
  }

  // Count total rendered triangles
  scene.traverse((c) => {
    if (c.isMesh && c.geometry) {
      const g = c.geometry;
      totalTriangles += (g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0)) * (c.isInstancedMesh ? c.count : 1);
    }
  });

  // Pre-seed warm dusty smoke atmosphere + initial crater so frame 1 looks alive like CoH3!
  vfx.spawnExplosion(new THREE.Vector3(8.2, getTerrainHeight(8.2, -5.2), -5.2), 1.1, true);
  for (let i = 0; i < 12; i++) {
    vfx.spawnSprite(vfxSmoke,
      new THREE.Vector3(5.5 + (random() - 0.5) * 9.0, 1.2 + random() * 2.8, -4.2 + (random() - 0.5) * 6.5),
      new THREE.Vector3(0.95, 0.35 + random() * 0.3, -0.35),
      4.2, 10.8, 9.5 + random() * 3.0, i % 2 === 0 ? 0xd2c9ba : 0xb8afa0, 0.40, false, 0.99, 0.10, 0);
  }

  updateStatsLabel();
  setProgress(100, 'Ready');
  setTimeout(() => loaderEl.classList.add('done'), 180);
  setCamera('overview', true);
  renderer.shadowMap.needsUpdate = true;
  previousNow = performance.now();
  ready = true;
}

// ============================================================================
// 11. COMBAT SCRIPT & ANIMATION LOOP
// ============================================================================
function fireTankMainGun() {
  if (!abramsRig || !vfx) return;
  const muzzleWorld = abramsRig.muzzleLocal.clone();
  abramsRig.turret.localToWorld(muzzleWorld);
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(abramsRig.turret.getWorldQuaternion(new THREE.Quaternion())).normalize();
  const target = new THREE.Vector3(8.2 + (random() - 0.5) * 2.4, getTerrainHeight(8.2, -5.2) + 0.4, -5.2 + (random() - 0.5) * 2.2);
  vfx.spawnMuzzleBlast(muzzleWorld, dir, true);
  vfx.spawnTracer(muzzleWorld, target, true);
  abramsRig.recoil = 0.32;
  abramsRig.pitchImpulse = -0.048;
  abramsRig.rollImpulse = (random() - 0.5) * 0.022;
  audio.playCannon();
}

function fireSquadBurst() {
  if (!vfx || squadUnits.length === 0) return;
  const u = squadUnits[Math.floor(random() * squadUnits.length)];
  const origin = u.weapon.getWorldPosition(new THREE.Vector3());
  const target = new THREE.Vector3(9.4 + (random() - 0.5) * 4.5, 1.0 + random() * 1.4, -6.2 + (random() - 0.5) * 3.5);
  const dir = new THREE.Vector3().subVectors(target, origin).normalize();
  vfx.spawnMuzzleBlast(origin.clone().addScaledVector(dir, 0.55), dir, false);
  vfx.spawnTracer(origin.clone().addScaledVector(dir, 0.6), target, false);
  audio.playRifle();
}

let elapsed = 0, nextCannon = 2.0, nextBurst = 0.6, shadowTick = 0;
let fpsFrames = 0, fpsTime = 0, currentFps = null, frameMs = null, qaPaused = params.get('qa') === '1';
let previousNow = performance.now();

function updateStatsLabel() {
  if (statsPill) statsPill.textContent = `${currentFps === null ? '—' : currentFps} FPS · ${Math.round(totalTriangles / 1000)}k scene tris · ${quality.name}`;
}
function advanceDemo(dt) {
  elapsed += dt;
  if (ready) {
    for (const m of mixers) m.update(dt);

    // Abrams suspension breathing, subtle turret scan & cannon recoil recovery
    if (abramsRig) {
      abramsRig.recoil = THREE.MathUtils.lerp(abramsRig.recoil, 0, Math.min(1, dt * 4.5));
      abramsRig.pitchImpulse = THREE.MathUtils.lerp(abramsRig.pitchImpulse, 0, Math.min(1, dt * 3.8));
      abramsRig.rollImpulse = THREE.MathUtils.lerp(abramsRig.rollImpulse, 0, Math.min(1, dt * 3.8));
      abramsRig.chassis.rotation.x = abramsRig.pitchImpulse + Math.sin(elapsed * 2.1) * 0.0025;
      abramsRig.chassis.rotation.z = abramsRig.rollImpulse + Math.cos(elapsed * 1.7) * 0.002;
      abramsRig.turret.rotation.y = abramsRig.baseYaw + Math.sin(elapsed * 0.42) * 0.08;
      abramsRig.turret.position.z = -abramsRig.recoil * 0.25;
    }

    // Pointman advances between cover positions; stationary cover team breathes/scans
    for (const u of squadUnits) {
      if (u.cfg.pathA && u.cfg.pathB) {
        u.tMove += dt * 0.22 * u.dirMove;
        if (u.tMove > 1) { u.tMove = 1; u.dirMove = -1; }
        if (u.tMove < 0) { u.tMove = 0; u.dirMove = 1; }
        const nx = THREE.MathUtils.lerp(u.cfg.pathA[0], u.cfg.pathB[0], u.tMove);
        const nz = THREE.MathUtils.lerp(u.cfg.pathA[1], u.cfg.pathB[1], u.tMove);
        const dx = (u.cfg.pathB[0] - u.cfg.pathA[0]) * u.dirMove;
        const dz = (u.cfg.pathB[1] - u.cfg.pathA[1]) * u.dirMove;
        u.root.position.set(nx, getTerrainHeight(nx, nz), nz);
        const targetYaw = Math.atan2(dx, dz);
        const turn = Math.atan2(Math.sin(targetYaw - u.root.rotation.y), Math.cos(targetYaw - u.root.rotation.y));
        u.root.rotation.y += turn * (1 - Math.exp(-dt * 9));
      } else {
        u.root.rotation.y = u.cfg.yaw + Math.sin(elapsed * 0.75 + u.phase) * 0.09;
      }
      projectContactShadow(u.contact, u.root.position.x, u.root.position.z, u.root.rotation.y, getTerrainHeight);
    }

    // Flickering fire light & billowing sunlit dusty smoke
    if (burningLight) burningLight.intensity = 10.5 + Math.sin(elapsed * 19) * 2.8 + Math.cos(elapsed * 31) * 1.8;
    vfx.spawnAmbientFireAndSmoke(burningPos, dt);
    vfx.spawnDriftingDustHaze(new THREE.Vector3(3.5, 0.8, -3.5), dt);

    nextCannon -= dt;
    if (nextCannon <= 0) { fireTankMainGun(); nextCannon = 4.6 + random() * 2.2; }
    nextBurst -= dt;
    if (nextBurst <= 0) { fireSquadBurst(); nextBurst = 0.30 + random() * 0.45; }
    vfx.update(dt);
    shadowTick += dt;
    if (shadowTick >= quality.shadowInterval) { renderer.shadowMap.needsUpdate = true; shadowTick = 0; }
  }

  if (camLerp) {
    camLerp.t = Math.min(1, camLerp.t + dt * 2.1);
    const k = 1 - Math.pow(1 - camLerp.t, 3);
    camera.position.lerp(camLerp.pos, k * 0.18 + 0.02);
    controls.target.lerp(camLerp.target, k * 0.18 + 0.02);
    if (camLerp.t >= 1) {
      camera.position.copy(camLerp.pos); controls.target.copy(camLerp.target); camLerp = null;
    }
  }
  controls.update();
}
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const realDt = Math.max(0, (now - previousNow) / 1000);
  previousNow = now;
  if (qaPaused || !ready) return;
  {
    fpsFrames++; fpsTime += realDt;
    if (fpsTime >= 0.5) {
      currentFps = Math.round(fpsFrames / fpsTime);
      frameMs = fpsTime * 1000 / fpsFrames;
      fpsFrames = 0; fpsTime = 0; updateStatsLabel();
    }
  }
  advanceDemo(Math.min(0.05, realDt));
  renderFrame();
}

// UI Events
document.querySelectorAll('.cam-btn').forEach(btn => btn.addEventListener('click', () => setCamera(btn.dataset.cam)));
document.getElementById('btn-salvo').addEventListener('click', () => {
  fireTankMainGun();
  setTimeout(fireSquadBurst, 120);
  setTimeout(fireSquadBurst, 280);
});
const btnAudio = document.getElementById('btn-audio');
btnAudio.addEventListener('click', () => {
  const on = audio.toggle();
  btnAudio.textContent = on ? 'SFX On' : 'SFX Off';
  btnAudio.classList.toggle('muted', !on);
});
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  pixelRatio = renderPixelRatio(w, h, window.devicePixelRatio, quality);
  renderer.setPixelRatio(pixelRatio); renderer.setSize(w, h);
  if (composer) { composer.setPixelRatio(pixelRatio); composer.setSize(w, h); }
  renderer.shadowMap.needsUpdate = true;
  if (qaPaused && ready) renderFrame();
});

// QA Hook for automated Playwright verification
window.__DEMO__ = {
  get ready() { return ready; },
  setCamera: (name) => setCamera(name, true),
  triggerSalvo: () => { fireTankMainGun(); fireSquadBurst(); },
  spawnExplosionNow: () => vfx && vfx.spawnExplosion(new THREE.Vector3(7.6, getTerrainHeight(7.6, -4.6), -4.6), 1.15, true),
  setPaused: (v) => {
    qaPaused = !!v; previousNow = performance.now(); fpsFrames = 0; fpsTime = 0;
  },
  stepAndRender: (dt = 0.033) => {
    if (!Number.isFinite(dt) || dt < 0 || dt > 1) throw new RangeError('QA step must be 0..1 seconds');
    if (ready) {
      const steps = Math.max(1, Math.ceil(dt / 0.05));
      for (let i = 0; i < steps; i++) advanceDemo(dt / steps);
    }
    renderer.shadowMap.needsUpdate = true;
    renderFrame();
  },
  getStats: () => {
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    return { fps: currentFps, frameMs, triangles: Math.round(totalTriangles), squadCount: squadUnits.length,
      profile: qualityKey, seed, pixelRatio, drawingWidth: buffer.x, drawingHeight: buffer.y, shadowSize,
      ao: useAO, bloom: useBloom, packedArm: quality.arm, renderCalls, renderTriangles,
      particles: vfx?.particles.length ?? 0, particleLimit: quality.particleLimit,
      pooledLights: quality.lights, handAttached: squadUnits.filter(u => u.handAttached).length,
      textureCount: renderer.info.memory.textures };
  },
};

init().catch((err) => {
  console.error('Demo init failed:', err);
  loaderStatus.textContent = 'Error: ' + err.message;
});
animate();
