import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
import {PARCELS,CRATERS,fieldChannels,parcelSample,roadDist,terrainHeight,layerWeights,BUILDINGS} from '../demo/slice-layout.js';
import {PROFILES} from '../demo/render-quality.js';
import {attachTerrainMaterial} from '../demo/terrain-material.js';
const THREE=await import('three');
const {makeBattleSky,makeHorizonSmoke}=await import('../demo/atmosphere.js');
const {buildBattlefieldDressing}=await import('../demo/battlefield-dressing.js');
const {makeContactTexture,addVehicleContacts}=await import('../demo/contact-shadow.js');
const {calibrateVehicleMaterials}=await import('../demo/unit-presentation.js');
const {buildWoodland,buildMeadow}=await import('../demo/village-vegetation.js');
const mats=()=>Object.fromEntries(['cream','brick','stone','wood','metal'].map(k=>[k,new THREE.MeshStandardMaterial()]));
test('V4.2 eight distinct parcel interiors and clear roads/building footprints',()=>{
  assert.equal(PARCELS.length,8);
  for(const p of PARCELS){const f=parcelSample(p.x,p.z);assert.equal(f.parcel,p.id);assert.ok(f.weight>.9);assert.equal(f.kind,p.kind);assert.equal(fieldChannels(p.x,p.z).slice(0,3).filter(v=>v>.9).length,1);}
  for(const b of BUILDINGS)assert.equal(parcelSample(b.x,b.z).weight,0);
  for(let x=-70;x<=70;x+=.6)assert.equal(parcelSample(x,Math.sin(x*.042)*1.15).weight,0);
  for(let x=-70;x<=70;x+=2)for(let z=-70;z<=70;z+=2)assert.ok(fieldChannels(x,z).every(Number.isFinite));
});
test('V4.2 three road impacts are terrain depressions, not only decals',()=>{
  assert.equal(CRATERS.length,6);
  for(const [x,z,r,d] of CRATERS.slice(3)){
    assert.ok(roadDist(x,z)<3);
    assert.ok(terrainHeight(x,z)<terrainHeight(x+r,z)-d*.75);
    assert.ok(layerWeights(x,z)[0]<.35);
  }
});
test('V4.2 shader binds field coordinates, broken paint, tread and scorched impact detail in all quality modes',()=>{
  for(const p of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,p);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    mat.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/vField=aField/);
    for(const n of ['itCraterCore','itPaintWear','itTreadAA','itRowCoord','itFurrowSlope','itShoulderJitter'])assert.ok(shader.fragmentShader.includes(n));
    assert.equal(shader.fragmentShader.includes('#define IT_PACKED_ARM'),p.arm);
  }
});
test('V4.2 cloud panorama is deterministic, angularly varied and size-capped',()=>{
  const a=makeBattleSky('mobile',2026),b=makeBattleSky('mobile',2026),c=makeBattleSky('mobile',8);
  assert.deepEqual(a.image.data,b.image.data);assert.notDeepEqual(a.image.data,c.image.data);
  assert.equal(a.mapping,THREE.EquirectangularReflectionMapping);assert.equal(a.colorSpace,THREE.SRGBColorSpace);
  assert.equal(a.image.width,512);assert.equal(a.image.height,256);
  const rows=new Set();for(let x=0;x<512;x+=3)rows.add(a.image.data[((180*512)+x)*4]);assert.ok(rows.size>20);
  assert.equal(makeBattleSky('desktop').image.width,1024);
});
test('V4.2 ambient horizon smoke loops without spawning or unbounded allocation',()=>{
  for(const [p,n] of [['desktop',32],['balanced',24],['mobile',16]]){
    const sc=new THREE.Scene(),smoke=makeHorizonSmoke(sc,new THREE.Texture(),p,2);
    assert.equal(smoke.count,n);assert.equal(sc.children.length,n);
    const before=sc.children[0].position.clone();
    for(let i=1;i<200;i++)smoke.update(i*.33);
    assert.equal(sc.children.length,n);assert.ok(before.distanceTo(sc.children[0].position)>.05);
    for(const s of sc.children)assert.ok(s.position.toArray().every(Number.isFinite)&&s.material.opacity>=0&&s.material.opacity<=.32);
  }
});
test('V4.2 dressing uses bounded, deterministic instance batches and contact footprints',()=>{
  for(const p of ['desktop','balanced','mobile']){
    const sc=new THREE.Scene(),positions=[];
    const stats=buildBattlefieldDressing(sc,mats(),p,2026,(x,z,r,o)=>positions.push([x,z,r,o]));
    assert.ok(stats.wallMeters>60&&stats.fenceMeters>100&&stats.yardProps>=20&&stats.rubblePieces>=150);
    assert.ok(stats.dressingTriangles<30000&&stats.dressingBatches<25);
    for(const m of sc.children){assert.ok(m.isInstancedMesh);assert.ok(m.instanceMatrix.array.every(Number.isFinite));}
    assert.ok(positions.length>100);assert.ok(positions.every(p=>roadDist(p[0],p[1])>5));
    assert.deepEqual(stats,buildBattlefieldDressing(new THREE.Scene(),mats(),p,2026));
  }
});
test('V4.2 woodland belt and crop geometry stay within quality budgets',()=>{
  const oak=new THREE.Group(),leaf=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshStandardMaterial({map:new THREE.Texture()}));leaf.name='foliage';oak.add(leaf);
  for(const [p,count] of [['desktop',145],['balanced',100],['mobile',65]]){
    const sc=new THREE.Scene(),w=buildWoodland(sc,{oak,barkD:new THREE.Texture(),barkN:new THREE.Texture(),qualityKey:p,seed:2026});
    const g=buildMeadow(sc,null,p,2026);
    assert.equal(w.horizonTreeCount,count);assert.ok(w.horizonTreeTriangles<20000);assert.ok(w.treeTriangles<250000);
    assert.ok(w.hedgeCount>=80&&w.hedgeTriangles<30000);assert.ok(g.cropTufts>=400);
    assert.equal(g.grassTufts,{desktop:8800,balanced:5100,mobile:2600}[p]);
  }
});
test('V4.2 body and tread contact pads follow the terrain and rotate with vehicle',()=>{
  const sc=new THREE.Scene(),contacts=addVehicleContacts(sc,makeContactTexture(),-5,.65,1.3,2.1,3.8,terrainHeight);
  assert.equal(contacts.length,3);assert.equal(sc.children.length,3);
  for(const {mesh} of contacts){const p=mesh.geometry.attributes.position;for(let i=0;i<p.count;i++)assert.ok(Math.abs(p.getY(i)-terrainHeight(p.getX(i),p.getZ(i))-.045)<1e-5);}
  const center=contacts.map(c=>{c.mesh.geometry.computeBoundingBox();return c.mesh.geometry.boundingBox.getCenter(new THREE.Vector3());});
  assert.ok(center[1].distanceTo(center[2])>2.3);
});
test('V4.2 vehicle grime is root-relative, finite and preserves existing textured camo',()=>{
  const root=new THREE.Group(),map=new THREE.Texture(),m=new THREE.Mesh(new THREE.BoxGeometry(2,3,5),new THREE.MeshStandardMaterial({map}));
  root.add(m);calibrateVehicleMaterials(root);
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};m.material.onBeforeCompile(shader);
  assert.equal(m.material.map,map);assert.match(shader.fragmentShader,/itGrimeNoise/);
  assert.equal(shader.uniforms.itVehicleHeight.value,3);
  root.position.set(13,2,-5);root.rotation.y=.8;root.updateWorldMatrix(true,true);m.onBeforeRender();
  const world=root.localToWorld(new THREE.Vector3(1,.5,2));world.applyMatrix4(shader.uniforms.itVehicleWorldToRoot.value);
  assert.ok(world.distanceTo(new THREE.Vector3(1,.5,2))<1e-6);
});
