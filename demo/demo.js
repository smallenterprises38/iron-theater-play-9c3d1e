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

const wrap = document.getElementById('canvas-wrap');
const loaderEl = document.getElementById('loader');
const loaderBar = document.getElementById('loader-bar');
const loaderStatus = document.getElementById('loader-status');
const statsPill = document.getElementById('stats-pill');

function setProgress(pct, msg) {
  loaderBar.style.width = Math.min(100, Math.max(4, pct)) + '%';
  loaderStatus.textContent = msg;
}

// 1. RENDERER, SCENE, CAMERA, POST-PROCESSING (GTAO + Subtle Bloom + ACES)
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.90;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcabca6);
scene.fog = new THREE.FogExp2(0xc4b49c, 0.0052);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.25, 280);
camera.position.set(-22, 23, 27);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.465;
controls.minDistance = 4.5;
controls.maxDistance = 85;
controls.target.set(2.5, 1.5, -1.0);

const vfxScene = new THREE.Scene();
const composer = new EffectComposer(renderer);
const mainRenderPass = new RenderPass(scene, camera);
composer.addPass(mainRenderPass);

const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.updateGtaoMaterial({ radius: 0.48, distanceExponent: 1.85, thickness: 1.15, scale: 1.0, samples: 16, distanceFallOff: 1.0, screenSpaceRadius: false });
gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 2, rings: 2, samples: 16 });
gtaoPass.blendIntensity = 0.62;
composer.addPass(gtaoPass);

const vfxRenderPass = new RenderPass(vfxScene, camera);
vfxRenderPass.clear = false;
vfxRenderPass.clearDepth = false;
composer.addPass(vfxRenderPass);

const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.35, 1.15);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// 2. LATE-AFTERNOON EUROPEAN SUNLIGHT & 4096 SHADOWS
const sun = new THREE.DirectionalLight(0xffdfb0, 2.75);
sun.position.set(38, 30, 26);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.camera.near = 5;
sun.shadow.camera.far = 125;
sun.shadow.camera.left = -46;
sun.shadow.camera.right = 46;
sun.shadow.camera.top = 46;
sun.shadow.camera.bottom = -46;
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.028;
scene.add(sun);

scene.add(new THREE.HemisphereLight(0xc2d4e8, 0x3b3428, 0.44));
const bounce = new THREE.DirectionalLight(0xd9b892, 0.45);
bounce.position.set(-28, 12, -24);
scene.add(bounce);

// 3. TERRAIN HEIGHT & ROAD LAYOUT
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z) {
  return smoothNoise(x, z) * 0.55 + smoothNoise(x * 2.13 + 7.1, z * 2.13 - 3.4) * 0.30 + smoothNoise(x * 4.5 - 2.3, z * 4.5 + 5.7) * 0.15;
}
function getRoadDistance(x, z) {
  const dEW = Math.abs(z - Math.sin(x * 0.045) * 1.4);
  const dNS = Math.abs(x - Math.sin(z * 0.05) * 1.2);
  return Math.min(dEW, dNS);
}
function getTerrainHeight(x, z) {
  const rDist = getRoadDistance(x, z);
  const flatRoad = THREE.MathUtils.smoothstep(rDist, 3.2, 8.5);
  const villageFlat = THREE.MathUtils.smoothstep(Math.hypot(x, z), 14, 28);
  const hill = (fbm(x * 0.028 + 3.1, z * 0.028 - 1.7) - 0.45) * 5.2;
  const micro = (fbm(x * 0.18, z * 0.18) - 0.5) * 0.32;
  const ditch = Math.exp(-Math.pow((rDist - 4.4) / 1.1, 2)) * -0.22;
  const crown = Math.exp(-Math.pow(rDist / 2.2, 2)) * 0.09;
  const rut = Math.exp(-Math.pow((rDist - 1.15) / 0.35, 2)) * -0.05;
  return (hill * villageFlat + micro) * flatRoad + ditch + crown + rut;
}
function getTerrainNormal(x, z) {
  const e = 0.35;
  return new THREE.Vector3(
    getTerrainHeight(x - e, z) - getTerrainHeight(x + e, z),
    2 * e,
    getTerrainHeight(x, z - e) - getTerrainHeight(x, z + e)
  ).normalize();
}

// 4. LOADERS
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const rgbeLoader = new RGBELoader();
function loadTex(url, isColor = true, repeat = 1) {
  return new Promise((resolve, reject) => {
    texLoader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (repeat !== 1) t.repeat.set(repeat, repeat);
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      resolve(t);
    }, undefined, reject);
  });
}
function loadGLB(url) { return new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej)); }
function enableShadows(obj, cast = true, receive = true) {
  obj.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = cast; c.receiveShadow = receive;
      if (c.material) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const m of mats) { if (m.map) m.map.anisotropy = 8; m.envMapIntensity = m.envMapIntensity ?? 0.9; }
      }
    }
  });
}

// 5. MULTI-LAYER PBR TERRAIN
async function buildTerrain() {
  const [grassD, grassN, grassA, forestD, forestN, forestA, cobbleD, cobbleN, cobbleA, mudD, mudN, mudA, rockD, rockN, rockA] = await Promise.all([
    loadTex('./assets/textures/aerial_grass_rock_diff.jpg', true),
    loadTex('./assets/textures/aerial_grass_rock_nor.jpg', false),
    loadTex('./assets/textures/aerial_grass_rock_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_leaves_01_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_leaves_01_nor.jpg', false),
    loadTex('./assets/textures/brown_mud_leaves_01_arm.jpg', false),
    loadTex('./assets/textures/cobblestone_02_diff.jpg', true),
    loadTex('./assets/textures/cobblestone_02_nor.jpg', false),
    loadTex('./assets/textures/cobblestone_02_arm.jpg', false),
    loadTex('./assets/textures/brown_mud_diff.jpg', true),
    loadTex('./assets/textures/brown_mud_nor.jpg', false),
    loadTex('./assets/textures/brown_mud_arm.jpg', false),
    loadTex('./assets/textures/aerial_rocks_02_diff.jpg', true),
    loadTex('./assets/textures/aerial_rocks_02_nor.jpg', false),
    loadTex('./assets/textures/aerial_rocks_02_arm.jpg', false),
  ]);
  const geo = new THREE.PlaneGeometry(150, 150, 180, 180);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const splat = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(x, z));
    const rDist = getRoadDistance(x, z);
    const n = fbm(x * 0.14 + 4.2, z * 0.14 - 2.1);
    const wCobble = 1.0 - THREE.MathUtils.smoothstep(rDist + (n - 0.5) * 0.7, 2.35, 3.35);
    const wVerge = THREE.MathUtils.smoothstep(rDist, 1.9, 2.9) * (1.0 - THREE.MathUtils.smoothstep(rDist, 3.8, 6.2));
    const wBattleDirt = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 16.5, z + 3.5), 4.0, 11.0)) * 0.85;
    const wMud = Math.min(1.0, wVerge * 0.92 + wBattleDirt);
    const forestWest = 1.0 - THREE.MathUtils.smoothstep(x + (n - 0.5) * 5.0, -14, -7);
    const forestSE = (1.0 - THREE.MathUtils.smoothstep(Math.hypot(x - 20, z - 18), 8, 17)) * 0.95;
    const forestN = (1.0 - THREE.MathUtils.smoothstep(z + (n - 0.5) * 5.0, -19, -11)) * 0.8;
    const wForest = Math.min(1.0, Math.max(forestWest, forestSE, forestN)) * (1.0 - wCobble);
    const wRock = THREE.MathUtils.smoothstep(1.0 - getTerrainNormal(x, z).y, 0.08, 0.24);
    splat[i * 4] = wCobble; splat[i * 4 + 1] = wMud; splat[i * 4 + 2] = wForest; splat[i * 4 + 3] = wRock;
  }
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.02 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrassD: { value: grassD }, uGrassA: { value: grassA },
      uForestD: { value: forestD }, uForestA: { value: forestA },
      uCobbleD: { value: cobbleD }, uCobbleA: { value: cobbleA },
      uMudD: { value: mudD }, uMudA: { value: mudA },
      uRockD: { value: rockD }, uRockA: { value: rockA },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSplat;\nvarying vec4 vSplat;\nvarying vec3 vWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = aSplat;\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const fragCommon = [
      '#include <common>',
      'varying vec4 vSplat; varying vec3 vWorldPos;',
      'uniform sampler2D uGrassD, uGrassA, uForestD, uForestA, uCobbleD, uCobbleA, uMudD, uMudA, uRockD, uRockA;',
      'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      'float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y); }',
    ].join('\n');
    const fragMap = [
      'float macro = vnoise(vWorldPos.xz * 0.055) * 0.24 + vnoise(vWorldPos.xz * 0.14) * 0.12;',
      'float tint = 0.84 + macro;',
      'vec3 cGrass = texture2D(uGrassD, vWorldPos.xz * 0.17).rgb * vec3(0.50, 0.62, 0.39) * tint;',
      'vec3 cForest = texture2D(uForestD, vWorldPos.xz * 0.19).rgb * vec3(0.46, 0.42, 0.32) * tint;',
      'vec3 cCobble = texture2D(uCobbleD, vWorldPos.xz * 0.34).rgb * vec3(0.60, 0.58, 0.54);',
      'vec3 cMud = texture2D(uMudD, vWorldPos.xz * 0.22).rgb * vec3(0.52, 0.46, 0.38);',
      'vec3 cRock = texture2D(uRockD, vWorldPos.xz * 0.15).rgb * vec3(0.85, 0.83, 0.80);',
      'float wCob = clamp(vSplat.r, 0.0, 1.0);',
      'float wMud = clamp(vSplat.g, 0.0, 1.0) * (1.0 - wCob * 0.75);',
      'float wFor = clamp(vSplat.b, 0.0, 1.0) * (1.0 - wCob) * (1.0 - wMud * 0.5);',
      'float wRoc = clamp(vSplat.a, 0.0, 1.0) * (1.0 - wCob);',
      'float wGra = max(0.0, 1.0 - wCob - wMud - wFor - wRoc);',
      'float wSum = max(0.001, wCob + wMud + wFor + wRoc + wGra);',
      'vec3 col = (cGrass*wGra + cForest*wFor + cCobble*wCob + cMud*wMud + cRock*wRoc) / wSum;',
      'float damp = smoothstep(0.58, 0.78, vnoise(vWorldPos.xz * 0.25)) * (wCob * 0.45 + wMud * 0.65);',
      'col *= (1.0 - damp * 0.24);',
      'diffuseColor.rgb *= col;',
    ].join('\n');
    const fragRough = [
      'float rGrass = texture2D(uGrassA, vWorldPos.xz * 0.17).g;',
      'float rForest = texture2D(uForestA, vWorldPos.xz * 0.19).g;',
      'float rCobble = texture2D(uCobbleA, vWorldPos.xz * 0.34).g;',
      'float rMud = texture2D(uMudA, vWorldPos.xz * 0.22).g;',
      'float rRock = texture2D(uRockA, vWorldPos.xz * 0.15).g;',
      'float wC2 = clamp(vSplat.r, 0.0, 1.0);',
      'float wM2 = clamp(vSplat.g, 0.0, 1.0) * (1.0 - wC2 * 0.75);',
      'float wF2 = clamp(vSplat.b, 0.0, 1.0) * (1.0 - wC2);',
      'float wR2 = clamp(vSplat.a, 0.0, 1.0) * (1.0 - wC2);',
      'float wG2 = max(0.0, 1.0 - wC2 - wM2 - wF2 - wR2);',
      'float baseR = (rGrass*wG2 + rForest*wF2 + rCobble*wC2 + rMud*wM2 + rRock*wR2) / max(0.001, wC2+wM2+wF2+wR2+wG2);',
      'float dampR = smoothstep(0.58, 0.78, vnoise(vWorldPos.xz * 0.25)) * (wC2 * 0.45 + wM2 * 0.65);',
      'float roughnessFactor = clamp(mix(baseR, 0.28, dampR), 0.22, 0.98);',
    ].join('\n');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragCommon)
      .replace('#include <map_fragment>', fragMap)
      .replace('#include <roughnessmap_fragment>', fragRough);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// 6. EUROPEAN VILLAGE BUILDER (Poly Haven CC0 Modular Facade GLBs)
function buildModularBuilding(kitRoot, roofMat, opts) {
  const { baysX = 3, baysZ = 2, stories = 2, isFactory = false, damaged = false } = opts;
  const group = new THREE.Group();
  const findPart = (name) => { const f = kitRoot.getObjectByName(name); if (!f) return null; const c = f.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); return c; };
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
        if (!isFactory) {
          const wall = findPart(isDoorBay ? 'wall_door_centered_large_01' : (floor === 0 ? 'wall_window_centered_large_01' : 'wall_window_centered_large_02')) || findPart('wall_standard_standard_01');
          const ins = findPart(isDoorBay ? 'door_centered_large_01' : (floor === 0 ? 'window_centered_large_01' : 'window_centered_large_02'));
          if (wall) bayGroup.add(wall);
          if (ins) bayGroup.add(ins);
          if (floor === 0) { const dado = findPart('dado_standard_standard_01'); if (dado) bayGroup.add(dado); }
          const corn = findPart('cornice_standard_standard_01');
          if (corn) { corn.position.y = BAY - 0.1; bayGroup.add(corn); }
          if (floor === stories - 1) { const crown = findPart('crown_standard_standard_01'); if (crown) { crown.position.y = BAY; bayGroup.add(crown); } }
          if (b === 0) { const pier = findPart('wall_pier_standard_01'); if (pier) { pier.position.x = -BAY; bayGroup.add(pier); } }
        } else {
          const wall = findPart(isDoorBay ? 'wall_door_centered_large_01' : (floor === 0 ? 'wall_window_centered_large_01' : 'wall_window_centered_large_02')) || findPart('wall_standard_standard_01');
          const ins = findPart(isDoorBay ? 'door_centered_large_01' : (floor === 0 ? 'window_centered_large_01' : 'window_centered_large_02'));
          if (wall) bayGroup.add(wall);
          if (ins) bayGroup.add(ins);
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
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x1a1714, roughness: 0.96 });
  const innerH = damaged ? H - 1.2 : H - 0.2;
  const inner = new THREE.Mesh(new THREE.BoxGeometry(W - 0.7, innerH, D - 0.7), innerMat);
  inner.position.y = innerH / 2;
  group.add(inner);
  const roofH = 2.35, ov = 0.45, rw = W + ov * 2, rd = D + ov * 2;
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-rd / 2, 0); roofShape.lineTo(0, roofH); roofShape.lineTo(rd / 2, 0); roofShape.closePath();
  const extrudeGeo = new THREE.ExtrudeGeometry(roofShape, { depth: rw, bevelEnabled: false });
  extrudeGeo.rotateY(Math.PI / 2);
  extrudeGeo.translate(-rw / 2, H + (isFactory ? 0.15 : 0.62), 0);
  const rPos = extrudeGeo.attributes.position, rUv = extrudeGeo.attributes.uv;
  for (let i = 0; i < rPos.count; i++) rUv.setXY(i, rPos.getX(i) * 0.38, (rPos.getZ(i) + rPos.getY(i)) * 0.42);
  const roof = new THREE.Mesh(extrudeGeo, roofMat);
  if (damaged) { roof.scale.set(0.76, 0.92, 0.98); roof.position.x = W * 0.12; }
  group.add(roof);
  enableShadows(group, true, true);
  return group;
}

// 7. ABRAMS M1A2 SEPv3 TANK RIGGING (255k-tri GLB + Articulated Turret & Recoil)
const TURRET_MATS = new Set(['DMainMetal_Guns','MainMetal_Guns','MainMetal_ROT','DMainMetal_Props','material','MainMetal_Props','MainMetal_Props_NONE','Rubber_Props','Screw_Props']);
const GUN_MATS = new Set(['DMainMetal_Guns','MainMetal_Guns']);
function buildAbramsTank(gltf) {
  const root = new THREE.Group();
  const suspensionGroup = new THREE.Group();
  root.add(suspensionGroup);
  const raw = gltf.scene.clone(true);
  raw.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(raw);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const scale = 9.77 / Math.max(rawSize.x, rawSize.z);
  const meshes = [];
  raw.traverse((c) => { if (c.isMesh) meshes.push(c); });
  const rotBox = new THREE.Box3(), gunBox = new THREE.Box3();
  for (const m of meshes) {
    const mn = m.material?.name || '';
    if (mn === 'MainMetal_ROT') rotBox.expandByObject(m);
    if (GUN_MATS.has(mn)) gunBox.expandByObject(m);
  }
  const turretWorldCenter = rotBox.isEmpty() ? rawCenter.clone() : rotBox.getCenter(new THREE.Vector3());
  const gunDir = gunBox.getCenter(new THREE.Vector3()).sub(turretWorldCenter);
  const yawToPlusZ = Math.atan2(gunDir.x, gunDir.z);
  const orientGroup = new THREE.Group();
  orientGroup.rotation.y = -yawToPlusZ;
  suspensionGroup.add(orientGroup);
  const hullGroup = new THREE.Group();
  const turretPivot = new THREE.Group();
  const gunGroup = new THREE.Group();
  turretPivot.add(gunGroup);
  const pivotLocal = new THREE.Vector3(
    (turretWorldCenter.x - rawCenter.x) * scale,
    (turretWorldCenter.y - rawBox.min.y) * scale,
    (turretWorldCenter.z - rawCenter.z) * scale
  );
  turretPivot.position.copy(pivotLocal);
  orientGroup.add(hullGroup);
  orientGroup.add(turretPivot);
  for (const m of meshes) {
    const geo = m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    geo.translate(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
    geo.scale(scale, scale, scale);
    const mat = m.material.clone();
    mat.envMapIntensity = 0.55;
    if (mat.roughness !== undefined) mat.roughness = Math.min(0.95, Math.max(0.62, mat.roughness));
    if (mat.metalness !== undefined) mat.metalness = Math.min(0.45, mat.metalness);
    const nm = new THREE.Mesh(geo, mat);
    nm.castShadow = true; nm.receiveShadow = true;
    const mName = m.material?.name || '';
    if (GUN_MATS.has(mName)) { geo.translate(-pivotLocal.x, -pivotLocal.y, -pivotLocal.z); gunGroup.add(nm); }
    else if (TURRET_MATS.has(mName)) { geo.translate(-pivotLocal.x, -pivotLocal.y, -pivotLocal.z); turretPivot.add(nm); }
    else hullGroup.add(nm);
  }
  orientGroup.updateMatrixWorld(true);
  const gBox = new THREE.Box3().setFromObject(gunGroup);
  const localGunFwd = gunDir.clone().setY(0).normalize();
  let maxProj = 0;
  gunGroup.traverse((c) => {
    if (c.isMesh) {
      const p = c.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const proj = p.getX(i) * localGunFwd.x + p.getZ(i) * localGunFwd.z;
        if (proj > maxProj) maxProj = proj;
      }
    }
  });
  const muzzleMarker = new THREE.Object3D();
  muzzleMarker.position.copy(localGunFwd).multiplyScalar(maxProj + 0.18);
  muzzleMarker.position.y = 0.05;
  gunGroup.add(muzzleMarker);
  const muzzleLight = new THREE.PointLight(0xffa448, 0, 22, 1.8);
  muzzleMarker.add(muzzleLight);
  return { root, suspensionGroup, turretPivot, gunGroup, muzzleMarker, muzzleLight, localGunForward: localGunFwd, recoil: 0, pitchVel: 0, pitchAngle: 0, rollAngle: 0, turretYaw: 0 };
}

// 8. COMBAT VFX SYSTEM
class CombatVFX {
  constructor(texs) {
    this.texSmoke = texs.smoke; this.texFire = texs.fire; this.texFlash = texs.flash; this.texCrater = texs.crater;
    this.particles = []; this.tracers = []; this.lights = []; this.debris = []; this.craters = [];
    this.group = new THREE.Group(); vfxScene.add(this.group);
    this.decalGroup = new THREE.Group(); scene.add(this.decalGroup);
    vfxScene.add(new THREE.AmbientLight(0xffffff, 0.85));
    this.debrisGeo = new THREE.DodecahedronGeometry(0.14, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x3b342d, roughness: 0.95 });
  }
  spawnSprite(tex, pos, vel, size0, size1, life, colorHex, opacity, additive = false, drag = 0.96, rise = 0.5) {
    const mat = new THREE.SpriteMaterial({ map: tex, color: colorHex, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(pos); sp.scale.setScalar(size0); mat.rotation = Math.random() * Math.PI * 2;
    this.group.add(sp);
    this.particles.push({ sp, mat, vel: vel.clone(), size0, size1, life, age: 0, maxOpacity: opacity, drag, rise, rotSpeed: (Math.random() - 0.5) * 0.9 });
  }
  spawnMuzzleBlast(pos, dir, isCannon = true) {
    if (isCannon) {
      this.spawnSprite(this.texFlash, pos.clone().addScaledVector(dir, 0.45), dir.clone().multiplyScalar(2.0), 1.6, 3.8, 0.14, 0xffd79a, 1.0, true, 0.85, 0);
      this.spawnSprite(this.texFire, pos.clone().addScaledVector(dir, 0.9), dir.clone().multiplyScalar(5.5), 1.0, 2.8, 0.22, 0xff8c2b, 0.95, true, 0.88, 0.4);
      for (let i = 0; i < 8; i++) {
        const v = dir.clone().multiplyScalar(3.5 + Math.random() * 5.0).add(new THREE.Vector3((Math.random()-0.5)*3.5, 0.4+Math.random()*1.4, (Math.random()-0.5)*3.5));
        this.spawnSprite(this.texSmoke, pos.clone(), v, 0.7, 3.6 + Math.random()*1.5, 2.2 + Math.random()*1.2, 0x6b655c, 0.48, false, 0.93, 0.55);
      }
      const gp = pos.clone(); gp.y = getTerrainHeight(gp.x, gp.z) + 0.35;
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        this.spawnSprite(this.texSmoke, gp, new THREE.Vector3(Math.cos(a)*3.2, 0.5+Math.random()*0.8, Math.sin(a)*3.2), 1.1, 4.2, 2.0, 0x7c705d, 0.38, false, 0.92, 0.35);
      }
    } else {
      this.spawnSprite(this.texFlash, pos.clone().addScaledVector(dir, 0.12), dir.clone().multiplyScalar(0.5), 0.28, 0.55, 0.07, 0xffd28a, 0.95, true, 0.8, 0);
      this.spawnSprite(this.texSmoke, pos.clone(), dir.clone().multiplyScalar(1.2), 0.14, 0.65, 0.6, 0x8d877d, 0.25, false, 0.92, 0.4);
    }
  }
  spawnTracer(start, end, speed, isCannon = false, onHit = null) {
    const dir = end.clone().sub(start), dist = dir.length(); dir.normalize();
    const geo = new THREE.CylinderGeometry(isCannon ? 0.038 : 0.012, isCannon ? 0.075 : 0.024, isCannon ? 2.6 : 1.1, 6);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: isCannon ? 0xffd078 : 0xffb95c });
    const mesh = new THREE.Mesh(geo, mat); mesh.position.copy(start); mesh.lookAt(end);
    this.group.add(mesh);
    this.tracers.push({ mesh, geo, mat, end: end.clone(), dir, dist, traveled: 0, speed, onHit });
  }
  spawnExplosion(pos) {
    const p = pos.clone(); p.y = getTerrainHeight(p.x, p.z) + 0.25;
    const light = new THREE.PointLight(0xff7e26, 26, 32, 1.6);
    light.position.copy(p).add(new THREE.Vector3(0, 1.8, 0));
    scene.add(light); this.lights.push({ light, age: 0, life: 0.65, peak: 26 });
    this.spawnSprite(this.texFlash, p.clone().add(new THREE.Vector3(0, 0.7, 0)), new THREE.Vector3(0, 1.5, 0), 2.2, 6.2, 0.24, 0xffe0a8, 1.0, true, 0.9, 0.5);
    for (let i = 0; i < 6; i++) {
      this.spawnSprite(this.texFire, p.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3((Math.random()-0.5)*3.2, 1.8+Math.random()*3.2, (Math.random()-0.5)*3.2), 1.2, 3.6+Math.random()*1.4, 0.35+Math.random()*0.18, 0xff8a2b, 0.78, true, 0.90, 1.0);
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, spd = 0.6 + Math.random() * 3.2;
      this.spawnSprite(this.texSmoke, p.clone().add(new THREE.Vector3((Math.random()-0.5)*1.8, 0.6 + Math.random()*1.2, (Math.random()-0.5)*1.8)), new THREE.Vector3(Math.cos(a)*spd, 3.0+Math.random()*5.5, Math.sin(a)*spd), 2.2+Math.random()*1.2, 8.5+Math.random()*4.5, 5.5+Math.random()*3.5, i < 15 ? 0x1e1b18 : 0x38322c, 0.82, false, 0.95, 1.15);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.spawnSprite(this.texSmoke, p.clone(), new THREE.Vector3(Math.cos(a)*7.5, 0.65, Math.sin(a)*7.5), 1.2, 4.5, 1.8, 0x7c6e5a, 0.46, false, 0.88, 0.25);
    }
    for (let i = 0; i < 14; i++) {
      this.spawnSprite(this.texFlash, p.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3((Math.random()-0.5)*9, 4+Math.random()*7, (Math.random()-0.5)*9), 0.22, 0.06, 1.1+Math.random()*0.9, 0xffaa38, 1.0, true, 0.96, -2.5);
    }
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      m.position.copy(p).add(new THREE.Vector3((Math.random()-0.5), 0.5, (Math.random()-0.5)));
      m.scale.setScalar(0.6 + Math.random() * 1.4); m.castShadow = true; this.group.add(m);
      this.debris.push({ mesh: m, vel: new THREE.Vector3((Math.random()-0.5)*10, 5.5+Math.random()*8, (Math.random()-0.5)*10), rot: new THREE.Vector3(Math.random()*8, Math.random()*8, Math.random()*8), age: 0, life: 2.2+Math.random()*1.2 });
    }
    if (this.craters.length < 14) {
      const cGeo = new THREE.PlaneGeometry(4.4, 4.4); cGeo.rotateX(-Math.PI / 2);
      const cMesh = new THREE.Mesh(cGeo, new THREE.MeshStandardMaterial({ map: this.texCrater, transparent: true, opacity: 0.86, roughness: 0.98, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      cMesh.position.set(p.x, getTerrainHeight(p.x, p.z) + 0.04, p.z); cMesh.rotation.y = Math.random() * 6.28; cMesh.receiveShadow = true;
      this.decalGroup.add(cMesh); this.craters.push(cMesh);
    }
  }
  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]; p.age += dt;
      if (p.age >= p.life) { this.group.remove(p.sp); p.mat.dispose(); this.particles.splice(i, 1); continue; }
      const t = p.age / p.life;
      p.vel.multiplyScalar(Math.pow(p.drag, dt * 60)); p.vel.y += p.rise * dt; p.vel.x += 0.35 * dt;
      p.sp.position.addScaledVector(p.vel, dt);
      p.sp.scale.setScalar(THREE.MathUtils.lerp(p.size0, p.size1, Math.pow(t, 0.7)));
      p.mat.rotation += p.rotSpeed * dt;
      p.mat.opacity = p.maxOpacity * Math.min(1, t * 7) * (1.0 - Math.pow(t, 1.5));
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i]; const step = tr.speed * dt; tr.traveled += step; tr.mesh.position.addScaledVector(tr.dir, step);
      if (tr.traveled >= tr.dist) { if (tr.onHit) tr.onHit(tr.end); this.group.remove(tr.mesh); tr.geo.dispose(); tr.mat.dispose(); this.tracers.splice(i, 1); }
    }
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i]; l.age += dt;
      if (l.age >= l.life) { scene.remove(l.light); this.lights.splice(i, 1); } else l.light.intensity = l.peak * Math.pow(1 - l.age / l.life, 2.2);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.age += dt;
      if (d.age >= d.life) { this.group.remove(d.mesh); this.debris.splice(i, 1); continue; }
      d.vel.y -= 16.5 * dt; d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rot.x * dt; d.mesh.rotation.y += d.rot.y * dt;
      const gy = getTerrainHeight(d.mesh.position.x, d.mesh.position.z) + 0.08;
      if (d.mesh.position.y < gy) { d.mesh.position.y = gy; d.vel.y *= -0.32; d.vel.x *= 0.6; d.vel.z *= 0.6; }
    }
  }
}

// 9. OPTIONAL WEB AUDIO SFX
let audioCtx = null, audioEnabled = false;
function playCannonSfx() {
  if (!audioEnabled || !audioCtx) return;
  const now = audioCtx.currentTime, osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
  osc.type = 'sawtooth'; osc.frequency.setValueAtTime(115, now); osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);
  gain.gain.setValueAtTime(0.45, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
  osc.connect(gain).connect(audioCtx.destination); osc.start(now); osc.stop(now + 0.56);
}
function playRifleSfx() {
  if (!audioEnabled || !audioCtx) return;
  const now = audioCtx.currentTime, len = Math.floor(audioCtx.sampleRate * 0.14), buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random()*2-1) * Math.pow(1 - i/len, 2.4);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const f = audioCtx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(1400, now);
  const g = audioCtx.createGain(); g.gain.setValueAtTime(0.14, now);
  src.connect(f).connect(g).connect(audioCtx.destination); src.start(now);
}

// 10. CAMERA PRESETS
const CAM_PRESETS = {
  overview: { pos: new THREE.Vector3(-22, 23, 27), target: new THREE.Vector3(2.5, 1.5, -1.0) },
  tank:     { pos: new THREE.Vector3(-11.2, 3.4, 7.6), target: new THREE.Vector3(-4.2, 1.4, 0.3) },
  squad:    { pos: new THREE.Vector3(-4.8, 2.9, 12.0), target: new THREE.Vector3(0.4, 1.2, 5.8) },
  village:  { pos: new THREE.Vector3(14.5, 11.5, 21.5), target: new THREE.Vector3(-2.0, 3.0, -7.5) },
  combat:   { pos: new THREE.Vector3(-2.0, 11.5, 21.0), target: new THREE.Vector3(12.5, 2.2, -2.5) },
};
let camLerp = null;
function setCameraPreset(name, instant = false) {
  const p = CAM_PRESETS[name]; if (!p) return;
  document.querySelectorAll('.cam-btn').forEach(b => b.classList.toggle('active', b.dataset.cam === name));
  if (instant) { camera.position.copy(p.pos); controls.target.copy(p.target); controls.update(); camLerp = null; }
  else camLerp = { pos: p.pos.clone(), target: p.target.clone() };
}
document.querySelectorAll('.cam-btn').forEach(btn => btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam, false)));

// 11. MAIN ASYNC SCENE ASSEMBLY
async function init() {
  setProgress(8, 'Loading European HDRI environment & PBR terrain...');
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdrTex = await new Promise((res, rej) => rgbeLoader.load('./assets/hdri/environment.hdr', res, undefined, rej));
  const envRT = pmrem.fromEquirectangular(hdrTex);
  scene.environment = envRT.texture; scene.background = envRT.texture; scene.backgroundBlurriness = 0.06;
  hdrTex.dispose(); pmrem.dispose();

  await buildTerrain();
  setProgress(24, 'Loading Abrams M1A2 SEPv3 & Cougar MRAP...');
  const [abramsGltf, mrapGltf, soldierGltf, rifleGltf, vfxSmoke, vfxFire, vfxFlash, vfxCrater] = await Promise.all([
    loadGLB('./demo/assets/abrams_m1a2.glb'),
    loadGLB('./assets/models/recon_mrap.glb'),
    loadGLB('./assets/models/soldier.glb'),
    loadGLB('./demo/assets/ph_rifle.glb'),
    loadTex('./assets/textures/vfx_smoke.png', true),
    loadTex('./assets/textures/vfx_fire.png', true),
    loadTex('./assets/textures/vfx_flash.png', true),
    loadTex('./assets/textures/vfx_crater.png', true),
  ]);

  setProgress(52, 'Loading Poly Haven European architecture & village props...');
  const [aptGltf, facGltf, fortGltf, barrierGltf, crateGltf, ammoGltf, barrelGltf, jerryGltf, clayRoofD, clayRoofN, clayRoofA, slateRoofD, slateRoofN, slateRoofA] = await Promise.all([
    loadGLB('./demo/assets/ph_apartments_facade.glb'),
    loadGLB('./demo/assets/ph_factory_facade.glb'),
    loadGLB('./demo/assets/ph_fort.glb'),
    loadGLB('./demo/assets/ph_barrier.glb'),
    loadGLB('./demo/assets/ph_crate.glb'),
    loadGLB('./demo/assets/ph_ammo_box.glb'),
    loadGLB('./demo/assets/ph_barrel.glb'),
    loadGLB('./demo/assets/ph_jerrycan.glb'),
    loadTex('./assets/textures/clay_roof_tiles_02_diff.jpg', true),
    loadTex('./assets/textures/clay_roof_tiles_02_nor.jpg', false),
    loadTex('./assets/textures/clay_roof_tiles_02_arm.jpg', false),
    loadTex('./assets/textures/grey_roof_tiles_02_diff.jpg', true),
    loadTex('./assets/textures/grey_roof_tiles_02_nor.jpg', false),
    loadTex('./assets/textures/grey_roof_tiles_02_arm.jpg', false),
  ]);

  setProgress(78, 'Loading Poly Haven photogrammetry forest & foliage...');
  const [treeGltf, shrubGltf, deadTrunkGltf, stumpGltf, branchesGltf, fernGltf, grassGltf, rockMossGltf, boulderGltf] = await Promise.all([
    loadGLB('./demo/assets/ph_tree_broadleaf.glb'),
    loadGLB('./assets/models/shrub_01.glb'),
    loadGLB('./demo/assets/ph_dead_trunk.glb'),
    loadGLB('./demo/assets/ph_stump.glb'),
    loadGLB('./demo/assets/ph_branches.glb'),
    loadGLB('./demo/assets/ph_fern.glb'),
    loadGLB('./demo/assets/ph_grass.glb'),
    loadGLB('./demo/assets/ph_rock_moss.glb'),
    loadGLB('./assets/models/boulder_01.glb'),
  ]);

  setProgress(90, 'Assembling battlefield diorama & combat choreography...');
  const vfx = new CombatVFX({ smoke: vfxSmoke, fire: vfxFire, flash: vfxFlash, crater: vfxCrater });

  const clayRoofMat = new THREE.MeshStandardMaterial({ map: clayRoofD, normalMap: clayRoofN, roughnessMap: clayRoofA, aoMap: clayRoofA, roughness: 0.85 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ map: slateRoofD, normalMap: slateRoofN, roughnessMap: slateRoofA, aoMap: slateRoofA, roughness: 0.82 });

  const bldgNW = buildModularBuilding(aptGltf.scene, clayRoofMat, { baysX: 3, baysZ: 2, stories: 2, isFactory: false });
  bldgNW.position.set(-10.5, getTerrainHeight(-10.5, -10.5) - 0.15, -10.5); bldgNW.rotation.y = 0.08; scene.add(bldgNW);
  const bldgNE = buildModularBuilding(facGltf.scene, slateRoofMat, { baysX: 4, baysZ: 2, stories: 2, isFactory: true });
  bldgNE.position.set(11.0, getTerrainHeight(11.0, -11.5) - 0.15, -11.5); bldgNE.rotation.y = -0.06; scene.add(bldgNE);
  const bldgEast = buildModularBuilding(aptGltf.scene, clayRoofMat, { baysX: 2, baysZ: 2, stories: 2, isFactory: false, damaged: true });
  bldgEast.position.set(20.5, getTerrainHeight(20.5, -2.5) - 0.15, -2.5); bldgEast.rotation.y = -Math.PI / 2 + 0.1; scene.add(bldgEast);
  const bldgSW = buildModularBuilding(aptGltf.scene, slateRoofMat, { baysX: 2, baysZ: 2, stories: 1, isFactory: false });
  bldgSW.position.set(-12.5, getTerrainHeight(-12.5, 11.5) - 0.15, 11.5); bldgSW.rotation.y = Math.PI / 2 - 0.12; scene.add(bldgSW);

  function placeFortPart(name, x, z, rotY, scale = 0.36) {
    const src = fortGltf.scene.getObjectByName(name); if (!src) return;
    const obj = src.clone(true); obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.setScalar(scale); obj.updateMatrixWorld(true);
    const fb = new THREE.Box3().setFromObject(obj);
    obj.position.set(x - (fb.min.x + fb.max.x) * 0.5, getTerrainHeight(x, z) - fb.min.y - 0.12, z - (fb.min.z + fb.max.z) * 0.5); obj.rotation.y = rotY;
    enableShadows(obj, true, true); scene.add(obj);
  }
  placeFortPart('modular_fort_01_wall_thin_straight_04', 15.2, -3.5, 0.08, 0.36);
  placeFortPart('modular_fort_01_wall_thin_gate_01', 15.5, 2.5, -0.05, 0.36);
  placeFortPart('modular_fort_01_wall_thin_corner_01', 14.8, -8.2, 0.1, 0.34);
  placeFortPart('modular_fort_01_wall_thin_straight_03', -4.8, -9.8, Math.PI / 2, 0.30);

  function placeProp(gltf, x, z, rotY, scale = 1.0) {
    const obj = gltf.scene.clone(true); obj.scale.setScalar(scale); obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    obj.position.set(x, getTerrainHeight(x, z) - b.min.y, z); obj.rotation.y = rotY;
    enableShadows(obj, true, true); scene.add(obj); return obj;
  }
  placeProp(barrierGltf, -0.4, 4.4, 0.22, 0.95);
  placeProp(barrierGltf, 2.4, 4.9, -0.18, 0.95);
  placeProp(barrierGltf, -2.8, 5.1, 0.45, 0.95);
  placeProp(barrierGltf, 12.8, 0.8, 1.48, 0.95);
  placeProp(barrierGltf, 13.0, -2.4, 1.65, 0.95);
  placeProp(crateGltf, -1.6, 5.6, 0.3, 1.15);
  placeProp(crateGltf, 1.1, 5.9, -0.4, 1.1);
  placeProp(ammoGltf, 0.2, 5.3, 0.6, 1.25);
  placeProp(ammoGltf, -0.9, 5.1, -0.2, 1.2);
  placeProp(barrelGltf, -5.8, -6.4, 0.0, 1.05);
  placeProp(barrelGltf, -5.0, -6.8, 0.7, 1.05);
  placeProp(jerryGltf, -5.4, -5.8, 1.1, 1.2);
  placeProp(jerryGltf, 1.8, 5.7, 0.5, 1.2);
  placeProp(crateGltf, 14.2, -1.0, 0.2, 1.2);
  placeProp(barrelGltf, 13.9, -4.4, 0.4, 1.1);
  placeProp(barrelGltf, 14.5, -4.9, 1.2, 1.1);

  const mrap = mrapGltf.scene.clone(true); mrap.updateMatrixWorld(true);
  const mb = new THREE.Box3().setFromObject(mrap);
  mrap.scale.setScalar(6.2 / Math.max(mb.getSize(new THREE.Vector3()).x, mb.getSize(new THREE.Vector3()).z));
  mrap.updateMatrixWorld(true);
  const mb2 = new THREE.Box3().setFromObject(mrap);
  mrap.position.set(-5.8, getTerrainHeight(-5.8, 11.2) - mb2.min.y, 11.2); mrap.rotation.y = 0.75;
  enableShadows(mrap, true, true); scene.add(mrap);

  const treeVariants = [];
  treeGltf.scene.traverse(c => { if (c.isMesh) treeVariants.push(c); });
  function placeTree(x, z, scale, rotY, vi = 0) {
    const src = treeVariants[vi % treeVariants.length] || treeGltf.scene;
    const obj = src.clone(true); obj.position.set(0, 0, 0); obj.scale.setScalar(scale); obj.rotation.y = rotY; obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    obj.position.set(x, getTerrainHeight(x, z) - b.min.y - 0.08, z);
    if (obj.material) {
      obj.material = obj.material.clone(); obj.material.alphaTest = 0.35; obj.material.side = THREE.DoubleSide;
      obj.material.color.multiply(new THREE.Color(0x6d8254)).multiplyScalar(0.78 + hash2(x * 3.1, z * 2.7) * 0.32);
    }
    enableShadows(obj, true, true); scene.add(obj);
  }
  const treeCoords = [
    [-19,-15,3.8],[-23,-10,4.4],[-18,-5,3.5],[-24,-4,4.6],[-21,2,4.1],[-26,6,4.8],[-19,8,3.4],[-23,14,4.2],[-18,17,3.9],[-27,-14,4.9],[-29,-2,5.0],[-28,11,4.5],
    [-24,-22,5.0],[-19,-23,4.7],[-15,-21,4.5],[-11,-24,5.1],[-8,-22,4.8],[-4,-24,4.9],[0,-21,4.2],[4,-24,5.0],[7,-23,4.9],[12,-24,4.7],[16,-21,4.4],[20,-23,5.0],[22,-18,4.7],[26,-12,4.3],[28,-19,4.9],[30,-8,4.6],
    [14,12,3.6],[19,10,4.2],[23,14,4.6],[16,18,4.1],[22,20,4.8],[10,17,3.5],[27,6,4.5],[26,-3,4.2],
    [-14,-4.5,1.8],[-16,4.8,1.9],[8.5,9.5,2.0],[11.5,8.2,1.6],[-7.5,-15.5,2.4],[4.5,-15.2,2.2],
  ];
  treeCoords.forEach(([x, z, sc], i) => placeTree(x, z, sc, hash2(x, z) * 6.28, i));

  placeProp(deadTrunkGltf, -15.5, 4.6, 0.4, 1.1);
  placeProp(deadTrunkGltf, 12.2, 11.4, -0.8, 1.0);
  placeProp(stumpGltf, -14.2, -3.9, 0.2, 1.15);
  placeProp(stumpGltf, 10.6, 13.0, 1.4, 1.1);
  placeProp(branchesGltf, -16.8, -1.8, 0.5, 1.2);
  placeProp(branchesGltf, 13.5, 10.2, 1.9, 1.2);

  const rockNodes = [], fernNodes = [], grassNodes = [];
  rockMossGltf.scene.traverse(c => { if (c.isMesh) rockNodes.push(c); });
  fernGltf.scene.traverse(c => { if (c.isMesh) fernNodes.push(c); });
  grassGltf.scene.traverse(c => { if (c.isMesh) grassNodes.push(c); });
  const scatterPos = [[-13.5,-3.8],[-16.2,3.8],[-14.8,6.2],[-9.2,6.5],[-6.0,-5.8],[7.2,6.4],[10.4,7.2],[12.5,8.8],[16.5,7.5],[18.0,4.8],[6.5,-6.2],[-1.5,-7.2],[16.2,-9.8],[-17.5,-8.5],[11.5,14.2]];
  scatterPos.forEach(([x, z], i) => {
    placeProp(shrubGltf, x, z, hash2(x, z) * 6.28, 0.85 + hash2(z, x) * 0.65);
    if (rockNodes.length && i % 2 === 0) {
      const rObj = rockNodes[i % rockNodes.length].clone(true); rObj.scale.setScalar(0.55 + hash2(x, z) * 0.45);
      rObj.position.set(x + 1.1, getTerrainHeight(x + 1.1, z - 0.6) - 0.05, z - 0.6); rObj.rotation.y = hash2(z, x) * 6.28;
      enableShadows(rObj, true, true); scene.add(rObj);
    }
    if (fernNodes.length) {
      const fObj = fernNodes[i % fernNodes.length].clone(true); fObj.scale.setScalar(1.15 + hash2(x + 2, z) * 0.6);
      fObj.position.set(x - 0.8, getTerrainHeight(x - 0.8, z + 0.7), z + 0.7); fObj.rotation.y = hash2(x, z + 1) * 6.28;
      enableShadows(fObj, false, true); scene.add(fObj);
    }
  });
  for (let i = 0; i < 48; i++) {
    const gx = (hash2(i * 1.7, 3.1) - 0.5) * 44, gz = (hash2(2.3, i * 2.9) - 0.5) * 40;
    const rd = getRoadDistance(gx, gz);
    if (rd < 2.5 || rd > 14.0 || !grassNodes.length) continue;
    const gObj = grassNodes[i % grassNodes.length].clone(true); gObj.scale.setScalar(1.25 + hash2(gx, gz) * 0.9);
    gObj.position.set(gx, getTerrainHeight(gx, gz) - 0.02, gz); gObj.rotation.y = hash2(gz, gx) * 6.28;
    enableShadows(gObj, false, true); scene.add(gObj);
  }
  placeProp(boulderGltf, -16.5, -5.8, 0.8, 0.65);
  placeProp(boulderGltf, 16.2, 9.2, 2.1, 0.58);

  // ELEMENT 1: ABRAMS M1A2 SEPv3
  const abrams = buildAbramsTank(abramsGltf);
  const tankState = { x: -5.2, z: 0.3, heading: Math.PI / 2 - 0.14, phase: 0, fireCooldown: 1.8 };
  abrams.root.position.set(tankState.x, getTerrainHeight(tankState.x, tankState.z), tankState.z);
  abrams.root.rotation.y = tankState.heading;
  scene.add(abrams.root);

  // ELEMENT 2: RIGGED SKELETAL INFANTRY SQUAD
  const squad = [];
  const squadSpecs = [
    { name: 'Alpha-1', startX: -1.4, startZ: 7.6, coverX: -0.4, coverZ: 6.3, role: 'bound', fireDelay: 0.8 },
    { name: 'Alpha-2', startX: 1.0,  startZ: 8.2, coverX: 2.1,  coverZ: 6.6, role: 'bound', fireDelay: 1.5 },
    { name: 'Alpha-3', startX: -3.1, startZ: 6.6, coverX: -3.1, coverZ: 6.6, role: 'hold',  fireDelay: 0.4 },
    { name: 'Alpha-4', startX: 3.4,  startZ: 6.4, coverX: 3.4,  coverZ: 6.4, role: 'hold',  fireDelay: 2.1 },
  ];
  const rifleBase = rifleGltf.scene.clone(true); rifleBase.updateMatrixWorld(true);
  const rb = new THREE.Box3().setFromObject(rifleBase);
  const rScale = 1.05 / Math.max(rb.getSize(new THREE.Vector3()).x, rb.getSize(new THREE.Vector3()).z);
  for (const spec of squadSpecs) {
    const model = SkeletonUtils.clone(soldierGltf.scene);
    model.scale.setScalar(1.05);
    model.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true; c.receiveShadow = true;
        if (c.material) { c.material = c.material.clone(); c.material.color.multiply(new THREE.Color(0x8a9178)); c.material.roughness = 0.82; }
      }
    });
    let handBone = null;
    model.traverse((c) => { if (c.isBone && /RightHand$/i.test(c.name)) handBone = c; });
    const rifle = rifleBase.clone(true);
    rifle.scale.setScalar(rScale * 92); rifle.rotation.set(-0.35, -Math.PI / 2, 0.25); rifle.position.set(-2, 10, 6);
    enableShadows(rifle, true, false);
    if (handBone) handBone.add(rifle);
    const mixer = new THREE.AnimationMixer(model);
    const clips = {};
    for (const cl of soldierGltf.animations) clips[cl.name] = mixer.clipAction(cl);
    const startClip = spec.role === 'bound' ? (clips.Run || clips.Walk || clips.Idle) : (clips.Idle || Object.values(clips)[0]);
    if (startClip) startClip.play();
    const pos = new THREE.Vector3(spec.startX, getTerrainHeight(spec.startX, spec.startZ), spec.startZ);
    model.position.copy(pos); scene.add(model);
    squad.push({ ...spec, model, mixer, clips, activeClip: startClip, pos, state: spec.role === 'bound' ? 'moving' : 'firing', fireTimer: spec.fireDelay, burstLeft: 0, burstGap: 0 });
  }

  const enemyTargets = [new THREE.Vector3(15.2, 1.8, -2.8), new THREE.Vector3(15.4, 1.6, 1.8), new THREE.Vector3(18.5, 2.4, -2.2)];
  let targetIdx = 0;
  function fireAbramsMainGun() {
    const tgt = enemyTargets[targetIdx % enemyTargets.length].clone();
    tgt.x += (Math.random() - 0.5) * 1.4; tgt.z += (Math.random() - 0.5) * 1.4; targetIdx++;
    abrams.root.updateMatrixWorld(true);
    const muzzleWorld = new THREE.Vector3(); abrams.muzzleMarker.getWorldPosition(muzzleWorld);
    const dir = tgt.clone().sub(muzzleWorld).normalize();
    abrams.recoil = 0.58; abrams.pitchVel = -0.34; abrams.muzzleLight.intensity = 24;
    vfx.spawnMuzzleBlast(muzzleWorld, dir, true);
    vfx.spawnTracer(muzzleWorld, tgt, 72, true, (hitPos) => vfx.spawnExplosion(hitPos));
    playCannonSfx();
  }
  function triggerSalvo() {
    fireAbramsMainGun();
    squad.forEach((s, idx) => { s.burstLeft = 3; s.burstGap = 0.08 * idx; });
  }
  document.getElementById('btn-salvo').addEventListener('click', triggerSalvo);
  const audioBtn = document.getElementById('btn-audio');
  audioBtn.addEventListener('click', () => {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    audioEnabled = !audioEnabled;
    audioBtn.textContent = audioEnabled ? 'SFX On' : 'SFX Off';
    audioBtn.classList.toggle('muted', !audioEnabled);
  });

  window.__DEMO__ = {
    ready: true,
    setCamera: (name) => setCameraPreset(name, true),
    triggerSalvo,
    spawnExplosionNow: () => vfx.spawnExplosion(new THREE.Vector3(14.8, 1.0, -2.0)),
    getStats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  };

  let sceneTris = 0;
  scene.traverse(c => { if (c.isMesh && c.geometry) { const idx = c.geometry.index; sceneTris += idx ? idx.count / 3 : (c.geometry.attributes.position?.count || 0) / 3; } });
  const sceneTrisK = Math.round(sceneTris / 1000);
  statsPill.textContent = sceneTrisK + 'k tris · GTAO + PBR';
  setProgress(100, 'Ready');
  setTimeout(() => loaderEl.classList.add('done'), 180);

  const clock = new THREE.Clock();
  let enemyFireTimer = 2.6, fpsFrames = 0, fpsTime = 0;
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
    if (camLerp) {
      camera.position.lerp(camLerp.pos, Math.min(1, dt * 5.2));
      controls.target.lerp(camLerp.target, Math.min(1, dt * 5.2));
      if (camera.position.distanceTo(camLerp.pos) < 0.08) camLerp = null;
    }
    controls.update();
    tankState.phase += dt * 0.22;
    tankState.x = -5.2 + Math.sin(tankState.phase) * 2.1;
    tankState.z = 0.3 + Math.sin(tankState.x * 0.045) * 1.4;
    abrams.root.position.set(tankState.x, getTerrainHeight(tankState.x, tankState.z), tankState.z);
    const tNorm = getTerrainNormal(tankState.x, tankState.z);
    const targetPitch = Math.asin(THREE.MathUtils.clamp(-tNorm.x * Math.sin(tankState.heading) - tNorm.z * Math.cos(tankState.heading), -0.35, 0.35));
    const targetRoll = Math.asin(THREE.MathUtils.clamp(tNorm.x * Math.cos(tankState.heading) - tNorm.z * Math.sin(tankState.heading), -0.35, 0.35));
    abrams.pitchVel += (targetPitch - abrams.pitchAngle) * 26.0 * dt;
    abrams.pitchVel *= Math.pow(0.84, dt * 60);
    abrams.pitchAngle += abrams.pitchVel * dt;
    abrams.rollAngle = THREE.MathUtils.lerp(abrams.rollAngle, targetRoll + Math.sin(t * 14) * 0.002, dt * 6);
    abrams.suspensionGroup.rotation.x = abrams.pitchAngle;
    abrams.suspensionGroup.rotation.z = abrams.rollAngle;
    const curTgt = enemyTargets[targetIdx % enemyTargets.length];
    let relYaw = Math.atan2(curTgt.x - tankState.x, curTgt.z - tankState.z) - tankState.heading;
    while (relYaw > Math.PI) relYaw -= Math.PI * 2; while (relYaw < -Math.PI) relYaw += Math.PI * 2;
    abrams.turretYaw = THREE.MathUtils.lerp(abrams.turretYaw, relYaw, dt * 1.8);
    abrams.turretPivot.rotation.y = abrams.turretYaw;
    if (abrams.recoil > 0.001) {
      abrams.recoil = THREE.MathUtils.lerp(abrams.recoil, 0, dt * 7.5);
      abrams.gunGroup.position.copy(abrams.localGunForward).multiplyScalar(-abrams.recoil);
    }
    if (abrams.muzzleLight.intensity > 0.05) abrams.muzzleLight.intensity = THREE.MathUtils.lerp(abrams.muzzleLight.intensity, 0, dt * 22);
    tankState.fireCooldown -= dt;
    if (tankState.fireCooldown <= 0) { fireAbramsMainGun(); tankState.fireCooldown = 4.6; }
    for (const s of squad) {
      s.mixer.update(dt);
      const tgt = enemyTargets[0];
      if (s.state === 'moving') {
        const dest = new THREE.Vector3(s.coverX, getTerrainHeight(s.coverX, s.coverZ), s.coverZ);
        const toDest = dest.clone().sub(s.pos);
        if (Math.hypot(toDest.x, toDest.z) > 0.15) {
          toDest.y = 0; toDest.normalize();
          s.pos.x += toDest.x * 2.1 * dt; s.pos.z += toDest.z * 2.1 * dt; s.pos.y = getTerrainHeight(s.pos.x, s.pos.z);
          s.model.position.copy(s.pos); s.model.rotation.y = Math.atan2(toDest.x, toDest.z) + Math.PI;
        } else {
          s.state = 'firing';
          if (s.clips.Idle && s.activeClip !== s.clips.Idle) { s.activeClip?.fadeOut(0.25); s.clips.Idle.reset().fadeIn(0.25).play(); s.activeClip = s.clips.Idle; }
        }
      } else {
        s.model.rotation.y = THREE.MathUtils.lerp(s.model.rotation.y, Math.atan2(tgt.x - s.pos.x, tgt.z - s.pos.z) + Math.PI, dt * 6);
        s.fireTimer -= dt;
        if (s.fireTimer <= 0 && s.burstLeft === 0) { s.burstLeft = 3; s.burstGap = 0; s.fireTimer = 2.6 + Math.random() * 1.8; }
        if (s.burstLeft > 0) {
          s.burstGap -= dt;
          if (s.burstGap <= 0) {
            s.burstLeft--; s.burstGap = 0.14;
            const muzzle = s.pos.clone().add(new THREE.Vector3(0, 1.38, 0));
            const aimPt = tgt.clone().add(new THREE.Vector3((Math.random()-0.5)*2, (Math.random()-0.5)*0.8, (Math.random()-0.5)*2));
            const dir = aimPt.clone().sub(muzzle).normalize(); muzzle.addScaledVector(dir, 0.55);
            vfx.spawnMuzzleBlast(muzzle, dir, false); vfx.spawnTracer(muzzle, aimPt, 58, false); playRifleSfx();
          }
        }
      }
    }
    enemyFireTimer -= dt;
    if (enemyFireTimer <= 0) {
      enemyFireTimer = 2.2 + Math.random() * 1.8;
      const eO = new THREE.Vector3(14.6, getTerrainHeight(14.6, -2.5) + 1.5, -2.5 + (Math.random()-0.5)*4);
      const eT = new THREE.Vector3(-0.5 + (Math.random()-0.5)*5, 1.2, 4.5 + (Math.random()-0.5)*2.5);
      vfx.spawnMuzzleBlast(eO, eT.clone().sub(eO).normalize(), false); vfx.spawnTracer(eO, eT, 52, false);
    }
    vfx.update(dt);
    composer.render();
    fpsFrames++; fpsTime += dt;
    if (fpsTime >= 0.5) {
      statsPill.textContent = Math.round(fpsFrames / fpsTime) + ' FPS · ' + sceneTrisK + 'k tris · GTAO + PBR';
      fpsFrames = 0; fpsTime = 0;
    }
  }
  animate();
}
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); composer.setSize(w, h);
});
init().catch((err) => { console.error('Demo init failed:', err); loaderStatus.textContent = 'Error: ' + err.message; });
