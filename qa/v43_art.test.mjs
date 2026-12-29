import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
import { BUILDINGS,PARCELS,parcelSample,roadDist } from '../demo/slice-layout.js';
import { PROFILES } from '../demo/render-quality.js';
import { attachTerrainMaterial } from '../demo/terrain-material.js';
const THREE=await import('three');
const {buildVillage,damageVillageBuilding,weatherArchitecture}=await import('../demo/village-buildings.js');
const {makeBattleSky,makeHorizonSmoke}=await import('../demo/atmosphere.js');
const {makeBattleEffectTextures,makeRuinFire,makeCannonFlashPool}=await import('../demo/battle-effects.js');
const mats=()=>Object.fromEntries(['cream','ochre','brick','stone','clay','slate','floor','wood','metal','door','trim','frame','shutter','dark','glass','ruinPlaster','quoin','sash','dormer','shutter-blue','shutter-green','shutter-wood'].map(k=>[k,new THREE.MeshStandardMaterial()]));
const shader=()=>({uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader});
test('V4.3 original architecture has distinct styles, dormers, porch and masonry detail; damage preserves one-for-one swap',()=>{
  const scene=new THREE.Scene(),m=mats(),roots=buildVillage(scene,m);
  const a=roots.map(r=>r.userData.architecture),sum=k=>a.reduce((s,x)=>s+x[k],0);
  assert.equal(new Set(a.map(x=>x.style)).size,8);
  assert.equal(sum('dormers'),3);assert.equal(sum('porches'),2);
  assert.ok(sum('quoins')>30&&sum('lintels')>20&&sum('shutters')>10&&sum('doorPanels')>3);
  assert.equal(roots.find(r=>r.name==='ruined-house').children.some(r=>r.material===m.ruinPlaster),true);
  assert.ok(damageVillageBuilding(scene,roots,'east-cottage',m));
  assert.equal(roots.length,8);assert.equal(roots.filter(r=>r.userData.ruined).length,2);
  assert.ok(!damageVillageBuilding(scene,roots,'east-cottage',m));
});
test('V4.3 tint palettes are material uniforms, rain streaks present, reused program source is compatible',()=>{
  const a=weatherArchitecture(new THREE.MeshStandardMaterial(),{plaster:true,plasterTint:[.48,.45,.36,.78]});
  const b=weatherArchitecture(new THREE.MeshStandardMaterial(),{plaster:true,plasterTint:[.28,.19,.12,.48]});
  const sa=shader(),sb=shader();a.onBeforeCompile(sa);b.onBeforeCompile(sb);
  assert.deepEqual(sa.uniforms.itRenderTint.value.toArray(),[.48,.45,.36,.78]);
  assert.notDeepEqual(sa.uniforms.itRenderTint.value.toArray(),sb.uniforms.itRenderTint.value.toArray());
  assert.equal(sa.fragmentShader,sb.fragmentShader);assert.match(sa.fragmentShader,/itRain/);
});
test('V4.3 plowed plot margins have a broad graded transition and avoid buildings and roads',()=>{
  let transitional=0;
  for(const p of PARCELS.filter(p=>p.kind!=='crop')){
    assert.ok(parcelSample(p.x,p.z).weight>.9);
    for(let i=0;i<32;i++){
      const a=i/32*Math.PI*2;
      for(let d=.65;d<=1.2;d+=.05){
        const x=p.x+Math.cos(a)*p.hx*d,z=p.z+Math.sin(a)*p.hz*d;
        const f=parcelSample(x,z);if(f.parcel===p.id&&f.weight>.12&&f.weight<.88)transitional++;
        if(roadDist(x,z)<5)assert.equal(f.weight,0);
      }
    }
  }
  assert.ok(transitional>100);
  for(const b of BUILDINGS)assert.equal(parcelSample(b.x,b.z).weight,0);
});
test('V4.3 field materials have localized soil and paired ruts, distance anti-aliasing in every profile',()=>{
  for(const profile of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,profile),s=shader();mat.onBeforeCompile(s);
    for(const n of ['itSoilPatch','itHeadland','itWheelRut','itRowWarp','itFurrowStrength','fwidth(itRowCoord)'])assert.ok(s.fragmentShader.includes(n));
    assert.match(mat.customProgramCacheKey(),/v43/);
  }
});
test('V4.3 actual panorama has contrast at the eye-level horizon',()=>{
  const {image}=makeBattleSky('mobile',2026);
  const samples=[];for(let x=0;x<image.width;x++)samples.push(image.data[((image.height/2+2)*image.width+x)*4]);
  assert.ok(Math.max(...samples)-Math.min(...samples)>22);
});
test('V4.3 exactly three tall bounded horizon columns and profile sprite budgets',()=>{
  for(const [p,n] of [['desktop',32],['balanced',24],['mobile',16]]){
    const sc=new THREE.Scene(),sm=makeHorizonSmoke(sc,new THREE.Texture(),p,2);
    assert.equal(sm.columns,3);assert.equal(sm.count,n);assert.ok(Math.max(...sc.children.map(s=>s.position.y))>28);
    for(let i=0;i<80;i++)sm.update(i*.37);
    assert.equal(sc.children.length,n);
    assert.ok(sc.children.every(s=>s.material.opacity>=0&&s.material.opacity<=.32&&s.position.toArray().every(Number.isFinite)));
  }
});
test('V4.3 authored textures have hot core and transparent borders; seeded smoke deterministic',()=>{
  const {smoke,flame,flash}=makeBattleEffectTextures(42);
  assert.deepEqual(smoke.image.data,makeBattleEffectTextures(42).smoke.image.data);
  for(const t of [smoke,flame,flash]){
    const {width:w,height:h,data}=t.image;
    assert.equal(data.length,w*h*4);
    for(const i of [0,w-1,(h-1)*w,w*h-1])assert.equal(data[i*4+3],0);
    assert.ok(data.some((v,i)=>i%4===3&&v>200));
  }
  const i=(32*128+16)*4;assert.ok(flash.image.data[i]>240&&flash.image.data[i+1]>180&&flash.image.data[i+3]>120);
});
test('V4.3 ruin fire prewarmed, rising, bounded for all profiles',()=>{
  for(const [p,n,f] of [['desktop',12,3],['balanced',9,3],['mobile',6,2]]){
    const scene=new THREE.Scene(),origin=new THREE.Vector3(9,.2,-6);
    const fire=makeRuinFire(scene,makeBattleEffectTextures(),p,origin);
    assert.equal(fire.smokeCount,n);assert.equal(fire.flameCount,f);
    assert.ok(Math.max(...scene.children.filter(s=>s.name==='V43 ruin smoke').map(s=>s.position.y))>10);
    for(let i=0;i<300;i++)fire.update(i*.13);
    assert.equal(scene.children.length,n+f);
    assert.ok(scene.children.every(s=>s.position.toArray().every(Number.isFinite)&&s.material.opacity>=0&&s.material.opacity<=1));
  }
});
test('V4.3 cannon flash aligned with supplied world muzzle and reused, no runaway allocation',()=>{
  const scene=new THREE.Scene(),pool=makeCannonFlashPool(scene,makeBattleEffectTextures().flash);
  const pos=new THREE.Vector3(2,3,-4),dir=new THREE.Vector3(.2,.3,-1).normalize();
  pool.trigger(pos,dir);pool.update(.035);
  assert.equal(pool.activeCount,1);
  const g=scene.children.find(c=>c.visible);
  assert.ok(g.position.distanceTo(pos)<1e-8);
  assert.ok(new THREE.Vector3(1,0,0).applyQuaternion(g.quaternion).distanceTo(dir)<1e-8);
  pool.trigger(pos,dir);pool.trigger(pos,dir);assert.equal(pool.activeCount,2);
  pool.update(.14);assert.equal(pool.activeCount,0);assert.equal(scene.children.length,2);
});
