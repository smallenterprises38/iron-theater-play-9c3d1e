import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { installCutoutAwareAO } from './cutout-ao.js';
import { prepareMagazineProp, updateMagazineProp } from './magazine-prop.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PROFILES, resolveQuality, renderPixelRatio, shadowMapSize, terrainAxis, particleSlot, makeRandom } from './render-quality.js';
import { attachTerrainMaterial } from './terrain-material.js';
import { SLICE, BUILDINGS, terrainHeight, roadEW, roadNS, roadDist, layerWeights, groundContact, hash, noise, fbm as terrainFbm, inBuilding, fieldChannels } from './slice-layout.js';
import { buildVillage, weatherArchitecture, damageVillageBuilding, ruinEffectAnchors } from './village-buildings.js';
import { buildWoodland, buildMeadow } from './village-vegetation.js';
import { calibrateVehicleMaterials, weaponMuzzle, captureRestPose, applyCoverPose } from './unit-presentation.js';
import { SQUAD_LAYOUT, sampleInfantryPerformance, resolveInfantryBones, validateInfantryBones, remapInfantryClip, chooseInfantryAction, nextActionTime, resetInfantryPose, applyInfantryStance, addInfantryGear } from './infantry-motion.js';
import { MODEL_SLOTS, resolveModelSlots, prepareTankRig, advanceTankDrive, tankMuzzle } from './model-slots.js';
import { makeContactTexture, createContactShadow, projectContactShadow, addVehicleContacts } from './contact-shadow.js';

import { makeBattleSky, makeHorizonSmoke } from './atmosphere.js';
import { makeBattleEffectTextures, makeRuinFire, makeCannonFlashPool } from './battle-effects.js';
import { buildBattlefieldDressing } from './battlefield-dressing.js';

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
const activeSlots = resolveModelSlots(params.get('models'));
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
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: params.get('qa') === '1' });
let pixelRatio = renderPixelRatio(window.innerWidth, window.innerHeight, window.devicePixelRatio, quality);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = .92;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = makeBattleSky(qualityKey,seed);
scene.backgroundIntensity=.88;
scene.fog = new THREE.FogExp2(0x899aa3, 0.0028);

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.25, 320);
camera.position.set(-20.5, 22.0, 22.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.46;
controls.minDistance = 4.0;
controls.maxDistance = 118;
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
    installCutoutAwareAO(gtaoPass);
    gtaoPass.updateGtaoMaterial({
      radius: 0.76, distanceExponent: 1.45, thickness: 0.68, scale: 1.0,
      samples: quality.aoSamples, distanceFallOff: 1.0, screenSpaceRadius: false,
    });
    gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4,
      radiusExponent: 2, rings: 2, samples: quality.aoSamples });
    gtaoPass.blendIntensity = 0.73;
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
let renderCalls = 0, renderTriangles = 0, renderSerial = 0;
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
  renderSerial++;
  renderCalls = renderer.info.render.calls;
  renderTriangles = renderer.info.render.triangles;
}

// ============================================================================
// 2. DRAMATIC LOW-ANGLE EUROPEAN LATE-AFTERNOON SUNLIGHT & 4096 SHADOWS
// ============================================================================
const sun = new THREE.DirectionalLight(0xffe6c6, 2.75);
sun.position.set(-43, 36, 27); // Natural late-afternoon European daylight
sun.castShadow = true;
const shadowSize = shadowMapSize(quality, renderer.capabilities.maxTextureSize);
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.near = 6;
sun.shadow.camera.far = 135;
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
sun.shadow.bias = -0.00010;
sun.shadow.normalBias = 0.026;
scene.add(sun);

// Cool sky / deep warm-earth ambient fill so shadows stay rich & dark
scene.add(new THREE.HemisphereLight(0xbcc9db, 0x746347, 0.58));
const bounce = new THREE.DirectionalLight(0xd0dbeb, 0.12);
bounce.position.set(-30, 10, -24);
scene.add(bounce);

// ============================================================================
// 3. TERRAIN HEIGHT & RUTTED CROSSROADS LAYOUT
// ============================================================================
const hash2 = hash;
const fbm = terrainFbm;
const getRoadEWCenter = roadEW, getRoadNSCenter = roadNS, getRoadDistance = roadDist;
const getTerrainHeight = terrainHeight;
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
  const axis = terrainAxis(SLICE.visualHalf, 32, quality.terrainInnerStep, Math.max(3.3,quality.terrainOuterStep));
  const size = axis.length;
  const geo = new THREE.PlaneGeometry(SLICE.visualHalf*2, SLICE.visualHalf*2, size-1, size-1);
  geo.rotateX(-Math.PI/2);
  const pos=geo.attributes.position, splat=new Float32Array(pos.count*4), contact=new Float32Array(pos.count), field=new Float32Array(pos.count*4);
  for(let i=0;i<pos.count;i++){
    const x=axis[i%size],z=axis[Math.floor(i/size)];
    pos.setXYZ(i,x,getTerrainHeight(x,z),z);
    splat.set(layerWeights(x,z),i*4);
    field.set(fieldChannels(x,z),i*4);
    contact[i]=groundContact(x,z);
    geo.attributes.uv.setXY(i,(x+SLICE.visualHalf)/(SLICE.visualHalf*2),(z+SLICE.visualHalf)/(SLICE.visualHalf*2));
  }
  geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  geo.setAttribute('aField',new THREE.BufferAttribute(field,4));
  geo.setAttribute('aGroundContact', new THREE.BufferAttribute(contact, 1));
  geo.computeVertexNormals();

  const mat = attachTerrainMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.94, metalness: 0, envMapIntensity: 0.24,
  }), { grassD, forestD, cobbleD, mudD, rockD, grassN, cobbleN, grassA, forestA, cobbleA, mudA, rockA, sky:scene.background }, quality);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// Raised weathered stone curbs & village sidewalk slabs along the asphalt crossroads
function buildRoadCurbsAndPavements(stoneMat) {
  const curbGeo = new THREE.BoxGeometry(1.58, 0.16, 0.24);
  const slabGeo = new THREE.BoxGeometry(1.58, 0.105, 1.35);
  const curbMat = stoneMat.clone();
  curbMat.color = new THREE.Color(0x969185);
  curbMat.roughness = 0.92;
  const slabMat = stoneMat.clone();
  slabMat.color = new THREE.Color(0xaaa79c);
  slabMat.roughness = 0.97;
  weatherArchitecture(curbMat,{ground:true});weatherArchitecture(slabMat,{ground:true});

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
  curbMatrices.forEach((m, i) => {
    curbMesh.setMatrixAt(i, m);const v=.76+hash(i,8)*.21;curbMesh.setColorAt(i,new THREE.Color().setRGB(v,v*.97,v*.91));
  });
  curbMesh.instanceMatrix.needsUpdate = true;
  curbMesh.castShadow = true; curbMesh.receiveShadow = true;
  scene.add(curbMesh);

  const slabMesh = new THREE.InstancedMesh(slabGeo, slabMat, slabMatrices.length);
  slabMatrices.forEach((m, i) => {
    slabMesh.setMatrixAt(i, m);const v=.78+hash(i,13)*.21;slabMesh.setColorAt(i,new THREE.Color().setRGB(v,v*.98,v*.95));
  });
  slabMesh.instanceMatrix.needsUpdate = true;
  slabMesh.castShadow = false; slabMesh.receiveShadow = true;
  scene.add(slabMesh);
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
    this.cannonFlash=makeCannonFlashPool(this.group,texs.cannonFlash);
    this.decalGroup = new THREE.Group();
    scene.add(this.decalGroup);
    vfxScene.add(new THREE.AmbientLight(0xffffff, 0.9));
    this.debrisGeo = new THREE.BoxGeometry(.13,.085,.18);
    this.debrisLimit=qualityKey==="mobile"?16:qualityKey==="balanced"?28:40;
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
      // Directional, short-lived core at the articulated barrel tip.
      this.cannonFlash.trigger(pos,dir);
      // Forward muzzle smoke puff (warm dusty tan-grey)
      for (let i = 0; i < detailCount(4); i++) {
        const spread = new THREE.Vector3((random() - 0.5) * .65, random() * .28, (random() - 0.5) * .65);
        this.spawnSprite(this.texSmoke, pos.clone().addScaledVector(dir, .42 + random() * .45),
          dir.clone().multiplyScalar(1.75 + random() * .85).add(spread),
          0.78, 1.70 + random() * .55, .82 + random() * .55, 0xb9afa0, 0.47, false, 0.96, 0.45, 2);
      }
      // Ground dust shockwave kicked up under the cannon barrel
      const groundPos = pos.clone().addScaledVector(dir,1.35);
      groundPos.y = getTerrainHeight(groundPos.x, groundPos.z) + 0.35;
      const dustCount = detailCount(3);
      for (let i = 0; i < dustCount; i++) {
        const a = (i / dustCount) * Math.PI * 2 + random() * 0.3;
        const spd = .85 + random() * .75;
        this.spawnSprite(this.texSmoke, groundPos.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, 0.1, Math.sin(a) * 0.7)),
          new THREE.Vector3(Math.cos(a) * spd, 0.4 + random() * 0.5, Math.sin(a) * spd),
          .48, 1.35, .50 + random() * .35, 0xb8aa94, .22, false, 0.95, 0.28, 2);
      }
      this.pulseLight(pos.clone().addScaledVector(dir, 1.2), 0xffb858, 18, 26, 0.22);
    } else {
      // M4A1 / Coax crisp golden flash
      this.spawnSprite(this.texFlash, pos, dir.clone().multiplyScalar(0.8), 0.17, 0.33, 0.055, 0xfff1cb, 0.88, true, 0.9, 0);
      this.spawnSprite(this.texSmoke, pos, new THREE.Vector3(0.3, 0.4, -0.2), .11, .38, .32, 0xc8bfb2, .22, false, 0.95, 0.35);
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
    const len = isHeavy ? 1.25 : .72;
    const rad = isHeavy ? 0.020 : 0.009;
    const geo = new THREE.CylinderGeometry(rad, rad * 0.45, len, 6);
    geo.rotateX(Math.PI / 2);
    geo.translate(0,0,len*.5);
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
    this.spawnSprite(this.texFlash, pos.clone().add(new THREE.Vector3(0, 0.9, 0)), new THREE.Vector3(0, 0.8, 0), 0.68 * scale, 1.45 * scale, 0.095, 0xffd9a6, .65, true, 0.88, 0.3);
    for (let i = 0; i < detailCount(6); i++) {
      const off = new THREE.Vector3((random() - 0.5) * 1.3 * scale, 0.5 + random() * 1.1 * scale, (random() - 0.5) * 1.3 * scale);
      this.spawnSprite(this.texFire, pos.clone().add(off),
        new THREE.Vector3((random() - 0.5) * 2.2, 2.0 + random() * 2.2, (random() - 0.5) * 2.2),
        0.54 * scale, 1.65 * scale, 0.16 + random() * 0.16, i % 2 === 0 ? 0xd7803b : 0xe9a962, 0.54, false, 0.92, 0.6);
    }
    // Soft sunlit dusty warm-grey billowing smoke clouds (CoH3 style — NO harsh black dots!)
    const smokeTints = [0xbdb4a5, 0xa59c8e, 0xc9c0b0, 0x8f8679, 0x777067];
    for (let i = 0; i < detailCount(5); i++) {
      const off = new THREE.Vector3((random() - 0.5) * .70 * scale, 0.28 + random() * .40 * scale, (random() - 0.5) * .70 * scale);
      const col = smokeTints[i % smokeTints.length];
      this.spawnSprite(this.texSmoke, pos.clone().add(off),
        new THREE.Vector3(.25 + (random() - .5) * .8, .45 + random() * .45, -.12 + (random() - .5) * .7),
        .72 * scale, (1.65 + random() * .48) * scale, .88 + random() * .55, col, .46, false, 0.95, 0.38);
    }
    // Ground dust blast ring
    const blastDustCount = detailCount(3);
    for (let i = 0; i < blastDustCount; i++) {
      const a = (i / blastDustCount) * Math.PI * 2;
      this.spawnSprite(this.texSmoke, pos.clone().add(new THREE.Vector3(Math.cos(a) * 1.0, 0.35, Math.sin(a) * 1.0)),
        new THREE.Vector3(Math.cos(a) * 1.15 * scale, 0.15, Math.sin(a) * 1.15 * scale),
        .54 * scale, 1.25 * scale, .60 + random() * .28, 0xb8ab96, .24, false, 0.90, 0.2);
    }
    // Soft warm dust embers rising from blast (NO dark dodecahedron dots!)
    for (let i = 0; i < detailCount(4); i++) {
      this.spawnSprite(this.texFire, pos.clone().add(new THREE.Vector3((random() - 0.5) * 1.2, 0.6 + random() * 0.8, (random() - 0.5) * 1.2)),
        new THREE.Vector3((random() - 0.5) * 1.8, 1.8 + random() * 1.5, (random() - 0.5) * 1.8),
        0.07 * scale, .19 * scale, 0.22, 0xc98d4b, 0.45, false, 0.92, 0.4);
    }
    this.pulseLight(pos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xd4864b, 6 * scale, 7, 0.16);

    // Short-lived masonry and earth fragments add true 3D motion to the
    // visual explosion. Shared mesh geometry/material; fixed per-profile cap.
    for(let i=0;i<detailCount(9);i++){
      if(this.debris.length>=this.debrisLimit){const first=this.debris.shift();this.group.remove(first.mesh);}
      const m=new THREE.Mesh(this.debrisGeo,this.debrisMat);
      m.position.copy(pos).add(new THREE.Vector3((random()-.5)*.8,.24+random()*.35,(random()-.5)*.8));
      m.rotation.set(random()*3,random()*3,random()*3);m.scale.setScalar(.52+random()*.92);
      this.group.add(m);
      this.debris.push({mesh:m,vel:new THREE.Vector3((random()-.5)*3.2,1.5+random()*2.2,(random()-.5)*3.2),age:0,life:1.0+random()*1.1});
    }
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

  update(dt) {
    this.cannonFlash.update(dt);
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
      const fadeIn = Math.min(1, Math.max(p.priority===2&&!p.additive?.50:0,t * (p.additive ? 12 : 5)));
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
        else this.spawnSprite(this.texSmoke, tr.end, new THREE.Vector3(0.4, 0.9, -0.2), .20, .58, .48, 0xbdb3a3, .26, false, 0.93, 0.35);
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
  overview: { pos: new THREE.Vector3(-39, 43, 45), target: new THREE.Vector3(0, 0.8, -4) },
  tank:     { pos: new THREE.Vector3(-12.5, 4.0, 7.0),   target: new THREE.Vector3(-1.1, 2.25, -0.6),fov:49 },
  squad:    { pos: new THREE.Vector3(2.4, 3.0, 10.0),    target: new THREE.Vector3(4.0, 1.9, 1.5),fov:50 },
  village:  { pos: new THREE.Vector3(-12.0, 16.8, 19.5),  target: new THREE.Vector3(3.8, 1.3, -4.0) },
  combat:   { pos: new THREE.Vector3(-5.2, 12.8, 16.2),   target: new THREE.Vector3(8.8, 2.6, -7.2) },
};
let camLerp = null;
function setCamera(name, instant = false) {
  const p = CAM_PRESETS[name]; if (!p) return;
  document.querySelectorAll('.cam-btn').forEach(b => b.classList.toggle('active', b.dataset.cam === name));
  if (instant) { camera.position.copy(p.pos); controls.target.copy(p.target); camera.fov=p.fov??38;camera.updateProjectionMatrix();controls.update(); camLerp = null; }
  else camLerp = { pos: p.pos.clone(), target: p.target.clone(), fov:p.fov??38, t: 0 };
}

// ============================================================================
// 10. MAIN SCENE ASSEMBLY
// ============================================================================
let ambientSmoke, ruinFire, vfx, abramsRig, squadUnits = [], mixers = [], totalTriangles = 0;
let burningPos = new THREE.Vector3(9.4, 0.2, -6.5);
let burningLight = null;
let contactTexture = null;
let ready = false;
let villageRoots=[],villageMats=null;
const visualStats={artRevision:"4.8",detailWidth:SLICE.half*2,landscapeWidth:SLICE.visualHalf*2,buildings:0,ruinedBuildings:0,treeCount:0,treeTriangles:0,grassTufts:0,turretParts:0};
function refreshArchitectureStats(){
  const metrics=villageRoots.map(r=>r.userData.architecture||{});
  for(const key of ['quoins','lintels','shutters','dormers','porches','doorPanels','openBurntBays','burntInteriorPieces'])visualStats[key]=metrics.reduce((sum,m)=>sum+(m[key]||0),0);
  visualStats.architectureStyles=new Set(metrics.map(m=>m.style)).size;
}

function addContact(x, z, yaw, rx, rz, opacity = Math.min(.64,quality.contactOpacity+.14)) {
  if (!contactTexture) contactTexture = makeContactTexture();
  const contact = createContactShadow(contactTexture, opacity, rx, rz);
  projectContactShadow(contact, x, z, yaw, getTerrainHeight);
  vfxScene.add(contact.mesh);
  return contact;
}

async function init() {
  const initStartMs = performance.now();
  setProgress(8, 'Loading European HDRI sky & rutted PBR terrain...');
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdrTex = await new Promise((res, rej) => rgbeLoader.load('./assets/hdri/environment.hdr', res, undefined, rej));
  const envRT = pmrem.fromEquirectangular(hdrTex);
  scene.environment = envRT.texture;
  // Restrained overcast-daylight HDRI fill (eliminates glossy plastic reflections)
  scene.environmentIntensity = 0.38;
  hdrTex.dispose(); pmrem.dispose();

  const terrainMesh=await buildTerrain();

  setProgress(24, 'Loading Abrams M1A2 SEPv3, Cougar MRAP & NATO Infantry...');
  const timedLoadGLB = async (url) => { const t0 = performance.now(); const res = await loadGLB(url); return { gltf: res, ms: Math.round((performance.now() - t0) * 10) / 10 }; };
  const [abramsLoaded, mrapGltf, soldierLoaded, m4Gltf, vfxFlash, vfxCrater] = await Promise.all([
    timedLoadGLB(activeSlots.tank.url),
    loadGLB('./assets/models/recon_mrap.glb'),
    timedLoadGLB(activeSlots.infantry.url),
    activeSlots.infantry.embeddedWeapon ? Promise.resolve(null) : loadGLB('./demo/assets/m4a1_carbine.glb'),
    loadTex('./assets/textures/vfx_flash.png', true),
    loadTex('./assets/textures/vfx_crater.png', true),
  ]);
  const abramsGltf = abramsLoaded.gltf, natoSoldierGltf = soldierLoaded.gltf;
  visualStats.modelPreset = activeSlots.preset;
  visualStats.tankModelMode = activeSlots.tank.mode;
  visualStats.tankLoadMs = abramsLoaded.ms;
  visualStats.infantryLoadMs = soldierLoaded.ms;

  setProgress(52, 'Loading European architecture, sandbags & modern battlefield props...');
  const [
    barrierGltf, sandbagsGltf, poleGltf, crateGltf, ammoGltf, barrelGltf, jerryGltf,
    clayD,clayN,clayA,slateD,slateN,slateA,stoneD,stoneN,stoneA,
    beigeD,beigeN,beigeA,brickD,brickN,brickA,barkD,barkN,metalD,metalN,paveD,paveN,paveA
  ] = await Promise.all([
    loadGLB('./demo/assets/v4_barrier_lod.glb'),loadGLB('./demo/assets/g3d_sandbags.glb'),
    loadGLB('./demo/assets/g3d_utility_pole.glb'),loadGLB('./demo/assets/ph_crate.glb'),
    loadGLB('./demo/assets/ph_ammo_box.glb'),loadGLB('./demo/assets/ph_barrel.glb'),loadGLB('./demo/assets/ph_jerrycan.glb'),
    loadTex('./assets/textures/clay_roof_tiles_02_diff.jpg',true,.60),loadTex('./assets/textures/clay_roof_tiles_02_nor.jpg',false,.60),loadTex('./assets/textures/clay_roof_tiles_02_arm.jpg',false,.60),
    loadTex('./assets/textures/grey_roof_tiles_02_diff.jpg',true,.68),loadTex('./assets/textures/grey_roof_tiles_02_nor.jpg',false,.68),loadTex('./assets/textures/grey_roof_tiles_02_arm.jpg',false,.68),
    loadTex('./assets/textures/castle_wall_slates_diff.jpg',true,.48),loadTex('./assets/textures/castle_wall_slates_nor.jpg',false,.48),loadTex('./assets/textures/castle_wall_slates_arm.jpg',false,.48),
    loadTex('./assets/textures/beige_wall_001_diff.jpg',true,.42),loadTex('./assets/textures/beige_wall_001_nor.jpg',false,.42),loadTex('./assets/textures/beige_wall_001_arm.jpg',false,.42),
    loadTex('./assets/textures/brick_wall_001_diff.jpg',true,.60),loadTex('./assets/textures/brick_wall_001_nor.jpg',false,.60),loadTex('./assets/textures/brick_wall_001_arm.jpg',false,.60),
    loadTex('./assets/textures/bark_diff.jpg',true,1),loadTex('./assets/textures/bark_nor.jpg',false,1),
    loadTex('./assets/textures/green_metal_rust_diff.jpg',true,.50),loadTex('./assets/textures/green_metal_rust_nor.jpg',false,.50),
    loadTex('./assets/textures/cobblestone_02_diff.jpg',true,1.3),loadTex('./assets/textures/cobblestone_02_nor.jpg',false,1.3),loadTex('./assets/textures/cobblestone_02_arm.jpg',false,1.3),
  ]);
  setProgress(76,'Assembling original village, woodland and agricultural surroundings…');
  const [oakGltf, shrinkGltf, rockGltf, grassCardTex] = await Promise.all([
    loadGLB('./assets/models/oak_tree.glb'),loadGLB('./demo/assets/ph_shrub_02.glb'),
    loadGLB('./demo/assets/v4_rock_lod.glb'),loadTex('./assets/textures/vfx_grass_card.png',true)
  ]);
  const battleTex=makeBattleEffectTextures(seed);
  ambientSmoke=makeHorizonSmoke(vfxScene,battleTex.soot,qualityKey,seed);
  visualStats.distantSmokePuffs=ambientSmoke.count;
  visualStats.distantSmokeColumns=ambientSmoke.columns;
  visualStats.skyWidth=scene.background.image.width;
  vfx=new CombatVFX({smoke:battleTex.smoke,fire:battleTex.burst,flash:vfxFlash,crater:vfxCrater,cannonFlash:battleTex.flash});
  const material=(map,normalMap,arm,color,roughness=.92,normalScale=.50)=>new THREE.MeshStandardMaterial({map,normalMap,roughnessMap:arm,aoMap:arm,color,roughness,metalness:0,normalScale:new THREE.Vector2(normalScale,normalScale),envMapIntensity:.35});
  const weatheredStoneMat=material(stoneD,stoneN,stoneA,0xbfb8a3,.95,.50);
  const weatheredWoodMat=material(barkD,barkN,null,0x897560,.96,.32);
  const plain=(color,roughness=.9,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness,envMapIntensity:.30});
  const villageMaterials={
    cream:material(beigeD,beigeN,beigeA,0xd3c5a9,.97,.48),
    ochre:material(beigeD,beigeN,beigeA,0xc0bba7,.97,.48),
    ruinPlaster:material(beigeD,beigeN,beigeA,0xaaa19a,.98,.46),
    ruinStone:material(stoneD,stoneN,stoneA,0x85827b,.99,.53),
    burntBrick:material(brickD,brickN,brickA,0x867c76,.98,.61),
    burntWood:material(barkD,barkN,null,0x4a4640,.99,.48),
    burntFloor:material(beigeD,stoneN,beigeA,0x65625b,.99,.40),
    burntTrim:material(beigeD,beigeN,beigeA,0x8c8981,.99,.42),
    'burnt-clay':material(clayD,clayN,clayA,0x737371,.98,.38),
    'burnt-slate':material(slateD,slateN,slateA,0x747574,.98,.45),
    quoin:material(beigeD,beigeN,beigeA,0xc6c0a9,.96,.36),
    dormer:material(beigeD,beigeN,beigeA,0xd1c9b3,.96,.42),
    sash:plain(0xbcb8a1,.87),
    'shutter-blue':plain(0x637b83,.96),
    'shutter-green':plain(0x77836b,.96),
    'shutter-wood':plain(0x75634d,.96),
    brick:material(brickD,brickN,brickA,0xc6b09b,.93,.58),
    stone:weatheredStoneMat,
    clay:material(clayD,clayN,clayA,0x9ca6ad,.94,.38),
    slate:material(slateD,slateN,slateA,0x8c99a3,.92,.50),
    floor:material(beigeD,stoneN,beigeA,0x746657,.99,.29),wood:weatheredWoodMat,
    metal:material(metalD,metalN,null,0xa8a69e,.76,.35),
    door:plain(0x57534a,.88),trim:plain(0x9a9682),frame:plain(0x55584c),
    shutter:plain(0x7d8b7b,.9),dark:plain(0x282821,.99),
    glass:plain(0x49575b,.23,.14)
  };
  const palette={cream:[.48,.45,.36,.78],ochre:[.39,.40,.34,.78],quoin:[.49,.46,.36,.78],dormer:[.43,.42,.34,.82]};
  for(const [key,plasterTint] of Object.entries(palette))weatherArchitecture(villageMaterials[key],{plaster:true,plasterTint});
  weatherArchitecture(villageMaterials.ruinPlaster,{plaster:true,plasterTint:[.27,.255,.225,.88],charred:'plaster'});
  weatherArchitecture(villageMaterials.ruinStone,{charred:'stone'});
  weatherArchitecture(villageMaterials.burntBrick,{charred:'brick'});
  weatherArchitecture(villageMaterials.burntWood,{charred:'wood'});
  weatherArchitecture(villageMaterials.burntFloor,{interior:true,charred:'floor'});
  weatherArchitecture(villageMaterials.burntTrim,{charred:'trim'});
  for(const key of ['burnt-clay','burnt-slate'])weatherArchitecture(villageMaterials[key],{roof:true,charred:'roof'});
  for(const key of ['shutter-blue','shutter-green','shutter-wood','sash'])weatherArchitecture(villageMaterials[key]);
  for(const key of ["stone","brick"])weatherArchitecture(villageMaterials[key]);
  weatherArchitecture(villageMaterials.floor,{interior:true});
  for(const key of ["clay","slate"])weatherArchitecture(villageMaterials[key],{roof:true});
  const buildings=buildVillage(scene,villageMaterials);
  villageRoots=buildings;villageMats=villageMaterials;
  visualStats.buildings=buildings.length;visualStats.ruinedBuildings=buildings.filter(b=>b.userData.ruined).length;
  refreshArchitectureStats();
  buildRoadCurbsAndPavements(material(paveD,paveN,paveA,0xbfbeb6,.98,.44));
  Object.assign(visualStats,buildMeadow(scene,grassCardTex,qualityKey,seed));
  const groundOccluders=[];
  Object.assign(visualStats,buildBattlefieldDressing(scene,villageMaterials,qualityKey,seed,
    (x,z,r,opacity)=>groundOccluders.push({x,z,r2:r*r,opacity})));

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
  const abramsRoot=abramsGltf.scene;
  if(activeSlots.tank.mode==='legacy')calibrateVehicleMaterials(abramsRoot);
  else {
    const maxAniso = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
    abramsRoot.traverse(o=>{
      if(o.isMesh){
        o.castShadow=true;o.receiveShadow=true;
        const mats=Array.isArray(o.material)?o.material:[o.material];
        for(const m of mats){ if(m?.map) m.map.anisotropy = maxAniso; }
      }
    });
  }
  const abramsPivot=new THREE.Group(),tankChassis=new THREE.Group(),abramsModelWrap=new THREE.Group();
  abramsPivot.add(tankChassis);tankChassis.add(abramsModelWrap);abramsModelWrap.add(abramsRoot);
  // Measured supplied GLB spans 12.75 model units; scale down relative to 1.8 m troops.
  abramsModelWrap.scale.setScalar(activeSlots.tank.scale);
  abramsModelWrap.position.y=activeSlots.tank.groundOffset??0;
  const loadedTank=prepareTankRig(abramsRoot,activeSlots.tank);
  const {turret:turretPivot,parts}=loadedTank;
  visualStats.turretParts=parts;
  visualStats.tankRoadWheels=loadedTank.roadWheels?.length??0;
  visualStats.tankTrackTextures=loadedTank.trackTextures?.length??0;
  const tankX=-5.0,tankZ=.65;
  abramsPivot.position.set(tankX,getTerrainHeight(tankX,tankZ)+.025,tankZ);
  abramsPivot.rotation.y=1.30;
  abramsPivot.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),getTerrainNormal(tankX,tankZ)));
  scene.add(abramsPivot);
  if(!contactTexture)contactTexture=makeContactTexture();
  visualStats.vehicleContactShadows=addVehicleContacts(vfxScene,contactTexture,tankX,tankZ,1.30,2.1,3.8,getTerrainHeight,qualityKey).length;
  const turretBase=turretPivot.position.clone();
  abramsRig={...loadedTank,pivot:abramsPivot,chassis:tankChassis,baseYaw:turretPivot.rotation.y+(activeSlots.tank.baseYaw??.62),gunBaseRotX:loadedTank.gun?.rotation.x??0,driveSpeed:0,recoil:0,pitchImpulse:0,rollImpulse:0,turretBase,gunBase:loadedTank.gun?.position.clone(),gunAxis:loadedTank.gun?new THREE.Vector3(0,0,1).applyQuaternion(loadedTank.gun.quaternion):null};
  turretPivot.rotation.y=abramsRig.baseYaw;
  // Cougar MRAP Recon Vehicle positioned in support along the southern lane
  const mrap = mrapGltf.scene;
  calibrateVehicleMaterials(mrap);
  mrap.scale.setScalar(1.04);
  const mrapX = -0.5, mrapZ = 12.4;
  mrap.position.set(mrapX, getTerrainHeight(mrapX, mrapZ) + 0.03, mrapZ);
  mrap.rotation.y = 0.22;
  scene.add(mrap);
  visualStats.vehicleContactShadows+=addVehicleContacts(vfxScene,contactTexture,mrapX,mrapZ,.22,1.7,3.1,getTerrainHeight,qualityKey).length;

  // --------------------------------------------------------------------------
  // D. MODERN NATO TACTICAL INFANTRY SQUAD (CC0 RIGGED SOLDIER + M4A1 CARBINE)
  // --------------------------------------------------------------------------
  const sBox = new THREE.Box3().setFromObject(natoSoldierGltf.scene);
  const rawSoldierH = Math.max(0.01, sBox.max.y - sBox.min.y);
  const soldierScale = 1.82 / rawSoldierH; // Realistic 1.82m human scale relative to Abrams!
  const soldierFootOff = -sBox.min.y * soldierScale;

  if (m4Gltf) {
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
  }

  const externalClips=Object.fromEntries(await Promise.all(Object.entries(activeSlots.infantry.externalClips).map(async ([action,desc])=>{
    const gltf=await loadGLB(desc.url);return [action,{clip:chooseInfantryAction(gltf.animations,desc.clip),bones:resolveInfantryBones(gltf.scene)}];
  })));
  const squadConfigs=SQUAD_LAYOUT;
  visualStats.embeddedWeaponCount=0;
  visualStats.hasMagazineProp=false;
  for (const sc of squadConfigs) {
    const unitRoot = new THREE.Group();
    const model = SkeletonUtils.clone(natoSoldierGltf.scene);
    model.scale.setScalar(soldierScale);
    model.position.y = soldierFootOff;
    const maxAniso = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
    model.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        c.frustumCulled = false;
        if (c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          const cloned = mats.map((m) => {
            const nm = m.clone();
            if (!activeSlots.infantry.preserveMaterials) {
              nm.roughnessMap = null;
              nm.metalnessMap = null;
              nm.roughness = 0.88;
              nm.metalness = 0.06;
              nm.envMapIntensity = 0.28;
              nm.color.multiply(new THREE.Color(({radio:0xe9e5d6,roll:0xd9dfc5,light:0xd8d5c8,pouch:0xf0e3c9})[sc.gear]));
            }
            if (nm.map) nm.map.anisotropy = maxAniso;
            return nm;
          });
          c.material = Array.isArray(c.material) ? cloned : cloned[0];
        }
      }
    });

    unitRoot.add(model);
    unitRoot.position.set(sc.x, getTerrainHeight(sc.x, sc.z), sc.z);
    unitRoot.rotation.y = sc.yaw;
    scene.add(unitRoot);

    const mixer = new THREE.AnimationMixer(model);

    // Capture the untouched bind/rest skeleton, not the first frame of a walk.
    unitRoot.updateMatrixWorld(true);

    const bones = resolveInfantryBones(model);
    validateInfantryBones(bones);
    const actions = Object.fromEntries(natoSoldierGltf.animations.map(clip=>[clip.name.toLowerCase(),mixer.clipAction(clip)]));
    for(const action of ['walk','run']){
      const ext=externalClips[action];
      actions[action]=mixer.clipAction(ext?remapInfantryClip(ext.clip,bones,ext.bones):chooseInfantryAction(natoSoldierGltf.animations,activeSlots.infantry.nativeClips[action]));
    }
    const hand = bones.RightHand || null;
    let weapon = null;
    let weaponBaseScale = new THREE.Vector3(1.06, 1.06, 1.06);
    if (activeSlots.infantry.embeddedWeapon) {
      weapon = model.getObjectByName(activeSlots.infantry.embeddedWeapon);
      if (!weapon) throw Error('Embedded weapon not found: ' + activeSlots.infantry.embeddedWeapon);
      weaponBaseScale = new THREE.Vector3(1, 1, 1);
      if (hand && weapon.parent !== hand) hand.attach(weapon);
      visualStats.embeddedWeaponCount++;
    } else {
      weapon = m4Gltf.scene.clone(true);
      weapon.scale.setScalar(1.06);
      if (hand) hand.add(weapon);
      else unitRoot.add(weapon);
    }
    const mag = prepareMagazineProp(weapon);
    if (mag) visualStats.hasMagazineProp = true;

    const contact = addContact(sc.x, sc.z, sc.yaw, 0.64, sc.stance==="prone"?1.24:0.74, quality.contactOpacity * 0.86);
    mixers.push(mixer);
    const unit = {
      root: unitRoot, model, cfg: sc, weapon, weaponBaseScale, magazine: mag, bones, handAttached: Boolean(hand), contact,
      restPose: captureRestPose(bones), actions, mixer, modelBase:{position:model.position.clone(),quaternion:model.quaternion.clone()}, recoil:0, state:"watch",
      phase: random() * Math.PI * 2,
      tMove: 0.35,
      dirMove: 1,
    };
    visualStats.infantryGearParts=(visualStats.infantryGearParts??0)+(activeSlots.infantry.proceduralGear!==false?addInfantryGear(unit):0);
    unit.state=sc.stance??"watch";unit.action="aim";
    applyInfantryStance(unit,unit.state,0);
    applyRifleGripPose(unit, 0);
    squadUnits.push(unit);
  }

  // --------------------------------------------------------------------------
  // E. MODERN DEFENSIVE POSITIONS: BURLAP SANDBAGS, BARRIERS, CRATES & RUBBLE
  // --------------------------------------------------------------------------
  const sbBox = new THREE.Box3().setFromObject(sandbagsGltf.scene);
  const sbScale = 2.15 / Math.max(0.1, sbBox.max.x - sbBox.min.x);
  visualStats.bagHeight=(sbBox.max.y-sbBox.min.y)*sbScale-.04;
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
  placeSandbags(-9.1, -5.0, 0.12);

  const placeProp = (src, x, z, rotY, scale = 1.0, tintHex = null) => {
    const c = src.clone(true);
    c.scale.setScalar(scale);
    c.rotation.y = rotY;
    c.updateMatrixWorld(true);
    const propBounds=new THREE.Box3().setFromObject(c);
    c.position.set(x, getTerrainHeight(x, z) - propBounds.min.y - 0.025, z);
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
  const rubbleGeo = new THREE.BoxGeometry(.37,.19,.22);
  const rubbleMatLight = new THREE.MeshStandardMaterial({ color: 0x977965, map:brickD, roughness: 0.95, envMapIntensity: 0.25 });
  const rubbleMatDark  = new THREE.MeshStandardMaterial({ color: 0x736d5e, map:stoneD, roughness: 0.96, envMapIntensity: 0.25 });
  const rubbleCenters = [[10.6,-6.2,3.9,72],[13.2,-6.9,3.0,60],[8.2,-4.8,2.8,30],[-10.4,2.9,1.6,12]];
  const rubbleMatrices = [[], []];
  const rubbleTransform = new THREE.Object3D();
  for (const [cx, cz, rad, count] of rubbleCenters) {
    for (let i = 0; i < count; i++) {
      const a = hash2(cx + i * 1.7, cz - i * 2.3) * Math.PI * 2;
      const d = Math.sqrt(hash2(i * 3.1, cx)) * rad;
      const rx = cx + Math.cos(a) * d, rz = cz + Math.sin(a) * d;
      if(inBuilding(rx,rz,-.15))continue;
      const sx = 0.44 + hash2(rx, rz) * 1.55;
      rubbleTransform.scale.set(sx, sx * .65, sx * .90);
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

  // Embers retreat into physically open street-facing bays; the persistent
  // light cannot spill across the yard. Smoke vents from the collapsed roof.
  const ruin=villageRoots.find(r=>r.name==='ruined-house'),anchors=ruinEffectAnchors(ruin);
  burningPos.copy(anchors.pockets[1]);
  burningLight = new THREE.PointLight(0xb86737, .68, 2.0, 2.0);
  burningLight.position.copy(burningPos).add(new THREE.Vector3(0,.27,-.32));
  scene.add(burningLight);
  ruinFire=makeRuinFire(vfxScene,battleTex,qualityKey,burningPos,seed,anchors);
  visualStats.ruinSmokePuffs=ruinFire.smokeCount;visualStats.ruinFlameSprites=ruinFire.flameCount;

  // --------------------------------------------------------------------------
  // F. Original woodland: accurate trunk/branch dimensions, dense leaf cards.
  Object.assign(visualStats,buildWoodland(scene,{oak:oakGltf.scene,barkD,barkN,qualityKey,seed,
    onGroundContact:(x,z,r,opacity)=>groundOccluders.push({x,z,r2:r*r,opacity})}));
  // Add a soft, static woodland contact term to the terrain grid. This remains
  // visible in the mobile profile when GTAO and leaf-shadow casting are disabled.
  const groundPos=terrainMesh.geometry.attributes.position,groundAO=terrainMesh.geometry.attributes.aGroundContact;
  for(let i=0;i<groundPos.count;i++){
    const x=groundPos.getX(i),z=groundPos.getZ(i);
    let shade=0;
    for(const o of groundOccluders){
      const dx=x-o.x,dz=z-o.z,d2=dx*dx+dz*dz;
      if(d2>=o.r2)continue;
      const t=1-d2/o.r2;shade=Math.max(shade,o.opacity*t*t);
    }
    groundAO.setX(i,Math.min(.60,groundAO.getX(i)+shade));
  }
  groundAO.needsUpdate=true;
  visualStats.groundContactMax=groundAO.array.reduce((a,b)=>Math.max(a,b),0);
  // Use real scan shrubs only at their actual ~1–2m height, and center variant bounds.
  const variantNames=['shrub_02_a','shrub_02_b','shrub_02_c','shrub_02_d'];
  const hedgeSites=[[-24,-6.4],[-22,-6.4],[-20,-6.4],[-18,-6.4],[19.4,-6.3],[21.5,-6.4],[23.6,-6.4],[25.7,-6.4],[-20.8,17.1],[-18.7,17.0],[-16.4,17.1],[12.9,17.7],[15.1,18],[17.4,17.8],[19.6,17.9],[-8,-24.5],[-10.1,-24.5]];
  hedgeSites.slice(0,qualityKey==='mobile'?9:hedgeSites.length).forEach(([x,z],i)=>{
    const source=shrinkGltf.scene.getObjectByName(variantNames[i%4]);if(!source||inBuilding(x,z,.35))return;
    const clone=source.clone(true),wrap=new THREE.Group();wrap.add(clone);wrap.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(wrap);const center=box.getCenter(new THREE.Vector3());
    clone.position.sub(new THREE.Vector3(center.x,box.min.y,center.z));
    const scale=(.85+hash2(i,7)*.4)/Math.max(.15,box.max.y-box.min.y);
    wrap.scale.setScalar(scale);wrap.position.set(x,getTerrainHeight(x,z)-.06,z);wrap.rotation.y=hash2(i,3)*Math.PI*2;
    clone.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=true;}});
    scene.add(wrap);
  });
  const rockVariants=rockGltf.scene.children.filter(c=>c.name.includes('rock'));
  [[-21,-16,.70],[18,-8,.55],[24,15,.62],[-25,15,.68]].forEach(([x,z,sc],i)=>{
    if(inBuilding(x,z,.6)||!rockVariants.length)return;
    const model=rockVariants[i%rockVariants.length].clone(true),wrap=new THREE.Group();wrap.add(model);wrap.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(wrap),center=box.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(center.x,box.min.y,center.z));wrap.scale.setScalar(sc);wrap.position.set(x,terrainHeight(x,z)-.025,z);wrap.rotation.y=x*.7;enableShadows(wrap,false,true,.4);scene.add(wrap);
  });
  recalculateSceneTriangles();
  // No artificial startup explosion: the original terrain already contains this impact.
  updateStatsLabel();
  setProgress(100, 'Ready');
  setTimeout(() => loaderEl.classList.add('done'), 180);
  setCamera('overview', true);
  renderer.shadowMap.needsUpdate = true;
  previousNow = performance.now();
  visualStats.sceneLoadMs = Math.round((performance.now() - initStartMs) * 10) / 10;
  ready = true;
}

// ============================================================================
// 11. COMBAT SCRIPT & ANIMATION LOOP
// ============================================================================
function recalculateSceneTriangles(){
  totalTriangles=0;
  scene.traverse(c=>{
    if(c.isMesh&&c.geometry){
      const g=c.geometry;totalTriangles+=(g.index?g.index.count/3:g.attributes.position.count/3)*(c.isInstancedMesh?c.count:1);
    }
  });
}
function triggerVillageDamage(){
  if(!ready||!villageMats||!vfx)return false;
  const building=damageVillageBuilding(scene,villageRoots,'east-cottage',villageMats);
  if(!building)return false;
  // A scripted presentation-only collapse, not a change to battle simulation.
  const x=building.position.x,z=building.position.z+2.7;
  vfx.spawnExplosion(new THREE.Vector3(x,terrainHeight(x,z),z),1.0,true);
  visualStats.ruinedBuildings=villageRoots.filter(r=>r.userData.ruined).length;
  refreshArchitectureStats();
  recalculateSceneTriangles();renderer.shadowMap.needsUpdate=true;updateStatsLabel();
  document.getElementById('btn-damage').disabled=true;
  return true;
}
function fireTankMainGun() {
  if (!abramsRig || !vfx) return;
  const {origin:muzzleWorld,direction:dir}=tankMuzzle(abramsRig);
  const target = muzzleWorld.clone().addScaledVector(dir, 13.5); target.y = getTerrainHeight(target.x,target.z)+.45;
  vfx.spawnMuzzleBlast(muzzleWorld, dir, true);
  vfx.spawnTracer(muzzleWorld, target, true);
  abramsRig.recoil = 0.32;
  abramsRig.pitchImpulse = -0.048;
  abramsRig.rollImpulse = (random() - 0.5) * 0.022;
  audio.playCannon();
}

let squadShotIndex=0;
function fireSquadBurst(force=false, qaActor=null) {
  if (!vfx || squadUnits.length === 0) return;
  const available=squadUnits.filter(u=>u.state!=="walk"&&u.state!=="rush"&&(force===true?u.action!=="reload":u.action==="fire"));
  const u = qaActor??available[squadShotIndex++%available.length];
  if(!u)return;
  u.recoil=1; u.shots=(u.shots??0)+1;
  const {origin,direction}=weaponMuzzle(u.weapon);
  const target=origin.clone().addScaledVector(direction,18);
  vfx.spawnMuzzleBlast(origin,direction,false);
  vfx.spawnTracer(origin,target,false);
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
  const anchorBone = (activeSlots.infantry.embeddedWeapon && (b.Spine2 || b.Spine1)) || b.Spine;
  anchorBone.getWorldPosition(_ikSpinePos);
  if (activeSlots.infantry.embeddedWeapon && u.action === 'cover') _ikSpinePos.y += 0.08;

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

  const rush=u.state==='rush';
  const aimYaw = yaw - (rush?.78:.20) + Math.sin(t * 0.8 + u.phase) * 0.04;
  const moving=u.state==="walk"||u.state==="rush";
  const reload=u.performance?.reload??0,cover=u.performance?.cover??0;
  const lowReady=moving||u.action==="cover";
  const aimPitch=(rush?.53:u.action==='cover'?.10:lowReady?.36:.035)+reload*(u.state==='prone'?.19:.54)-(u.recoil??0)*.105;
  _ikRiflePos.addScaledVector(_ikFwd,-.044*(u.recoil??0));
  if(lowReady)_ikRiflePos.addScaledVector(_ikUp,rush?-.21:-.10);
  if(rush)_ikRiflePos.addScaledVector(_ikFwd,-.07);
  _ikRiflePos.addScaledVector(_ikUp,-reload*.14).addScaledVector(_ikRight,reload*.035);
  if(u.state==="prone")_ikRiflePos.addScaledVector(_ikUp,.035+reload*.10);
  _ikRifleQuat.setFromEuler(new THREE.Euler(aimPitch, aimYaw, rush?.37:lowReady?.21:.045+(.07*Math.sin(u.phase))+reload*.82, 'YXZ'));
  _ikMatRifle.compose(_ikRiflePos, _ikRifleQuat, u.weaponBaseScale ?? _ikRifleScale);

  // Exact world-space grip targets on the M4A1 (pistol grip + forward handguard)
  _ikRightGrip.set(0.0, -0.055, -0.03).applyMatrix4(_ikMatRifle);
  u.magazineOffset=updateMagazineProp(u.magazine,u.performance?.reloadPhase);
  const reach=THREE.MathUtils.smoothstep(reload,0,.60);
  _ikLeftGrip.set(-.015-.027*reach-.055*u.magazineOffset,-.025-.095*reach-.16*u.magazineOffset,.23-.10*reach+.018*u.magazineOffset).applyMatrix4(_ikMatRifle);

  // Natural downward-outward elbow poles
  _ikRightPole.copy(_ikSpinePos).addScaledVector(_ikRight, 0.55).addScaledVector(_ikUp, -0.35).addScaledVector(_ikFwd, 0.05);
  _ikLeftPole.copy(_ikSpinePos).addScaledVector(_ikRight, -0.45).addScaledVector(_ikUp, -0.45).addScaledVector(_ikFwd, 0.18);

  if(u.state==="prone"){_ikRightPole.y=Math.max(u.root.position.y+.10,_ikRightPole.y);_ikLeftPole.y=Math.max(u.root.position.y+.10,_ikLeftPole.y);}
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
  ambientSmoke?.update(elapsed);
  ruinFire?.update(elapsed);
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
      abramsRig.turret.position.copy(abramsRig.turretBase);
      if(abramsRig.gun){
        abramsRig.gun.rotation.x = (abramsRig.gunBaseRotX ?? 0) - 0.03 + Math.sin(elapsed * 0.65) * 0.045;
        abramsRig.gun.position.copy(abramsRig.gunBase).addScaledVector(abramsRig.gunAxis,-abramsRig.recoil*.18);
      }else abramsRig.turret.position.z -= abramsRig.recoil * .18;
      if(abramsRig.driveSpeed) advanceTankDrive(abramsRig, abramsRig.driveSpeed * dt);
    }

    // Keyed visual performance: no changes to simulation or combat rules.
    for (const u of squadUnits) {
      const pose=sampleInfantryPerformance(u.cfg,elapsed);u.performance=pose;u.action=pose.action;
      const moving=pose.state==='walk'||pose.state==='rush';
      u.root.position.set(pose.x,getTerrainHeight(pose.x,pose.z),pose.z);
      const targetYaw=pose.yaw+(moving?0:Math.sin(elapsed*.75+u.phase)*.10);
      const turn=Math.atan2(Math.sin(targetYaw-u.root.rotation.y),Math.cos(targetYaw-u.root.rotation.y));
      u.root.rotation.y+=turn*(1-Math.exp(-dt*12));
      const key=moving?(pose.state==='rush'?'run':'walk'):null;
      if(u.state!==pose.state){
        u.mixer.stopAllAction();resetInfantryPose(u);
        if(key&&u.actions[key])u.actions[key].reset().play();
      }
      u.state=pose.state;u.recoil*=Math.exp(-dt*17);
      if(key&&u.actions[key])u.actions[key].timeScale=Math.max(key==='run'?1.12:.62,pose.speed/(key==='run'?2.15:1.08));
      else applyInfantryStance(u,pose.state,elapsed,pose.cover,pose.action);
      if(moving){
        u.model.quaternion.copy(u.modelBase.quaternion);
        u.model.position.copy(u.modelBase.position);
        u.root.updateMatrixWorld(true);
        if(pose.state==='rush'){
          const hip=u.root.worldToLocal(u.bones.Hips.getWorldPosition(new THREE.Vector3()));
          u.model.rotateX(activeSlots.infantry.embeddedWeapon ? .38 : .30);
          u.root.updateMatrixWorld(true);
          const shifted=u.root.worldToLocal(u.bones.Hips.getWorldPosition(new THREE.Vector3()));
          u.model.position.add(hip.sub(shifted));
        }
        u.root.updateMatrixWorld(true);
        const feet=[u.bones.LeftFoot,u.bones.RightFoot].filter(Boolean).map(b=>b.getWorldPosition(new THREE.Vector3()).y);
        if(feet.length)u.model.position.y=u.modelBase.position.y+THREE.MathUtils.clamp(u.model.position.y-u.modelBase.position.y+u.root.position.y+.10-Math.min(...feet),-.25,.25);
      }
      applyRifleGripPose(u,elapsed);
      projectContactShadow(u.contact,u.root.position.x,u.root.position.z,u.root.rotation.y,getTerrainHeight);
    }

    // Flickering fire light & billowing sunlit dusty smoke
    if (burningLight) burningLight.intensity = .62 + Math.sin(elapsed * 13) * .12 + Math.cos(elapsed * 23) * .07;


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
    camera.fov=THREE.MathUtils.lerp(camera.fov,camLerp.fov,k*.18+.02);camera.updateProjectionMatrix();
    if (camLerp.t >= 1) {
      camera.position.copy(camLerp.pos); controls.target.copy(camLerp.target); camera.fov=camLerp.fov;camera.updateProjectionMatrix();camLerp = null;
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
document.getElementById('btn-damage').addEventListener('click',()=>triggerVillageDamage());
document.getElementById('btn-salvo').addEventListener('click', () => {
  fireTankMainGun();
  setTimeout(()=>fireSquadBurst(true), 120);
  setTimeout(()=>fireSquadBurst(true), 280);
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

// QA records actual model-space joints (metres), not requested action values.
function infantryVisualPose(u){
  u.root.updateMatrixWorld(true);
  const local=o=>u.root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
  const hip=local(u.bones.Hips),head=local(u.bones.Head),spine=local(u.bones.Spine2??u.bones.Spine);
  const feet=['LeftFoot','RightFoot'].map(n=>local(u.bones[n]));
  const muzzle=u.root.worldToLocal(weaponMuzzle(u.weapon).origin);
  const rifle=local(u.weapon),mag=u.magazine?new THREE.Vector3(...(u.magazine.userData.anchor??[0,-.116,.13])).applyMatrix4(u.magazine.matrixWorld):null,axis=new THREE.Vector3(0,0,1).applyQuaternion(u.weapon.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(u.root.getWorldQuaternion(new THREE.Quaternion()).invert());
  return {headHeight:head.y,hipHeight:hip.y,chestHeight:spine.y,torsoLean:Math.atan2(head.z-hip.z,head.y-hip.y),footStride:Math.abs(feet[0].z-feet[1].z),
    minFoot:Math.min(...feet.map(f=>f.y)),rifleHeight:rifle.y,muzzleHeight:muzzle.y,rifleDirection:axis.toArray(),magazineOffset:u.magazineOffset??0,
    magazineDisplacement:u.magazine?.position.length()??0,magazineHandDistance:mag?mag.distanceTo(u.bones.LeftHand.getWorldPosition(new THREE.Vector3())):null,cover:u.performance?.cover??0,speed:u.performance?.speed??0,reloadPhase:u.performance?.reloadPhase??null};
}
// QA Hook for automated Playwright verification
window.__DEMO__ = {
  get ready() { return ready; },
  ...(params.get("qa")==="1" ? { getSceneForTest:()=>({scene,vfxScene,camera,qualityKey}),
    getTankRigDiagnostics:()=>{
      if(!abramsRig)return null;
      const m=tankMuzzle(abramsRig);
      return {mode:abramsRig.mode,turretYaw:abramsRig.turret.rotation.y,gunPitch:abramsRig.gun?.rotation.x??null,
        muzzleOrigin:m.origin.toArray(),muzzleDirection:m.direction.toArray(),
        trackOffset:abramsRig.trackOffset??0,wheelAngle:abramsRig.wheelAngle??0,
        roadWheelCount:abramsRig.roadWheels?.length??0,trackTextureCount:abramsRig.trackTextures?.length??0,
        trackBeltOffsets:(abramsRig.trackTextures??[]).slice(0,2).map(t=>t.offset.y),
        firstWheelRotX:abramsRig.roadWheels?.[0]?.rotation.x??null};
    },
    setTankDriveForTest:speed=>{ if(abramsRig) abramsRig.driveSpeed = Number(speed)||0; return abramsRig?.driveSpeed??0; },
    setCameraPoseForTest:(pos,target,fov=42)=>{
      camLerp=null; camera.position.set(pos[0],pos[1],pos[2]); controls.target.set(target[0],target[1],target[2]);
      camera.fov=fov; camera.updateProjectionMatrix(); controls.update();
      renderer.shadowMap.needsUpdate=true; renderFrame();
    },
    setAOForTest:enabled=>{
    if(!qaPaused||!gtaoPass)return false;
    gtaoPass.enabled=!!enabled;renderer.shadowMap.needsUpdate=true;renderFrame();return true;
  }, captureSquadActionForTest:(action,actor=0,options={})=>{
    if(!ready||!qaPaused||!squadUnits[actor])throw Error('QA action capture requires ready paused scene and valid actor');
    setCamera('squad',true);
    const u=squadUnits[actor],before=elapsed,target=nextActionTime(u.cfg,elapsed,action,options.reloadPhase??null);
    const step=(seconds)=>{const n=Math.max(1,Math.ceil(seconds/.04));for(let i=0;i<n;i++)advanceDemo(seconds/n);};
    step(target-elapsed);
    if(action==='rush'){
      // Seek a visibly extended gait rather than accepting a passing-foot
      // instant solely because the motion state says rush.
      let found=false;
      for(let attempt=0;attempt<3&&!found;attempt++){
        for(let i=0;i<60&&u.action==='rush';i++){
          const v=infantryVisualPose(u);
          if(v.speed>=1.5&&v.footStride>=.48&&v.torsoLean>=.36){found=true;break;}
          step(.015);
        }
        if(!found&&attempt<2)step(nextActionTime(u.cfg,elapsed,'rush')-elapsed);
      }
      if(!found)throw Error('QA could not find a measured extended rush stride');
    }
    if(u.action!==action)throw Error('QA seek reached '+u.action+' instead of '+action);
    if(action==='fire'){fireSquadBurst(false,u);step(.025);}
    if(u.action!==action)throw Error('QA action changed before capture');
    // Actual bone/weapon world transforms, not action strings or time hashes.
    u.root.updateMatrixWorld(true);
    const points=[u.root,u.weapon,...['Hips','Head','LeftHand','RightHand','LeftFoot','RightFoot','LeftLeg','RightLeg'].map(n=>u.bones[n])];
    const pose=points.flatMap(o=>[...o.getWorldPosition(new THREE.Vector3()).toArray(),...o.getWorldQuaternion(new THREE.Quaternion()).toArray()]).map(n=>Math.round(n*10000)/10000);
    if(options.detail){
      // A QA-only full-body oblique angle, so the HUD does not hide knees
      // or the cosmetic magazine; the normal squad camera is unchanged.
      const offset=action==='cover'?new THREE.Vector3(-2.4,1.1,1.5):new THREE.Vector3(-2.6,1.45,.75);
      camera.position.copy(u.root.localToWorld(offset));
      controls.target.copy(u.root.localToWorld(new THREE.Vector3(0,action==='cover'?.48:.91,.10)));
      camera.fov=43;camera.updateProjectionMatrix();controls.update();
    }
    renderer.shadowMap.needsUpdate=true;renderFrame();
    return {actor,action:u.action,before,time:elapsed,renderSerial,pose,visual:infantryVisualPose(u),recoil:u.recoil,shots:u.shots??0};
  } } : {}),
  setCamera: (name) => setCamera(name, true),
  triggerSalvo: () => { fireTankMainGun(); fireSquadBurst(true); },
  triggerDestruction:()=>triggerVillageDamage(),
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
  getVisualDiagnostics: () => {
    if(!ready)return null;
    const muzzle=tankMuzzle(abramsRig).origin;
    return {muzzle:muzzle.toArray(),turretParts:visualStats.turretParts,lighting:{exposure:renderer.toneMappingExposure,sun:sun.intensity,environment:scene.environmentIntensity,fogDensity:scene.fog.density,aoBlend:gtaoPass?.blendIntensity??0},poses:squadUnits.map(u=>({type:u.cfg.pose||"moving",state:u.state,action:u.action,rigBones:Object.keys(u.bones),position:u.root.position.toArray(),hips:u.bones.Hips?.getWorldPosition(new THREE.Vector3()).toArray(),head:u.bones.Head?.getWorldPosition(new THREE.Vector3()).toArray(),feet:["LeftFoot","RightFoot"].map(n=>u.bones[n]?.getWorldPosition(new THREE.Vector3()).toArray()),knees:["LeftLeg","RightLeg"].map(n=>u.bones[n]?.getWorldPosition(new THREE.Vector3()).toArray()),recoil:u.recoil,shots:u.shots??0,visual:infantryVisualPose(u)}))};
  },
  getStats: () => {
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    return { fps: currentFps, frameMs, triangles: Math.round(totalTriangles), squadCount: squadUnits.length,
      profile: qualityKey, seed, pixelRatio, drawingWidth: buffer.x, drawingHeight: buffer.y, shadowSize,
      ao: useAO, bloom: useBloom, packedArm: quality.arm, renderCalls, renderTriangles,
      particles: vfx?.particles.length ?? 0, maxTransientSize:Math.max(0,...(vfx?.particles??[]).map(p=>p.size1)),maxTransientLife:Math.max(0,...(vfx?.particles??[]).map(p=>p.life)), particleLimit: quality.particleLimit,
      debris:vfx?.debris.length??0,debrisLimit:vfx?.debrisLimit??0,
      pooledLights: quality.lights, handAttached: squadUnits.filter(u => u.handAttached).length,
      textureCount: renderer.info.memory.textures, ...visualStats, cannonFlashActive:vfx?.cannonFlash.activeCount??0, muzzleLocal:abramsRig?.muzzleLocal.toArray(), poses:squadUnits.map(u=>u.cfg.pose||"moving") };
  },
};

init().catch((err) => {
  console.error('Demo init failed:', err);
  loaderStatus.textContent = 'Error: ' + err.message;
});
animate();
