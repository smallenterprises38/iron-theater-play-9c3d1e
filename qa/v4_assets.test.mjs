import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
const THREE=await import('three');
const { GLTFLoader }=await import('three/addons/loaders/GLTFLoader.js');
import fs from 'node:fs/promises';
import { SLICE, BUILDINGS, terrainHeight, roadDist, layerWeights, inBuilding } from '../demo/slice-layout.js';
const { buildVillage }=await import('../demo/village-buildings.js');
const { buildWoodland }=await import('../demo/village-vegetation.js');
const { attachAbramsTurret, calibrateVehicleMaterials, captureRestPose, applyCoverPose, weaponMuzzle }=await import('../demo/unit-presentation.js');
import { attachTerrainMaterial } from '../demo/terrain-material.js';
import { PROFILES } from '../demo/render-quality.js';
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:4,height:4,close(){}});
globalThis.Image=class {set src(v){this.height=1;this.width=1;queueMicrotask(()=>this.onload?.());}};
const loader=new GLTFLoader();
const load=async path=>{const b=await fs.readFile(new URL('../'+path,import.meta.url));return loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');};
const mats=()=>Object.fromEntries(['cream','ochre','brick','stone','clay','slate','floor','wood','metal','door','trim','frame','shutter','dark','glass'].map(x=>[x,new THREE.MeshStandardMaterial()]));
test('original village footprints stay outside road center lanes',()=>{
  for(const b of BUILDINGS){
    const c=Math.cos(b.yaw),s=Math.sin(b.yaw);
    for(const x of [-b.w/2,0,b.w/2])for(const z of [-b.d/2,0,b.d/2]){
      assert.ok(roadDist(b.x+x*c+z*s,b.z-x*s+z*c)>3.10,b.id);
    }
    assert.ok(inBuilding(b.x,b.z));
  }
});
test('150m terrain has finite heights and bounded layer masks',()=>{
  assert.equal(SLICE.half*2,150);
  for(let x=-75;x<=75;x+=1.3)for(let z=-75;z<=75;z+=1.7){
    assert.ok(Number.isFinite(terrainHeight(x,z)));
    assert.ok(layerWeights(x,z).every(v=>Number.isFinite(v)&&v>=0&&v<=1));
  }
  assert.ok(layerWeights(0,0)[0]>.95);
});
test('eight new buildings assemble using actual Three geometry, including damaged geometry',()=>{
  const scene=new THREE.Scene(),buildings=buildVillage(scene,mats());
  assert.equal(buildings.length,8);assert.equal(buildings.filter(b=>b.userData.ruined).length,1);
  scene.updateMatrixWorld(true);
  for(const b of buildings){const box=new THREE.Box3().setFromObject(b);assert.ok(box.max.y-box.min.y>2.5);
    b.traverse(o=>{if(o.isMesh){assert.ok(o.geometry.attributes.position.count>0);assert.ok(o.geometry.attributes.uv.count===o.geometry.attributes.position.count);}});
  }
});
test('Abrams real asset: calibrated nine turret parts preserve initial world geometry and derived muzzle',async()=>{
  const {scene}=await load('demo/assets/abrams_m1a2.glb');
  scene.updateMatrixWorld(true);
  const gun=scene.getObjectByName('Object_13'),before=gun.matrixWorld.clone();
  const result=attachAbramsTurret(scene);scene.updateMatrixWorld(true);
  assert.equal(result.parts,9);assert.equal(gun.parent,result.turret);
  assert.ok(gun.matrixWorld.elements.every((v,i)=>Math.abs(v-before.elements[i])<1e-5));
  const world=result.turret.localToWorld(result.muzzleLocal.clone());
  assert.ok(world.z>6.98&&world.z<7.03,world.toArray());
  const old=world.clone();result.turret.rotation.y=.6;scene.updateMatrixWorld(true);
  assert.ok(result.turret.localToWorld(result.muzzleLocal.clone()).distanceTo(old)>2);
  calibrateVehicleMaterials(scene);
  scene.traverse(o=>{if(o.isMesh){for(const m of Array.isArray(o.material)?o.material:[o.material]){
    if('clearcoat'in m)assert.equal(m.clearcoat,0);assert.equal(m.roughnessMap,null);
  }}});
});
test('rifle visual muzzle derived from actual supplied model dimensions',async()=>{
  const {scene}=await load('demo/assets/m4a1_carbine.glb');const b=new THREE.Box3().setFromObject(scene);
  const {origin,direction}=weaponMuzzle(scene);
  assert.ok(origin.z>b.max.z&&origin.z-b.max.z<.02);
  assert.ok(direction.distanceTo(new THREE.Vector3(0,0,1))<.001);
});
test('real soldier rig supports distinct grounded cover poses without accumulated drift',async()=>{
  const {scene:model}=await load('demo/assets/soldier_nato_opt.glb');
  const root=new THREE.Group();root.add(model);root.updateMatrixWorld(true);
  const bones={};model.traverse(o=>{if(o.isBone)bones[o.name]=o;});
  const unit={root,bones,restPose:captureRestPose(bones)};
  const y=()=>bones.Hips.getWorldPosition(new THREE.Vector3()).y;
  const start=y();applyCoverPose(unit,'crouch',0);const crouch=y();
  assert.ok(start-crouch>.20&&start-crouch<.31);
  for(const label of ['LeftFoot','RightFoot']){
    const v=bones[label].getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(v.y-.13)<.025,label+': '+v.toArray());
  }
  applyCoverPose(unit,'low-cover',0);assert.ok(crouch-y()>.08);
  applyCoverPose(unit,'crouch',0);assert.ok(Math.abs(y()-crouch)<1e-6);
});
test('woodland generates a bounded number of triangles rather than enlarged photogrammetry shrubs',async()=>{
  const {scene:oak}=await load('assets/models/oak_tree.glb');
  for(const qualityKey of ['desktop','balanced','mobile']){
    const scene=new THREE.Scene(),stats=buildWoodland(scene,{oak,barkD:null,barkN:null,qualityKey});
    assert.ok(stats.nearTreeCount>=20&&stats.nearTreeCount<=64&&stats.backgroundTreeCount>=10);
    assert.ok(stats.treeTriangles<250000,JSON.stringify(stats));
    scene.traverse(o=>{if(o.isInstancedMesh){assert.ok(o.count>0);assert.ok(o.boundingSphere.radius>0);}});
  }
});
test('terrain normal uniform always receives finite real profile strength',()=>{
  for(const profile of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
    const material=attachTerrainMaterial({},tex,profile);
    const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:['common','map_fragment','roughnessmap_fragment','normal_fragment_maps','aomap_fragment'].map(x=>'#include <'+x+'>').join('\n')};
    material.onBeforeCompile(shader);assert.ok(Number.isFinite(shader.uniforms.uNormalStrength.value));assert.equal(shader.uniforms.uNormalStrength.value,profile.normalStrength);
  }
});

test('CC0 barrier and rock derivatives retain geometry and cut triangles substantially',async()=>{
  for(const [oldPath,newPath,ratio] of [
    ['ph_barrier.glb','v4_barrier_lod.glb',.15],
    ['ph_rock_moss.glb','v4_rock_lod.glb',.22]
  ]){
    const original=(await load('demo/assets/'+oldPath)).scene, reduced=(await load('demo/assets/'+newPath)).scene;
    function counts(root){let n=0;root.traverse(o=>{if(o.isMesh){assert.ok(o.geometry.attributes.uv);n+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;}});return n;}
    assert.ok(counts(reduced)<counts(original)*ratio);
    const a=new THREE.Box3().setFromObject(original),b=new THREE.Box3().setFromObject(reduced);
    assert.ok(a.getSize(new THREE.Vector3()).distanceTo(b.getSize(new THREE.Vector3()))<.25);
  }
});

test('visual damage swaps actual architecture geometry once and keeps shared material instances',async()=>{
  const {damageVillageBuilding}=await import('../demo/village-buildings.js');
  const scene=new THREE.Scene(),materials=mats(),roots=buildVillage(scene,materials);
  const original=roots.find(x=>x.name==='east-cottage');
  const damaged=damageVillageBuilding(scene,roots,'east-cottage',materials);
  assert.ok(damaged&&damaged!==original);
  assert.ok(damaged.userData.ruined&&original.parent===null&&damaged.parent===scene);
  assert.equal(roots.filter(x=>x.userData.ruined).length,2);
  assert.equal(damageVillageBuilding(scene,roots,'east-cottage',materials),null);
  assert.equal(roots.length,8);
});

test('building weather shader hooks target the standard Three r170 shader chunks',async()=>{
  const {weatherArchitecture}=await import('../demo/village-buildings.js');
  for(const options of [{roof:true},{plaster:true},{ground:true},{interior:true},{}]){
    const mat=weatherArchitecture(new THREE.MeshStandardMaterial(),options);
    const {vertexShader,fragmentShader}=THREE.ShaderLib.standard;
    const shader={vertexShader,fragmentShader,uniforms:{}};
    mat.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('itBuildingPos=transformed;'));
    assert.ok(shader.fragmentShader.includes('float itBuildingLuma'));
    assert.ok(shader.fragmentShader.includes('float itBuildingGrain=itPlasterGrain'));
    if(options.plaster||options.ground)assert.ok(shader.fragmentShader.includes('vec3 itBGrad'));
    if(options.plaster)assert.ok(shader.fragmentShader.includes('float itFlake'));
  }
});
