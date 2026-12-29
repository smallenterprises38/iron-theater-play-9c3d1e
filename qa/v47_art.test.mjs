import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
import {PUDDLE_SITES,puddleDepression} from '../demo/ground-detail.js';
import {attachTerrainMaterial} from '../demo/terrain-material.js';
import {PROFILES} from '../demo/render-quality.js';
import {roadEW,roadNS,roadDist} from '../demo/slice-layout.js';
const THREE=await import('three');
const {makeFoliageAtlas}=await import('../demo/foliage-atlas.js');
const {MODEL_SLOTS,prepareTankRig,tankMuzzle}=await import('../demo/model-slots.js');
const {MIXAMO_BONES,canonicalInfantryBoneName,resolveInfantryBones,validateInfantryBones,remapInfantryClip,nextActionTime,sampleInfantryPerformance,SQUAD_LAYOUT}=await import('../demo/infantry-motion.js');

test('V47 subdued seasonal foliage pigment, no lime or teal, transparent coverage retained',()=>{
  let averages=[];
  for(let sp=0;sp<4;sp++){
    const data=makeFoliageAtlas(sp,2026).image.data;let n=0,r=0,g=0,b=0,bright=0;
    for(let i=0;i<data.length;i+=4)if(data[i+3]>90){n++;r+=data[i];g+=data[i+1];b+=data[i+2];if(data[i+1]>145)bright++;}
    const avg=[r/n,g/n,b/n];averages.push(avg);
    assert.ok(avg[1]<100&&avg[1]>50);assert.ok(avg[1]-avg[0]<27);assert.ok(avg[1]>avg[2]+10);
    assert.ok(bright/n<.001);
  }
  assert.ok(averages[2][1]<averages[0][1]&&averages[0][1]<averages[1][1]);
});
test('V47 puddles are localized to shoulders, ruts and three small existing crater bottoms',()=>{
  assert.equal(PUDDLE_SITES.length,19);
  let area=0;
  for(const [axis,a,b,rx,ry] of PUDDLE_SITES){
    assert.ok(rx<=1.05&&ry<=.37&&rx>0&&ry>0);
    if(axis==='EW'||axis==='NS'){
      assert.ok(Math.abs(b)>=1&&Math.abs(b)<=2.8);
      const x=axis==='EW'?a:b+roadNS(a),z=axis==='NS'?a:b+roadEW(a);
      assert.ok(roadDist(x,z)<2.9);
      assert.ok(puddleDepression(x,z,z-roadEW(x),x-roadNS(z))>.049);
    }
    else assert.equal(axis,'XY');
    area+=Math.PI*rx*ry*1.58; // conservative bound incl damp fringe
  }
  assert.ok(area<25,area);assert.equal(puddleDepression(100,100,100,100),0);
});
test('V47 reflection capped, independent damp margins, textured asphalt & field headlands',()=>{
  const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));tex.sky=new THREE.Texture();
  for(const p of Object.values(PROFILES)){
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,p);
    const s={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};mat.onBeforeCompile(s);
    for(const text of ['itBasin(','itMutedSky*.25','(.036+.095*itFresnel)','itDamp*.70','itAggregateBreakup','itShoulderGrit','itHeadlandScuff'])assert.ok(s.fragmentShader.includes(text),text);
    assert.ok(!s.fragmentShader.includes('itPuddleReflection*.78'));
    assert.equal((s.fragmentShader.match(/itBasin\(/g)||[]).length,PUDDLE_SITES.length+1);
  }
});
function articulated(){
  const root=new THREE.Group(),make=(name,x,y,z)=>{let o=new THREE.Group();o.name=name;o.position.set(x,y,z);root.add(o);return o;};
  const hull=make('Hull',0,.6,0), turret=make('Turret',0,1.9,-.3),gun=make('MainGun',0,2.1,1),
    left=make('LeftTrack',1,0,0),right=make('RightTrack',-1,0,0);
  const marker=new THREE.Object3D();marker.name='Muzzle';marker.position.z=3;gun.add(marker);
  root.updateMatrixWorld(true);
  return {root,hull,turret,gun,left,right,marker};
}
test('V47 articulated tank slot preserves supplied transforms and follows turret/gun pivots',()=>{
  const {root,hull,turret,gun,left,right,marker}=articulated();
  const expected=marker.getWorldPosition(new THREE.Vector3()),track=left.getWorldPosition(new THREE.Vector3());
  const rig=prepareTankRig(root,{mode:'articulated',scale:1});
  assert.equal(rig.hull,hull);assert.equal(rig.turret,turret);assert.equal(rig.gun.parent,turret);assert.deepEqual(rig.tracks,[left,right]);
  assert.ok(tankMuzzle(rig).origin.distanceTo(expected)<1e-8);
  turret.rotation.y=Math.PI/2;root.updateMatrixWorld(true);
  assert.ok(tankMuzzle(rig).direction.distanceTo(new THREE.Vector3(1,0,0))<1e-8);
  assert.ok(left.getWorldPosition(new THREE.Vector3()).distanceTo(track)<1e-8);
  gun.rotation.x=-.25;root.updateMatrixWorld(true);assert.ok(tankMuzzle(rig).direction.y>.2);
  assert.equal(MODEL_SLOTS.tank.mode,'legacy');assert.equal(MODEL_SLOTS.tank.url,'./demo/assets/abrams_m1a2.glb');
});
test('V47 tank slot fails on missing/ambiguous roles rather than silently misbinding',()=>{
  const a=articulated();a.root.remove(a.right);assert.throws(()=>prepareTankRig(a.root,{mode:'articulated',scale:1}),/rightTrack/);
  const b=articulated();const dup=new THREE.Group();dup.name='Turret';b.root.add(dup);assert.throws(()=>prepareTankRig(b.root,{mode:'articulated',scale:1}),/unique node/);
});
test('V47 Mixamo namespaces remap rotations to target UUIDs, omit root motion and validate skeleton',()=>{
  const model=new THREE.Group();
  for(const name of MIXAMO_BONES){const b=new THREE.Bone();b.name='Armature|mixamorig1:'+name;model.add(b);}
  const bones=resolveInfantryBones(model);assert.ok(validateInfantryBones(bones)>=17);
  for(const n of ['mixamorigHips','mixamorig:Hips','Armature|mixamorig2:Hips','Armature|mixamorig2Hips'])assert.equal(canonicalInfantryBoneName(n),'Hips');
  const q=[0,0,0,1,0,0,Math.sin(.2),Math.cos(.2)];
  const clip=new THREE.AnimationClip('walk',1,[new THREE.QuaternionKeyframeTrack('mixamorigHips.quaternion',[0,1],q),new THREE.VectorKeyframeTrack('mixamorigHips.position',[0,1],[0,0,0,1,2,3])]);
  const mapped=remapInfantryClip(clip,bones);assert.equal(mapped.tracks.length,1);assert.equal(mapped.tracks[0].name,bones.Hips.uuid+'.quaternion');
  assert.equal(clip.tracks[0].name,'mixamorigHips.quaternion');
  const mixer=new THREE.AnimationMixer(model);mixer.clipAction(mapped).play();mixer.update(.5);
  assert.ok(Math.abs(bones.Hips.quaternion.z)>.08);assert.equal(bones.Hips.position.length(),0);
  assert.throws(()=>validateInfantryBones({}),/lacks bones/);
});
test('V47 action seeker advances and selects actual high-amplitude independent poses',()=>{
  let now=0;
  for(const action of ['aim','fire','reload','walk','rush','cover']){
    const t=nextActionTime(SQUAD_LAYOUT[0],now,action),p=sampleInfantryPerformance(SQUAD_LAYOUT[0],t);
    assert.ok(t>now);assert.equal(p.action,action);
    if(action==='reload')assert.ok(p.reload>.85);if(action==='cover')assert.ok(p.cover>.7);
    now=t;
  }
});
