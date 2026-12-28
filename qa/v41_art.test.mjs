import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
import { BUILDINGS, groundContact, woodlandCover, roadDist } from '../demo/slice-layout.js';
const { buildVillage, damageVillageBuilding, weatherArchitecture } = await import('../demo/village-buildings.js');
const { makeGrassGeometry } = await import('../demo/village-vegetation.js');
import { attachTerrainMaterial } from '../demo/terrain-material.js';
import { PROFILES } from '../demo/render-quality.js';
const THREE=await import('three');
const materials=()=>Object.fromEntries(['cream','ochre','brick','stone','clay','slate','floor','wood','metal','door','trim','frame','shutter','dark','glass'].map(x=>[x,new THREE.MeshStandardMaterial()]));
test('V4.1 actual merged gables stay in their end planes on both sides',()=>{
  const scene=new THREE.Scene(),mats=materials(),roots=buildVillage(scene,mats);
  for(const name of ['northwest-farm','southeast-house']){
    const b=BUILDINGS.find(x=>x.id===name),root=roots.find(x=>x.name===name);
    const walls=root.children.find(x=>x.material===mats[b.finish]);
    const p=walls.geometry.attributes.position,seen=new Set();
    for(let i=0;i<p.count;i++){
      const y=p.getY(i),x=p.getX(i),z=p.getZ(i);
      if(y<b.h+.05)continue;
      assert.ok(Math.abs(Math.abs(x)-b.w/2)<.14,name+' wedge '+[x,y,z]);
      assert.ok(Math.abs(z)<=b.d/2+.001);
      assert.ok(y<=b.h+b.rise+.001);
      seen.add(Math.sign(x));
    }
    assert.deepEqual([...seen].sort(),[-1,1]);
  }
});
test('V4.1 all intact and destroyed architecture remains inside roof and porch envelope',()=>{
  const scene=new THREE.Scene(),mats=materials(),roots=buildVillage(scene,mats);
  damageVillageBuilding(scene,roots,'east-cottage',mats);
  for(const root of roots){
    const b=BUILDINGS.find(x=>x.id===root.name);
    for(const mesh of root.children){
      const p=mesh.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        assert.ok(Math.abs(p.getX(i))<=b.w/2+.65,b.id+' x');
        assert.ok(Math.abs(p.getZ(i))<=b.d/2+.86,b.id+' z');
        assert.ok(p.getY(i)<=b.h+b.rise+1.6,b.id+' y');
      }
    }
  }
});
test('foundation and curb contact mask is finite, local and aligned with rotated real footprints',()=>{
  for(const b of BUILDINGS){
    const c=Math.cos(b.yaw),s=Math.sin(b.yaw),x=b.x+(b.w*.5+.15)*c,z=b.z-(b.w*.5+.15)*s;
    assert.ok(groundContact(x,z)>.40,b.id);
  }
  assert.ok(groundContact(100,100)<.01);
  assert.ok(groundContact(0,0)<.01);
  for(let x=-70;x<=70;x+=2.5)for(let z=-70;z<=70;z+=2.5){
    const c=groundContact(x,z),w=woodlandCover(x,z);
    assert.ok(Number.isFinite(c)&&c>=0&&c<=.60);
    assert.ok(Number.isFinite(w)&&w>=0&&w<=1);
    if(roadDist(x,z)<3)assert.ok(w<.001);
  }
});
test('grass blade geometry is shorter, finer, non-white and within seven-blade budget',()=>{
  const g=makeGrassGeometry(2026,7),p=g.attributes.position,col=g.attributes.color;
  assert.equal(g.index.count/3,21);
  assert.ok(Math.max(...Array.from({length:p.count},(_,i)=>p.getY(i)))<.28);
  assert.ok(Math.max(...col.array)<.35);
  assert.ok(col.array.every(Number.isFinite));
});
test('new terrain detail and contact hooks present in every standard material profile',()=>{
  for(const profile of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,profile);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    mat.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/vGroundContact=aGroundContact/);
    for(const marker of ['itFractures','itAggregateFine','itWorn','itGrassGrain','itContact'])assert.ok(shader.fragmentShader.includes(marker),marker);
    assert.equal(shader.fragmentShader.includes('#define IT_PACKED_ARM'),profile.arm);
  }
});
test('architecture weather modes use distinct cache keys and derivative normal only for appropriate surfaces',()=>{
  const opts=[{}, {roof:true}, {plaster:true}, {ground:true}, {interior:true}];
  const keys=new Set();
  for(const opt of opts){
    const m=weatherArchitecture(new THREE.MeshStandardMaterial(),opt);
    keys.add(m.customProgramCacheKey());
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    m.onBeforeCompile(shader);
    assert.equal(shader.fragmentShader.includes('vec3 itBGrad'),!!(opt.ground||opt.plaster));
  }
  assert.equal(keys.size,5);
});
