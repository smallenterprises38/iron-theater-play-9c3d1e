import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
const {SQUAD_LAYOUT,sampleInfantryMotion}=await import('../demo/infantry-motion.js');
import {attachTerrainMaterial} from '../demo/terrain-material.js';
import {PROFILES} from '../demo/render-quality.js';
const {makeBattleEffectTextures,makeRuinFire}=await import('../demo/battle-effects.js');
const THREE=await import('three');
test('V45 distinct presentation stances, asymmetrical layout and actual time-varying paths',()=>{
  const [runner,...rest]=SQUAD_LAYOUT;
  assert.deepEqual(rest.map(p=>p.stance),['kneel','prone','lean']);
  assert.equal(new Set(SQUAD_LAYOUT.map(p=>p.gear)).size,4);
  const seen=new Set(),positions=new Set();
  for(let i=0;i<1000;i++){
    const t=i*.01,p=sampleInfantryMotion(runner,t);seen.add(p.state);positions.add([p.x.toFixed(2),p.z.toFixed(2)].join(','));
    assert.ok([p.x,p.z,p.yaw,p.speed].every(Number.isFinite));
    assert.ok(p.x>=1.35-1e-8&&p.x<=2.55+1e-8&&p.z>=4.15-1e-8&&p.z<=5.25+1e-8);
    for(const s of rest)assert.ok(Math.hypot(p.x-s.x,p.z-s.z)>.95);
    assert.ok(p.state!=='watch'||p.speed===0);
  }
  assert.deepEqual([...seen],['watch','walk','rush']);assert.ok(positions.size>100);
  assert.deepEqual(sampleInfantryMotion(runner,0),sampleInfantryMotion(runner,10));
  assert.ok(sampleInfantryMotion(runner,6.1).speed>sampleInfantryMotion(runner,2).speed);
});
test('V45 every profile retains photographed layers, irregular field edges, wet puddles and broad shade',()=>{
  for(const profile of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,profile);
    const s={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};mat.onBeforeCompile(s);
    for(const term of ['itGrassAlt','itBare','itDry','itPoolSite','itPuddle','itCloudDapple','itWheelRut'])assert.ok(s.fragmentShader.includes(term));
    assert.match(s.fragmentShader,/roughnessFactor=mix\(roughnessFactor,.24,itPuddle/);
    assert.match(mat.customProgramCacheKey(),/v45/);
  }
});
test('V45 recessed ember uses warm soft alpha with transparent edges rather than saturated flat cards',()=>{
  const tex=makeBattleEffectTextures(),{data,width:w,height:h}=tex.ember.image;
  const get=(x,y,k=3)=>data[(y*w+x)*4+k];
  assert.ok(get(w>>1,h>>1)>130);assert.ok(get(0,h>>1)===0);
  assert.ok(get(w>>1,h>>1,1)>180&&get(w>>1,h>>1,2)>100);
  const scene=new THREE.Scene();makeRuinFire(scene,tex,'desktop',new THREE.Vector3());
  for(const s of scene.children.filter(o=>o.userData.effect==='recessed-ember')){
    assert.equal(s.material.map,tex.ember);assert.ok(s.material.opacity<.45&&s.material.depthTest);
  }
});
