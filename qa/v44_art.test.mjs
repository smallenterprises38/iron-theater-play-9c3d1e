import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
import { BUILDINGS } from '../demo/slice-layout.js';
const THREE=await import('three');
const {buildVillage,damageVillageBuilding,ruinEffectAnchors,weatherArchitecture}=await import('../demo/village-buildings.js');
const {makeBattleEffectTextures,makeRuinFire}=await import('../demo/battle-effects.js');
const {makeBattleSky,makeHorizonSmoke}=await import('../demo/atmosphere.js');
const mats=()=>Object.fromEntries(['cream','ochre','brick','stone','clay','slate','floor','wood','metal','door','trim','frame','shutter','dark','glass','ruinPlaster','quoin','sash','dormer','shutter-blue','shutter-green','shutter-wood','ruinStone','burntBrick','burntWood','burntFloor','burntTrim','burnt-clay','burnt-slate'].map(k=>[k,new THREE.MeshStandardMaterial()]));
const shader=()=>({uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader});
test('V4.4 ruin-only charred materials, correct per-vertex dimensions and actual openings; intact buildings unaffected',()=>{
  const scene=new THREE.Scene(),m=mats(),roots=buildVillage(scene,m);
  const ruined=roots.find(r=>r.name==='ruined-house'),spec=BUILDINGS.find(b=>b.id===ruined.name);
  assert.equal(ruined.userData.architecture.openBurntBays,2);
  assert.ok(ruined.userData.architecture.burntInteriorPieces>=40);
  for(const name of ['burntBrick','burntWood','burntFloor','ruinPlaster','burnt-clay','burntTrim']){
    const mesh=ruined.children.find(c=>c.material===m[name]);assert.ok(mesh,name);
    const attr=mesh.geometry.attributes.aRuinDims;assert.equal(attr.count,mesh.geometry.attributes.position.count);
    assert.ok(Math.abs(attr.getX(0)-spec.w)<1e-5&&Math.abs(attr.getY(0)-spec.d)<1e-5&&Math.abs(attr.getZ(0)-spec.h)<1e-5);
    for(const root of roots.filter(r=>!r.userData.ruined))assert.ok(!root.children.some(c=>c.material===m[name]));
  }
  const replacement=damageVillageBuilding(scene,roots,'east-cottage',m);
  assert.ok(replacement&&replacement.children.some(c=>c.material===m.ruinStone)&&replacement.children.some(c=>c.material===m.burntWood));
  assert.equal(replacement.userData.architecture.openBurntBays,2);
  assert.ok(!damageVillageBuilding(scene,roots,'east-cottage',m));
});
test('V4.4 anchors are physically inside actual open ground-floor bays and vent is over the broken roof',()=>{
  const scene=new THREE.Scene(),roots=buildVillage(scene,mats()),r=roots.find(b=>b.name==='ruined-house'),spec=BUILDINGS.find(b=>b.id===r.name);
  const a=ruinEffectAnchors(r);
  for(const p of a.pockets){
    const l=r.worldToLocal(p.clone());assert.ok(l.z<spec.d/2-.45&&l.z>spec.d/2-1.10);
    assert.ok(l.y>=.4&&l.y<=1.4);
    // Ray from front along bay normal must pass the actual wall opening.
    const dest=p.clone().add(new THREE.Vector3(0,.15,0));
    const local=r.worldToLocal(dest.clone()),start=r.localToWorld(new THREE.Vector3(local.x,local.y,spec.d/2+.5));
    const dir=dest.clone().sub(start),ray=new THREE.Raycaster(start,dir.clone().normalize(),0,dir.length()-.05);
    // The thin central window frame can occlude the bay centre: sample on
    // either side of it, still inside the opening, not through masonry.
    let clear=false;
    for(const shift of [-.20,.20]){
      const st=r.localToWorld(new THREE.Vector3(local.x+shift,local.y,spec.d/2+.5));
      ray.set(st,dir.clone().normalize());if(!ray.intersectObjects(r.children,false).length)clear=true;
    }
    assert.ok(clear,'blocked fire bay');
  }
  const vent=r.worldToLocal(a.vent.clone());assert.ok(vent.y>spec.h&&vent.x>0);
});
test('V4.4 charred soot shader shares dimensions with geometry and preserves clean variants',()=>{
  for(const [kind,opts] of [['plaster',{plaster:true}],['brick',{}],['wood',{}],['floor',{interior:true}],['roof',{roof:true}]]){
    const m=weatherArchitecture(new THREE.MeshStandardMaterial(),{...opts,charred:kind}),s=shader();m.onBeforeCompile(s);
    assert.match(s.vertexShader,/attribute vec3 aRuinDims/);assert.match(s.fragmentShader,/itSootHeight/);
    assert.match(s.fragmentShader,/itCharring/);assert.match(m.customProgramCacheKey(),new RegExp(kind+'$'));
    if(kind==='wood')assert.match(s.fragmentShader,/itWoodCrack/);
  }
  const m=weatherArchitecture(new THREE.MeshStandardMaterial(),{plaster:true}),s=shader();m.onBeforeCompile(s);assert.doesNotMatch(s.fragmentShader,/itCharring/);
});
test('V4.4 ember pockets stay small, muted, depth-tested and no flat orange full-card alpha',()=>{
  const scene=new THREE.Scene(),tex=makeBattleEffectTextures(),origin=new THREE.Vector3(0,.5,0);
  const pockets=[origin.clone(),origin.clone().add(new THREE.Vector3(2,.7,0))];
  const effect=makeRuinFire(scene,tex,'desktop',origin,2026,{pockets,vent:new THREE.Vector3(1,6,0)});
  assert.equal(effect.flameCount,3);
  assert.equal(effect.smokeCount,12);
  for(let i=0;i<60;i++){
    effect.update(i*.23);
    for(const s of scene.children.filter(c=>c.userData.effect==='recessed-ember')){
      assert.ok(s.scale.y<.65&&s.material.opacity<=.49&&s.material.depthTest&&!s.material.depthWrite);
      assert.ok(s.position.y<1.6);
      assert.ok(pockets.some(p=>Math.hypot(s.position.x-p.x,s.position.z-p.z)<.15));
    }
  }
  for(const map of [tex.flame,tex.burst,tex.soot]){
    const {width:w,height:h,data}=map.image,edge=[];
    for(let i=0;i<w;i++)edge.push(data[i*4+3],data[((h-1)*w+i)*4+3]);
    assert.ok(edge.every(x=>x===0));
  }
});
test('V4.4 low-elevation sky includes dark and light angular cloud gradients in both viewing directions',()=>{
  const {image}=makeBattleSky('mobile',2026);
  for(const lon of [-Math.PI/2+.15,-.6]){
    const samples=[];
    for(let a=-.32;a<=.32;a+=.035)for(let y=0;y<.23;y+=.03){
      const x=Math.floor((((lon+a)/(Math.PI*2)+.5+1)%1)*image.width);
      const j=Math.floor((y/Math.PI+.5)*image.height);
      samples.push(image.data[(j*image.width+x)*4]);
    }
    assert.ok(Math.max(...samples)-Math.min(...samples)>36);
    assert.ok(Math.min(...samples)<135);
  }
});
test('V4.4 darker sustained columns are bounded, coherent and use nonadditive depth-tested billows',()=>{
  const scene=new THREE.Scene(),tex=makeBattleEffectTextures(),smoke=makeHorizonSmoke(scene,tex.soot,'desktop',2026);
  assert.equal(smoke.columns,3);assert.equal(smoke.count,32);
  for(const s of scene.children){assert.equal(s.material.map,tex.soot);assert.ok(s.material.depthTest&&s.material.color.r<.15);}
  const cols=new Set(scene.children.filter(s=>s.material.opacity>.2).map(s=>s.userData.column));assert.equal(cols.size,3);
});
