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
renderer.toneMappingExposure = 0.98;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb4bbb8);
scene.fog = new THREE.FogExp2(0xb4bbb8, 0.0052);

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
  if (useBloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.07, 0.30, 1.55));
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
const sun = new THREE.DirectionalLight(0xfff1dc, 2.95);
sun.position.set(52, 36, 28); // Natural late-afternoon European daylight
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
function shellCraterDelta(x, z, cx, cz, rad, depth) {
  const d = Math.hypot(x - cx, z - cz) / rad;
  const pit = Math.exp(-d * d * 2.4) * -depth;
  const rim = Math.exp(-Math.pow((d - 1.08) / 0.36, 2)) * (depth * 0.38);
  return pit + rim;
}
function getTerrainHeight(x, z) {
  const rDist = getRoadDistance(x, z);
  const flatRoad = THREE.MathUtils.smoothstep(rDist, 3.4, 8.8);
  const villageFlat = THREE.MathUtils.smoothstep(Math.hypot(x, z), 15, 34);
  // Genuine European rolling farmland hills & gentle embankments around the village
  const hill = (fbm(x * 0.022 + 3.1, z * 0.022 - 1.7) - 0.44) * 7.8;
  const micro = (fbm(x * 0.16, z * 0.16) - 0.5) * 0.34;
  // Sunken roadside drainage ditch outside the raised stone curb/shoulder
  const ditch = Math.exp(-Math.pow((rDist - 4.85) / 0.95, 2)) * -0.32 * THREE.MathUtils.smoothstep(Math.hypot(x, z), 6.2, 9.5);
  const crown = Math.exp(-Math.pow(rDist / 2.4, 2)) * 0.11;
  // Muddy tank track ruts pressed along road edges & lanes
  const rut1 = Math.exp(-Math.pow((rDist - 1.15) / 0.32, 2)) * -0.065;
  const rut2 = Math.exp(-Math.pow((rDist - 2.35) / 0.30, 2)) * -0.050;
  // Displaced shell craters with scorched pits & raised earth rims
  const c1 = shellCraterDelta(x, z, 7.6, -4.4, 1.85, 0.38);
  const c2 = shellCraterDelta(x, z, 12.4, -1.8, 1.50, 0.30);
  const c3 = shellCraterDelta(x, z, -11.5, 3.6, 1.45, 0.28);
  return (hill * villageFlat + micro) * flatRoad + ditch + crown + rut1 + rut2 + c1 + c2 + c3;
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
    loadTex('./demo/assets/textures/grass_ground_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_leaves_01_diff.jpg', true),
    loadTex('./demo/assets/textures/worn_asphalt_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_diff.jpg', true),
    loadTex('./demo/assets/textures/gravel_road_diff.jpg', true),
    loadTex('./demo/assets/textures/grass_ground_nor.jpg', false),
    loadTex('./demo/assets/textures/worn_asphalt_nor.jpg', false),
  ]);
  const [grassA, forestA, cobbleA, mudA, rockA] = quality.arm ? await Promise.all([
    loadTex('./demo/assets/textures/grass_ground_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_leaves_01_arm.jpg', false),
    loadTex('./demo/assets/textures/worn_asphalt_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_arm.jpg', false),
    loadTex('./demo/assets/textures/gravel_road_arm.jpg', false),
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
    const distCenter = Math.hypot(x, z);
    // Crisp weathered European asphalt crossroads (NO giant flat pebble plaza)
    const onAsphaltRoad = 1.0 - THREE.MathUtils.smoothstep(rDist + (n - 0.5) * 0.22, 3.15, 3.65);
    const onCrossApron = (1.0 - THREE.MathUtils.smoothstep(distCenter + (n - 0.5) * 0.6, 5.2, 6.8)) * 0.92;
    const wAsphalt = Math.min(1.0, Math.max(onAsphaltRoad, onCrossApron));
    // Gravel shoulders & weathered courtyard aprons flanking the village buildings
    const wShoulder = THREE.MathUtils.smoothstep(rDist, 3.25, 3.85) * (1.0 - THREE.MathUtils.smoothstep(rDist, 4.9, 6.4));
    const inVillageYard = (1.0 - THREE.MathUtils.smoothstep(distCenter, 12.5, 19.0)) * (1.0 - wAsphalt) * (0.35 + 0.45 * n);
    const wGravel = Math.min(1.0, wShoulder * 0.88 + inVillageYard * 0.55);
    // Muddy ditches, tank track edges, and shell crater soil
    const wDitchMud = THREE.MathUtils.smoothstep(rDist, 4.1, 4.8) * (1.0 - THREE.MathUtils.smoothstep(rDist, 5.2, 6.6)) * 0.82;
    const wCrater1 = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 7.6, z + 4.4), 1.8, 4.2)) * 0.95;
    const wCrater2 = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 12.4, z + 1.8), 1.5, 3.5)) * 0.88;
    const wCrater3 = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x + 11.5, z - 3.6), 1.4, 3.2)) * 0.85;
    const wMud = Math.min(1.0, wDitchMud + wCrater1 + wCrater2 + wCrater3);
    // Woodland floor under perimeter tree groves (outside 19m)
    const forestMask = THREE.MathUtils.smoothstep(distCenter, 19.0, 29.0) * (1.0 - wAsphalt);
    const wForest = Math.min(1.0, forestMask * (0.48 + 0.45 * n));
    splat[i * 4] = wAsphalt;
    splat[i * 4 + 1] = wMud;
    splat[i * 4 + 2] = wForest;
    splat[i * 4 + 3] = wGravel;
  }
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  geo.computeVertexNormals();

  const mat = attachTerrainMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.94, metalness: 0, envMapIntensity: 0.34,
  }), { grassD, forestD, cobbleD, mudD, rockD, grassN, cobbleN, grassA, forestA, cobbleA, mudA, rockA }, quality);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// Raised weathered stone curbs & village sidewalk slabs along the asphalt crossroads
function buildRoadCurbsAndPavements(stoneMat) {
  const curbGeo = new THREE.BoxGeometry(1.55, 0.22, 0.24);
  const slabGeo = new THREE.BoxGeometry(1.55, 0.14, 1.35);
  const curbMat = stoneMat.clone();
  curbMat.color = new THREE.Color(0x88837a);
  curbMat.roughness = 0.92;
  const slabMat = stoneMat.clone();
  slabMat.color = new THREE.Color(0x7c7870);
  slabMat.roughness = 0.94;

  const curbMatrices = [];
  const slabMatrices = [];
  const dummy = new THREE.Object3D();

  // E-W village street curbs (left & right of crossroads)
  for (const side of [-1, 1]) {
    for (let x = -21.0; x <= 21.0; x += 1.60) {
      if (Math.abs(x) < 5.6) continue;
      const cz = getRoadEWCenter(x) + side * 3.58;
      const dx = 0.5;
      const slope = (getRoadEWCenter(x + dx) - getRoadEWCenter(x - dx)) / (2 * dx);
      const ang = -Math.atan(slope);
      const cy = getTerrainHeight(x, cz);
      dummy.position.set(x, cy + 0.04, cz);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbMatrices.push(dummy.matrix.clone());

      // Sidewalk pavement slab behind the curb inside the village core
      if (Math.abs(x) < 17.5) {
        const sz = cz + side * 0.80;
        const sy = getTerrainHeight(x, sz);
        dummy.position.set(x, sy + 0.02, sz);
        dummy.rotation.set(0, ang, 0);
        dummy.updateMatrix();
        slabMatrices.push(dummy.matrix.clone());
      }
    }
  }
  // N-S village street curbs
  for (const side of [-1, 1]) {
    for (let z = -18.5; z <= 19.5; z += 1.60) {
      if (Math.abs(z) < 5.8) continue;
      const cx = getRoadNSCenter(z) + side * 3.58;
      const dz = 0.5;
      const slope = (getRoadNSCenter(z + dz) - getRoadNSCenter(z - dz)) / (2 * dz);
      const ang = Math.PI / 2 + Math.atan(slope);
      const cy = getTerrainHeight(cx, z);
      dummy.position.set(cx, cy + 0.04, z);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbMatrices.push(dummy.matrix.clone());

      if (Math.abs(z) < 15.5) {
        const sx = cx + side * 0.80;
        const sy = getTerrainHeight(sx, z);
        dummy.position.set(sx, sy + 0.02, z);
        dummy.rotation.set(0, ang, 0);
        dummy.updateMatrix();
        slabMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const curbMesh = new THREE.InstancedMesh(curbGeo, curbMat, curbMatrices.length);
  curbMatrices.forEach((m, i) => curbMesh.setMatrixAt(i, m));
  curbMesh.instanceMatrix.needsUpdate = true;
  curbMesh.castShadow = true; curbMesh.receiveShadow = true;
  scene.add(curbMesh);

  const slabMesh = new THREE.InstancedMesh(slabGeo, slabMat, slabMatrices.length);
  slabMatrices.forEach((m, i) => slabMesh.setMatrixAt(i, m));
  slabMesh.instanceMatrix.needsUpdate = true;
  slabMesh.castShadow = false; slabMesh.receiveShadow = true;
  scene.add(slabMesh);
}

// Dense GPU-instanced muted European grass tufts & roadside weeds (NEVER bright lime green, NEVER on asphalt)
function buildInstancedGrass(grassCardTex) {
  const w = 0.56, h = 0.48;
  const g1 = new THREE.PlaneGeometry(w, h);
  g1.translate(0, h * 0.46, 0);
  const g2 = g1.clone();
  g2.rotateY(Math.PI * 0.52);
  // Merge two crossed quads into one geometry
  const pos1 = g1.attributes.position.array, pos2 = g2.attributes.position.array;
  const uv1 = g1.attributes.uv.array, uv2 = g2.attributes.uv.array;
  const idx1 = g1.index.array, idx2 = g2.index.array;
  const pos = new Float32Array(pos1.length + pos2.length);
  pos.set(pos1, 0); pos.set(pos2, pos1.length);
  const uv = new Float32Array(uv1.length + uv2.length);
  uv.set(uv1, 0); uv.set(uv2, uv1.length);
  const idx = new Uint16Array(idx1.length + idx2.length);
  idx.set(idx1, 0);
  for (let i = 0; i < idx2.length; i++) idx[idx1.length + i] = idx2[i] + 4;
  const tuftGeo = new THREE.BufferGeometry();
  tuftGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tuftGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tuftGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  // Point all grass tuft normals upward (0,1,0) so they catch sunlight like the meadow terrain instead of turning dark on side faces
  const upNorms = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) { upNorms[i] = 0; upNorms[i + 1] = 1; upNorms[i + 2] = 0; }
  tuftGeo.setAttribute('normal', new THREE.BufferAttribute(upNorms, 3));

  const tuftMat = new THREE.MeshStandardMaterial({
    map: grassCardTex, alphaTest: 0.38, transparent: false, side: THREE.DoubleSide,
    color: 0xd8deb8, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.22,
  });

  const targetCount = qualityKey === 'mobile' ? 600 : (qualityKey === 'balanced' ? 1200 : 1900);
  const palette = [0xbac496, 0xc8c89c, 0xa8b686, 0xc6bc92, 0xb2bc8c].map(c => new THREE.Color(c));
  const matrices = [];
  const colors = [];
  const dummy = new THREE.Object3D();

  // Keep grass out of building footprints
  const buildingBoxes = [
    [-16.2, -7.4, -12.2, -5.0], [-5.2, 6.8, -16.2, -9.0], [7.8, 15.2, -14.5, -7.2],
    [-16.2, -7.4, 7.0, 14.2], [-22.6, -15.8, 8.6, 15.8], [10.0, 19.0, 7.2, 14.4],
  ];
  const insideBuilding = (x, z) => buildingBoxes.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

  for (let i = 0; i < targetCount * 3 && matrices.length < targetCount; i++) {
    let gx, gz;
    if (i < targetCount * 1.1) {
      // Roadside ditches, verges & field borders (4.3m - 8.5m from road center)
      const along = (hash2(i * 1.37, 2.91) - 0.5) * 86;
      const side = hash2(i * 4.1, 7.3) > 0.5 ? 1 : -1;
      const off = 4.2 + hash2(i * 2.7, 9.1) * 4.8;
      if (i % 2 === 0) { gx = along; gz = getRoadEWCenter(along) + side * off; }
      else { gz = along; gx = getRoadNSCenter(along) + side * off; }
    } else {
      // Meadow & farmland perimeter tufts
      const a = hash2(i * 3.17, 5.13) * Math.PI * 2;
      const r = 7.5 + Math.sqrt(hash2(i * 1.91, 8.43)) * 42.0;
      gx = Math.cos(a) * r; gz = Math.sin(a) * r;
    }
    const rDist = getRoadDistance(gx, gz);
    if (rDist < 4.05 || Math.hypot(gx, gz) < 6.8 || insideBuilding(gx, gz)) continue;
    // Keep clear of infantry cover pit
    if (Math.hypot(gx - 3.6, gz - 3.8) < 3.6) continue;
    const sc = 0.72 + hash2(gx * 1.7, gz * 2.3) * 0.92;
    dummy.position.set(gx, getTerrainHeight(gx, gz) - 0.03, gz);
    dummy.rotation.set((hash2(i, 3) - 0.5) * 0.14, hash2(i, 7) * Math.PI * 2, (hash2(i, 5) - 0.5) * 0.14);
    dummy.scale.set(sc * 1.15, sc * (0.85 + hash2(i, 11) * 0.5), sc * 1.15);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    colors.push(palette[i % palette.length]);
  }

  const inst = new THREE.InstancedMesh(tuftGeo, tuftMat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
    inst.setColorAt(i, colors[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = false;
  inst.receiveShadow = true;
  scene.add(inst);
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
  const slopeLen = Math.hypot(D / 2 + 0.48, ridgeH);
  const slopeAng = Math.atan2(ridgeH, D / 2 + 0.48);
  const roofW = W + 0.72;
  const roofOffX = 0;

  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.18, slopeLen), roofMat);
    panel.position.set(roofOffX, H + ridgeH / 2 - 0.02, s * (D / 4 + 0.14));
    panel.rotation.x = s * slopeAng;
    panel.castShadow = true;
    panel.receiveShadow = true;
    group.add(panel);
    // Dark weathered eaves / rain gutter trim along roof overhang
    const gutter = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.04, 0.12, 0.14), stoneMat);
    gutter.position.set(roofOffX, H - 0.04, s * (D / 2 + 0.42));
    gutter.castShadow = true;
    group.add(gutter);
  }
  // Ridge cap beam
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.10, 0.24, 0.30), stoneMat);
  ridgeCap.position.set(roofOffX, H + ridgeH + 0.04, 0);
  ridgeCap.castShadow = true;
  group.add(ridgeCap);

  // Solid closed gable triangles at BOTH ends (no open roof gaps)
  const gShape = new THREE.Shape();
  gShape.moveTo(-D / 2 - 0.05, 0); gShape.lineTo(D / 2 + 0.05, 0); gShape.lineTo(0, ridgeH + 0.04); gShape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(gShape, { depth: 0.32, bevelEnabled: false });
  gGeo.translate(0, 0, -0.16);
  for (const sx of [-1, 1]) {
    const gable = new THREE.Mesh(gGeo, gableMat);
    gable.rotation.y = Math.PI / 2;
    gable.position.set(sx * (W / 2 - 0.04), H - 0.06, 0);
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
  overview: { pos: new THREE.Vector3(-22.5, 23.5, 24.5), target: new THREE.Vector3(1.5, 0.8, -1.5) },
  tank:     { pos: new THREE.Vector3(-10.5, 3.4, 6.4),   target: new THREE.Vector3(-1.4, 1.65, -0.6) },
  squad:    { pos: new THREE.Vector3(4.2, 2.15, 7.6),    target: new THREE.Vector3(3.8, 1.15, 3.4) },
  village:  { pos: new THREE.Vector3(-5.8, 10.8, 13.8),  target: new THREE.Vector3(2.2, 1.4, -2.0) },
  combat:   { pos: new THREE.Vector3(-5.2, 9.8, 12.2),   target: new THREE.Vector3(6.8, 1.6, -4.2) },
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
  // Restrained overcast-daylight HDRI fill (eliminates glossy plastic reflections)
  scene.environmentIntensity = 0.46;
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

  setProgress(76, 'Loading photogrammetry broadleaf trees, European hedgerows & grass...');
  const [treeGltf, shrubGltf, rockGltf, fernGltf, stumpGltf, trunkGltf, branchGltf, grassCardTex] = await Promise.all([
    loadGLB('./demo/assets/ph_tree_broadleaf.glb'),
    loadGLB('./demo/assets/ph_shrub_02.glb'),
    loadGLB('./demo/assets/ph_rock_moss.glb'),
    loadGLB('./demo/assets/ph_fern.glb'),
    loadGLB('./demo/assets/ph_stump.glb'),
    loadGLB('./demo/assets/ph_dead_trunk.glb'),
    loadGLB('./demo/assets/ph_branches.glb'),
    loadTex('./assets/textures/vfx_grass_card.png', true),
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
    { kit: aptGltf.scene, roof: agedTerracottaRoof, opts: { baysX: 2, baysZ: 2, stories: 2, damaged: false, tint: 0x948b7e }, x: 11.4,  z: -10.8, rot: -0.10 },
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
  buildRoadCurbsAndPavements(weatheredStoneMat);
  buildInstancedGrass(grassCardTex);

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
  // C. M1A2 SEPv3 ABRAMS TANK (MATTE WEATHERED CARC MILITARY PAINT)
  // --------------------------------------------------------------------------
  function recalibrateMilitaryVehicleMaterials(root, dustTintHex = 0xd8d3c8) {
    const dustTint = new THREE.Color(dustTintHex);
    const mudTint = new THREE.Color(0x9e978b);
    root.traverse((c) => {
      if (!c.isMesh) return;
      c.castShadow = true;
      c.receiveShadow = true;
      if (!c.material) return;
      const mats = Array.isArray(c.material) ? c.material : [c.material];
      const updated = mats.map((orig) => {
        const m = orig.clone();
        const label = ((c.name || '') + ' ' + (m.name || '')).toLowerCase();
        // Strip glossy metallicRoughness textures that create wet-plastic specular highlights
        m.roughnessMap = null;
        m.metalnessMap = null;
        if (/wheel|track|tire|rubber|bogie|sprocket/.test(label)) {
          m.roughness = 0.94;
          m.metalness = 0.08;
          m.envMapIntensity = 0.26;
          if (m.color) m.color.multiply(mudTint);
        } else if (/gun|barrel|optic|light|bulb|glass|lens/.test(label)) {
          m.roughness = 0.56;
          m.metalness = 0.34;
          m.envMapIntensity = 0.42;
        } else {
          // Matte weathered CARC NATO armor paint (zero plastic gloss)
          m.roughness = 0.91;
          m.metalness = 0.10;
          m.envMapIntensity = 0.22;
          if (m.color) m.color.multiply(dustTint);
        }
        if (m.map) m.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
        m.needsUpdate = true;
        return m;
      });
      c.material = Array.isArray(c.material) ? updated : updated[0];
    });
  }
  const abramsRoot = abramsGltf.scene;
  recalibrateMilitaryVehicleMaterials(abramsRoot, 0xd8d3c8);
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
  // Compute exact 120mm barrel tip from Abrams geometry in turretPivot local space
  abramsPivot.updateMatrixWorld(true);
  const abramsBox = new THREE.Box3().setFromObject(abramsRoot);
  const invTurret = turretPivot.matrixWorld.clone().invert();
  const maxLocalZ = (() => {
    let bestZ = 6.65;
    abramsRoot.traverse((c) => {
      if (!c.isMesh || !c.geometry) return;
      c.geometry.computeBoundingBox();
      const bb = c.geometry.boundingBox;
      if (!bb) return;
      const corners = [
        new THREE.Vector3(bb.min.x, bb.min.y, bb.max.z),
        new THREE.Vector3(bb.max.x, bb.max.y, bb.max.z),
        new THREE.Vector3(bb.min.x, bb.min.y, bb.min.z),
        new THREE.Vector3(bb.max.x, bb.max.y, bb.min.z),
      ];
      for (const pt of corners) {
        pt.applyMatrix4(c.matrixWorld).applyMatrix4(invTurret);
        if (pt.y > 1.7 && pt.y < 2.8 && Math.abs(pt.x) < 0.8 && pt.z > bestZ) bestZ = pt.z;
      }
    });
    return bestZ;
  })();
  abramsRig = {
    pivot: abramsPivot, chassis: tankChassis, turret: turretPivot,
    baseYaw: 0.24, recoil: 0, pitchImpulse: 0, rollImpulse: 0,
    muzzleLocal: new THREE.Vector3(0, 2.34, Math.max(8.15, maxLocalZ + 0.15)),
  };
  turretPivot.rotation.y = abramsRig.baseYaw;

  // Cougar MRAP Recon Vehicle positioned in support along the southern lane
  const mrap = mrapGltf.scene;
  recalibrateMilitaryVehicleMaterials(mrap, 0xd6d0c4);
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

  // Recalibrate M4A1 carbine materials to matte tactical polymer/parkerized steel
  m4Gltf.scene.traverse((c) => {
    if (c.isMesh && c.material) {
      c.castShadow = true; c.receiveShadow = true;
      const m = c.material.clone();
      m.roughness = Math.max(m.roughness ?? 0.6, 0.62);
      m.metalness = Math.min(m.metalness ?? 0.4, 0.38);
      m.envMapIntensity = 0.38;
      c.material = m;
    }
  });

  const squadConfigs = [
    // 4 modern NATO soldiers cleanly grounded behind burlap sandbags (ZERO clipping, natural combat stances!)
    { x: 1.9, z: 4.1, yaw: 2.38, role: 'pointman',  anim: 'walk', speed: 0.55, crouch: false, pathA: [1.5, 4.5], pathB: [2.3, 3.8] },
    { x: 3.3, z: 3.8, yaw: 2.52, role: 'rifleman',  anim: 'walk', speed: 0.0,  crouch: false, timePose: 0.18 },
    { x: 4.7, z: 3.6, yaw: 2.62, role: 'grenadier', anim: 'walk', speed: 0.0,  crouch: false, timePose: 0.42 },
    { x: 5.55, z: 3.35, yaw: 2.68, role: 'support',   anim: 'walk', speed: 0.0,  crouch: false, timePose: 0.70 },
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
            nm.roughnessMap = null;
            nm.metalnessMap = null;
            nm.roughness = 0.88;
            nm.metalness = 0.06;
            nm.envMapIntensity = 0.36;
            if (nm.map) nm.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
            return nm;
          });
          c.material = Array.isArray(c.material) ? cloned : cloned[0];
        }
      }
    });

    const m4 = m4Gltf.scene.clone(true);
    m4.scale.setScalar(1.06);
    unitRoot.add(model);
    unitRoot.position.set(sc.x, getTerrainHeight(sc.x, sc.z), sc.z);
    unitRoot.rotation.y = sc.yaw;
    scene.add(unitRoot);

    const mixer = new THREE.AnimationMixer(model);
    const clip = natoSoldierGltf.animations.find(a => a.name.toLowerCase().includes(sc.anim)) || natoSoldierGltf.animations[0];
    if (clip) {
      const action = mixer.clipAction(clip);
      action.play();
      if (sc.speed === 0) {
        action.time = sc.timePose * clip.duration;
        action.timeScale = 0.0;
      } else {
        action.timeScale = sc.speed;
      }
    }
    mixer.update(0);
    unitRoot.updateMatrixWorld(true);

    const bones = {};
    model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
    });
    const hand = bones.RightHand || null;
    if (hand) hand.add(m4);
    else unitRoot.add(m4);

    const contact = addContact(sc.x, sc.z, sc.yaw, 0.64, 0.74, quality.contactOpacity * 0.86);
    mixers.push(mixer);
    const unit = {
      root: unitRoot, model, cfg: sc, weapon: m4, bones, handAttached: Boolean(hand), contact,
      hipsBaseY: bones.Hips ? bones.Hips.position.y : 97,
      phase: random() * Math.PI * 2,
      tMove: 0.35,
      dirMove: 1,
    };
    applyRifleGripPose(unit, 0);
    squadUnits.push(unit);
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
  // Curved sandbag firing line cleanly in front of the NATO infantry squad
  placeSandbags(2.1, 2.7, 0.45);
  placeSandbags(4.0, 2.3, 0.25);
  placeSandbags(5.9, 2.4, -0.05);
  placeSandbags(-7.4, -3.6, 0.12);

  const placeProp = (src, x, z, rotY, scale = 1.0, tintHex = null) => {
    const c = src.clone(true);
    c.scale.setScalar(scale);
    c.position.set(x, getTerrainHeight(x, z) - 0.02, z);
    c.rotation.y = rotY;
    if (tintHex) weatherBuildingClone(c, tintHex, 0.88, 0.34);
    else enableShadows(c, true, true, 0.35);
    scene.add(c);
    return c;
  };
  // Concrete Jersey barriers at the tactical checkpoint & NE engagement zone
  placeProp(barrierGltf.scene, 0.2, 3.8, 0.52, 0.92);
  placeProp(barrierGltf.scene, 7.2, -5.8, 0.25, 0.92);
  placeProp(barrierGltf.scene, 9.8, -5.4, -0.30, 0.92);
  placeProp(barrierGltf.scene, -6.2, 4.8, -0.22, 0.92);
  // Supply crates, ammo boxes & jerrycans staged neatly beside the cover pit (ZERO boot clipping)
  placeProp(crateGltf.scene, 0.8, 5.2, 0.48, 0.88);
  placeProp(crateGltf.scene, 7.2, 4.4, -0.28, 0.88);
  placeProp(ammoGltf.scene, 1.4, 5.5, 0.72, 1.0);
  placeProp(ammoGltf.scene, 6.9, 5.0, 0.25, 1.0);
  placeProp(jerryGltf.scene, 7.6, 4.9, 0.65, 1.0);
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
  // F. PHOTOGRAMMETRY EUROPEAN BROADLEAF WOODLAND & DELIBERATE HEDGEROWS
  // --------------------------------------------------------------------------
  function prepareFoliageMaterials(root, tintHex, alphaTestVal = 0.42) {
    const tint = new THREE.Color(tintHex);
    root.traverse((c) => {
      if (!c.isMesh || !c.material) return;
      const mats = Array.isArray(c.material) ? c.material : [c.material];
      const fixed = mats.map((orig) => {
        const m = orig.clone();
        const isLeaf = /leaf|leaves|twig|foliage|shrub|bush/i.test((m.name || '') + ' ' + (c.name || '')) || m.transparent || m.alphaMap;
        m.roughness = 0.88;
        m.metalness = 0.0;
        m.envMapIntensity = 0.28;
        if (isLeaf) {
          m.transparent = false;
          m.alphaTest = alphaTestVal;
          m.depthWrite = true;
          m.side = THREE.DoubleSide;
          if (m.color) m.color.multiply(tint);
        }
        if (m.map) m.map.anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
        m.needsUpdate = true;
        return m;
      });
      c.material = Array.isArray(c.material) ? fixed : fixed[0];
    });
  }

  function instanceTemplateNode(templateNode, transforms, colorPalette = null, castShadow = true) {
    if (!templateNode || transforms.length === 0) return;
    templateNode.updateMatrixWorld(true);
    const invRoot = templateNode.matrixWorld.clone().invert();
    const meshes = [];
    templateNode.traverse((c) => {
      if (c.isMesh && c.geometry) {
        const localMat = invRoot.clone().multiply(c.matrixWorld);
        meshes.push({ geometry: c.geometry, material: c.material, localMat });
      }
    });
    const combined = new THREE.Matrix4();
    for (const part of meshes) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
      for (let i = 0; i < transforms.length; i++) {
        combined.copy(transforms[i]).multiply(part.localMat);
        inst.setMatrixAt(i, combined);
        if (colorPalette) inst.setColorAt(i, colorPalette[i % colorPalette.length]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      scene.add(inst);
    }
  }

  // 1. GPU-instanced Poly Haven broadleaf trees (searsia_lucida_a & b — warm European late-summer olive/forest foliage!)
  prepareFoliageMaterials(treeGltf.scene, 0x99a66e, 0.38);
  const treeVariantA = treeGltf.scene.getObjectByName('searsia_lucida_a_LOD0') || treeGltf.scene.children[0];
  const treeVariantB = treeGltf.scene.getObjectByName('searsia_lucida_b_LOD0') || treeVariantA;
  const boxA = new THREE.Box3().setFromObject(treeVariantA);
  const boxB = new THREE.Box3().setFromObject(treeVariantB);
  const hA = Math.max(0.1, boxA.max.y - boxA.min.y);
  const hB = Math.max(0.1, boxB.max.y - boxB.min.y);

  // Deliberate European woodland groves framing the village perimeter & field edges
  const woodlandPlacements = [
    // Near village perimeter & road approaches
    [-19.5, -3.0, 9.8], [19.5, -2.5, 10.2], [-12.5, 19.2, 10.5], [13.5, 18.8, 9.6],
    // NW & N woodland ridge
    [-24.5, -10.5, 11.2], [-27.0, -17.5, 12.4], [-21.5, -22.0, 11.8], [-14.0, -20.5, 11.0],
    [-9.5, -26.0, 12.8], [-1.5, -22.5, 11.6], [4.5, -26.5, 12.5], [13.5, -22.0, 11.4],
    [19.5, -20.0, 12.2], [25.5, -15.0, 11.8], [-30.0, -20.5, 13.0], [-16.5, -28.5, 13.2],
    [10.0, -29.5, 13.0], [22.0, -27.5, 12.8],
    // E & SE hedgerow woodland
    [24.0, -7.2, 10.8], [26.0, 2.2, 11.0], [24.5, 10.5, 11.5], [29.0, 16.5, 12.4],
    [30.5, -1.5, 12.2], [31.0, -11.5, 12.0], [18.5, 24.5, 11.8], [27.5, 23.5, 12.6],
    // W & SW farmland tree line
    [-25.0, 3.2, 10.4], [-24.5, 11.5, 11.2], [-29.0, 18.5, 12.2], [-31.5, -3.5, 11.8],
    [-32.0, 8.2, 11.5], [-18.5, 24.0, 11.8], [-8.5, 25.5, 11.4], [2.5, 26.0, 11.6],
    [-26.5, 25.5, 12.8],
  ];
  const treeLimit = qualityKey === 'mobile' ? 18 : woodlandPlacements.length;
  const transformsA = [], transformsB = [];
  const treeDummy = new THREE.Object3D();
  for (let i = 0; i < treeLimit; i++) {
    const [tx, tz, targetH] = woodlandPlacements[i];
    const useA = i % 2 === 0;
    const sc = targetH / (useA ? hA : hB);
    const minY = useA ? boxA.min.y : boxB.min.y;
    treeDummy.position.set(tx, getTerrainHeight(tx, tz) - minY * sc - 0.16, tz);
    treeDummy.rotation.set(
      (hash2(tx, tz) - 0.5) * 0.06,
      hash2(tz * 1.3, tx * 0.9) * Math.PI * 2,
      (hash2(tz, tx) - 0.5) * 0.06
    );
    treeDummy.scale.set(sc * (0.92 + hash2(i, 2) * 0.18), sc, sc * (0.92 + hash2(i, 5) * 0.18));
    treeDummy.updateMatrix();
    (useA ? transformsA : transformsB).push(treeDummy.matrix.clone());
  }
  const treePalette = [0x9eaa74, 0x8f9e66, 0xa8a46e, 0x82945e].map(c => new THREE.Color(c));
  instanceTemplateNode(treeVariantA, transformsA, treePalette, qualityKey !== 'mobile');
  instanceTemplateNode(treeVariantB, transformsB, treePalette, qualityKey !== 'mobile');

  // 2. Deliberate European hedgerows & woodland undergrowth using Poly Haven ph_shrub_02.glb (4 realistic bush variants)
  prepareFoliageMaterials(shrubGltf.scene, 0x7d8a62, 0.42);
  const shrubVariants = ['shrub_02_a', 'shrub_02_b', 'shrub_02_c', 'shrub_02_d']
    .map(n => shrubGltf.scene.getObjectByName(n))
    .filter(Boolean);
  if (shrubVariants.length === 0) shrubVariants.push(shrubGltf.scene);
  const shrubBoxes = shrubVariants.map(v => new THREE.Box3().setFromObject(v));
  const shrubHeights = shrubBoxes.map(b => Math.max(0.1, b.max.y - b.min.y));
  const shrubBuckets = shrubVariants.map(() => []);

  function addHedgerowStrip(x1, z1, x2, z2, spacing = 2.6, targetH = 1.65) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.round(len / spacing));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const hx = THREE.MathUtils.lerp(x1, x2, t) + (hash2(i * 3.7, x1) - 0.5) * 0.35;
      const hz = THREE.MathUtils.lerp(z1, z2, t) + (hash2(z1, i * 2.9) - 0.5) * 0.35;
      const vIdx = Math.floor(hash2(hx * 2.1, hz * 1.7) * shrubVariants.length) % shrubVariants.length;
      const sc = (targetH / shrubHeights[vIdx]) * (0.85 + hash2(hx, hz) * 0.38);
      treeDummy.position.set(hx, getTerrainHeight(hx, hz) - shrubBoxes[vIdx].min.y * sc - 0.08, hz);
      treeDummy.rotation.set(0, hash2(hz, hx) * Math.PI * 2, 0);
      treeDummy.scale.set(sc * 1.25, sc * 0.92, sc * 1.25);
      treeDummy.updateMatrix();
      shrubBuckets[vIdx].push(treeDummy.matrix.clone());
    }
  }
  // Deliberate farm hedgerows along the 4 road approaches & woodland edges (NEVER in streets or courtyards)
  addHedgerowStrip(-31, -6.2, -18.0, -6.2, 2.6, 1.85);
  addHedgerowStrip(-31,  6.2, -18.0,  6.2, 2.6, 1.85);
  addHedgerowStrip(16.5, -6.2, 31.0, -6.2, 2.6, 1.85);
  addHedgerowStrip(16.5,  6.4, 31.0,  6.4, 2.6, 1.85);
  addHedgerowStrip(-6.2, 16.5, -6.2, 31.0, 2.8, 1.80);
  addHedgerowStrip( 6.2, 14.0,  6.2, 31.0, 2.8, 1.80);
  addHedgerowStrip(-6.2, -17.5, -6.2, -31.0, 2.8, 1.90);
  addHedgerowStrip( 7.2, -17.5,  7.2, -31.0, 2.8, 1.90);
  // Subtle garden shrubs tucked neatly along stone walls
  addHedgerowStrip(-16.0, -5.6, -12.5, -5.6, 2.2, 1.15);
  addHedgerowStrip(14.5, -6.6, 19.5, -6.6, 2.4, 1.25);

  const shrubPalette = [0x78845c, 0x6b7752, 0x85865e, 0x616e4b].map(c => new THREE.Color(c));
  for (let vIdx = 0; vIdx < shrubVariants.length; vIdx++) {
    instanceTemplateNode(shrubVariants[vIdx], shrubBuckets[vIdx], shrubPalette, true);
  }

  // Mossy boulders, fallen trunk, stumps & woodland ferns strictly off-road at ditches/woodland edge
  for (const [rx, rz, sc] of [[-16.5, -7.2, 0.65], [16.8, -7.2, 0.68], [12.5, 8.6, 0.65], [-11.8, 8.4, 0.68]]) {
    placeProp(rockGltf.scene, rx, rz, rx * 0.7, sc);
  }
  placeProp(trunkGltf.scene, -17.2, 8.6, 0.7, 1.0);
  placeProp(stumpGltf.scene, -15.4, 7.2, 0.4, 1.05);
  for (const [bx, bz] of [[-15.2, 5.2], [15.5, 4.8], [13.2, -5.4]]) {
    placeProp(branchGltf.scene, bx, bz, bx * 1.2, 0.95);
  }
  // Muted woodland ferns tucked strictly under the perimeter broadleaf canopy (never in the village square!)
  prepareFoliageMaterials(fernGltf.scene, 0x5c6b45, 0.42);
  for (let i = 0; i < 10; i++) {
    const [tx, tz] = woodlandPlacements[i % 12];
    const fx = tx + (hash2(i, 3.1) - 0.5) * 3.2;
    const fz = tz + (hash2(3.1, i) - 0.5) * 3.2;
    if (getRoadDistance(fx, fz) < 5.5) continue;
    const fg = placeProp(fernGltf.scene, fx, fz, hash2(i, 9) * Math.PI * 2, 0.75 + hash2(i, 4) * 0.35);
    fg.traverse(c => { if (c.isMesh) c.castShadow = false; });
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
// Analytical 2-bone arm IK solver so BOTH hands lock accurately onto the M4A1 pistol grip & handguard
const _ikA = new THREE.Vector3(), _ikB = new THREE.Vector3(), _ikC = new THREE.Vector3();
const _ikDir = new THREE.Vector3(), _ikPole = new THREE.Vector3(), _ikDesB = new THREE.Vector3();
const _ikCur = new THREE.Vector3(), _ikTgt = new THREE.Vector3();
const _ikQDelta = new THREE.Quaternion(), _ikQParent = new THREE.Quaternion(), _ikQParentInv = new THREE.Quaternion();
const _ikMatRifle = new THREE.Matrix4(), _ikMatHandInv = new THREE.Matrix4(), _ikMatLocal = new THREE.Matrix4();
const _ikRiflePos = new THREE.Vector3(), _ikRifleQuat = new THREE.Quaternion(), _ikRifleScale = new THREE.Vector3(1.06, 1.06, 1.06);
const _ikSpinePos = new THREE.Vector3(), _ikRight = new THREE.Vector3(), _ikUp = new THREE.Vector3(), _ikFwd = new THREE.Vector3();
const _ikRightGrip = new THREE.Vector3(), _ikLeftGrip = new THREE.Vector3(), _ikRightPole = new THREE.Vector3(), _ikLeftPole = new THREE.Vector3();

function rotateBoneWorldDelta(bone, fromDirWorld, toDirWorld) {
  if (fromDirWorld.lengthSq() < 1e-8 || toDirWorld.lengthSq() < 1e-8) return;
  _ikQDelta.setFromUnitVectors(fromDirWorld, toDirWorld);
  bone.parent.getWorldQuaternion(_ikQParent);
  _ikQParentInv.copy(_ikQParent).invert();
  _ikQDelta.premultiply(_ikQParentInv).multiply(_ikQParent);
  bone.quaternion.premultiply(_ikQDelta);
  bone.updateMatrixWorld(true);
}

function solveTwoBoneArmIK(upperBone, foreBone, handBone, targetWorld, poleWorld) {
  if (!upperBone || !foreBone || !handBone) return;
  upperBone.getWorldPosition(_ikA);
  foreBone.getWorldPosition(_ikB);
  handBone.getWorldPosition(_ikC);
  const len1 = _ikA.distanceTo(_ikB);
  const len2 = _ikB.distanceTo(_ikC);
  if (len1 < 1e-4 || len2 < 1e-4) return;

  _ikDir.subVectors(targetWorld, _ikA);
  const rawDist = _ikDir.length();
  const d = THREE.MathUtils.clamp(rawDist, Math.abs(len1 - len2) + 0.005, (len1 + len2) * 0.992);
  _ikDir.normalize();

  _ikPole.subVectors(poleWorld, _ikA);
  _ikPole.addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
  if (_ikPole.lengthSq() < 1e-6) _ikPole.set(0, -1, 0);
  _ikPole.normalize();

  const cosA = THREE.MathUtils.clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _ikDesB.copy(_ikA).addScaledVector(_ikDir, len1 * cosA).addScaledVector(_ikPole, len1 * sinA);

  _ikCur.subVectors(_ikB, _ikA).normalize();
  _ikTgt.subVectors(_ikDesB, _ikA).normalize();
  rotateBoneWorldDelta(upperBone, _ikCur, _ikTgt);

  foreBone.getWorldPosition(_ikB);
  handBone.getWorldPosition(_ikC);
  _ikCur.subVectors(_ikC, _ikB).normalize();
  _ikTgt.subVectors(targetWorld, _ikB).normalize();
  rotateBoneWorldDelta(foreBone, _ikCur, _ikTgt);
}

function applyRifleGripPose(u, t) {
  const b = u.bones;
  if (!b || !b.Spine || !b.RightArm || !b.RightForeArm || !b.RightHand || !b.LeftArm || !b.LeftForeArm || !b.LeftHand) return;

  u.root.updateMatrixWorld(true);
  b.Spine.getWorldPosition(_ikSpinePos);

  // Soldier facing basis in world space (unitRoot +Z is forward, soldier's right is fwd x up)
  const yaw = u.root.rotation.y;
  _ikFwd.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
  _ikUp.set(0, 1, 0);
  _ikRight.crossVectors(_ikFwd, _ikUp).normalize();

  // Position M4A1 receiver at natural shoulder/cheek-weld combat aim height
  const breath = Math.sin(t * 2.1 + u.phase) * 0.010;
  _ikRiflePos.copy(_ikSpinePos)
    .addScaledVector(_ikRight, 0.12)
    .addScaledVector(_ikUp, 0.10 + breath)
    .addScaledVector(_ikFwd, 0.27);

  const aimYaw = yaw - 0.20 + Math.sin(t * 0.8 + u.phase) * 0.04;
  const aimPitch = 0.03;
  _ikRifleQuat.setFromEuler(new THREE.Euler(aimPitch, aimYaw, 0.08, 'YXZ'));
  _ikMatRifle.compose(_ikRiflePos, _ikRifleQuat, _ikRifleScale);

  // Exact world-space grip targets on the M4A1 (pistol grip + forward handguard)
  _ikRightGrip.set(0.0, -0.055, -0.03).applyMatrix4(_ikMatRifle);
  _ikLeftGrip.set(-0.015, -0.025, 0.23).applyMatrix4(_ikMatRifle);

  // Natural downward-outward elbow poles
  _ikRightPole.copy(_ikSpinePos).addScaledVector(_ikRight, 0.55).addScaledVector(_ikUp, -0.35).addScaledVector(_ikFwd, 0.05);
  _ikLeftPole.copy(_ikSpinePos).addScaledVector(_ikRight, -0.45).addScaledVector(_ikUp, -0.45).addScaledVector(_ikFwd, 0.18);

  solveTwoBoneArmIK(b.RightArm, b.RightForeArm, b.RightHand, _ikRightGrip, _ikRightPole);
  solveTwoBoneArmIK(b.LeftArm, b.LeftForeArm, b.LeftHand, _ikLeftGrip, _ikLeftPole);

  // Lock M4A1 cleanly into RightHand's local space so it matches _ikMatRifle exactly
  if (u.handAttached && b.RightHand) {
    b.RightHand.updateMatrixWorld(true);
    _ikMatHandInv.copy(b.RightHand.matrixWorld).invert();
    _ikMatLocal.multiplyMatrices(_ikMatHandInv, _ikMatRifle);
    _ikMatLocal.decompose(u.weapon.position, u.weapon.quaternion, u.weapon.scale);
  }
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
      applyRifleGripPose(u, elapsed);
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
