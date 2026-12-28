import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, resolveQuality, renderPixelRatio, shadowMapSize, terrainAxis, particleSlot, makeRandom } from '../demo/render-quality.js';
import { attachTerrainMaterial } from '../demo/terrain-material.js';

test('explicit profile overrides device auto selection', () => {
  assert.equal(resolveQuality('desktop', {phoneUA:true}), 'desktop');
  assert.equal(resolveQuality('mobile', {width:5000}), 'mobile');
});
test('auto profile handles touch, memory and screen width', () => {
  assert.equal(resolveQuality('auto', {phoneUA:true}), 'mobile');
  assert.equal(resolveQuality('unknown', {coarse:true,touchPoints:2}), 'mobile');
  assert.equal(resolveQuality('auto', {deviceMemory:4}), 'mobile');
  assert.equal(resolveQuality('auto', {width:900}), 'balanced');
  assert.equal(resolveQuality('auto', {deviceMemory:8}), 'balanced');
  assert.equal(resolveQuality('auto', {width:1500}), 'desktop');
  assert.equal(resolveQuality('__proto__'), 'desktop');
});
test('pixel budgets hold across phone, tablet, desktop and 8K', () => {
  for (const profile of Object.values(PROFILES)) {
    for (const [w,h,dpr] of [[393,852,3],[1280,720,2],[2560,1440,1.5],[7680,4320,2]]) {
      const ratio=renderPixelRatio(w,h,dpr,profile);
      assert.ok(ratio>0 && ratio<=dpr && ratio<=profile.dprCap);
      assert.ok(Math.floor(w*ratio)*Math.floor(h*ratio)<=profile.maxPixels);
    }
    assert.equal(renderPixelRatio(320,200,NaN,profile),1);
  }
});
test('shadow sizes respect GPU texture size and power of two', () => {
  for (const profile of Object.values(PROFILES)) for (const cap of [512,1024,1800,4096,8192]) {
    const size=shadowMapSize(profile,cap);
    assert.ok(size<=cap && size<=profile.shadowSize);
    assert.ok(Number.isInteger(Math.log2(size)));
  }
});
test('terrain axes preserve bounds, exact transitions and local density', () => {
  for (const profile of Object.values(PROFILES)) {
    const axis=terrainAxis(110,26,profile.terrainInnerStep,profile.terrainOuterStep);
    assert.equal(axis[0],-110); assert.equal(axis.at(-1),110);
    assert.equal(axis.filter(x=>x===-26).length,1); assert.equal(axis.filter(x=>x===26).length,1);
    for(let i=1;i<axis.length;i++){
      const gap=axis[i]-axis[i-1];
      assert.ok(gap>0); assert.ok(gap<=(axis[i-1]>=-26&&axis[i]<=26?profile.terrainInnerStep:profile.terrainOuterStep)+1e-10);
    }
  }
  assert.throws(()=>terrainAxis(110,26,0,2),RangeError);
});
test('profiles progressively reduce heavy features and geometry', () => {
  const {desktop:d,balanced:b,mobile:m}=PROFILES;
  assert.ok(d.maxPixels>b.maxPixels&&b.maxPixels>m.maxPixels);
  assert.ok(d.particleLimit>b.particleLimit&&b.particleLimit>m.particleLimit);
  assert.ok(d.terrainInnerStep<b.terrainInnerStep&&b.terrainInnerStep<m.terrainInnerStep);
  assert.equal(m.ao,false); assert.equal(m.bloom,false); assert.equal(m.arm,false);
});
test('ambient particles cannot consume reserved combat capacity', () => {
  for (const p of Object.values(PROFILES)) {
    const particles=Array.from({length:p.particleLimit-p.particleReserve},()=>({priority:0,age:1,life:2}));
    assert.equal(particleSlot(particles,0,p),-2);
    assert.equal(particleSlot(particles,1,p),-1);
  }
});
test('combat particles evict older low-priority particles, never equal priority', () => {
  const profile={particleLimit:3,particleReserve:1};
  const particles=[{priority:0,age:1,life:4},{priority:1,age:3,life:4},{priority:0,age:2,life:3}];
  assert.equal(particleSlot(particles,2,profile),2);
  assert.equal(particleSlot(particles,1,profile),2);
  assert.equal(particleSlot(particles,0,profile),-2);
  assert.equal(particleSlot(particles.map(p=>({...p,priority:2})),2,profile),-2);
});
test('seeded cosmetics reproduce the same sequence', () => {
  const seq=s=>Array.from({length:50},makeRandom(s));
  assert.deepEqual(seq(123),seq(123)); assert.notDeepEqual(seq(123),seq(124));
  assert.ok(seq(123).every(n=>n>=0&&n<1));
});
function shaderStub() {
  return { uniforms:{}, vertexShader:'#include <common>\n#include <begin_vertex>', fragmentShader:['common','map_fragment','roughnessmap_fragment','normal_fragment_maps','aomap_fragment'].map(x=>'#include <'+x+'>').join('\n') };
}
const textures=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,x+y])));
test('terrain patch keeps normal, colour, roughness and AO on same layer weights', () => {
  const shader=shaderStub(), mat=attachTerrainMaterial({},textures,PROFILES.desktop);
  mat.onBeforeCompile(shader);
  for (const token of ['itGrass/=itSum','uGrassN','itTangent','roughnessFactor','indirectDiffuse','IT_PACKED_ARM']) assert.ok(shader.fragmentShader.includes(token),token);
  assert.equal(shader.uniforms.uGrassA.value,'grassA');
  assert.equal(shader.uniforms.uCobbleN.value,'cobbleN');
  assert.ok(shader.vertexShader.includes('aSplat'));
});
test('mobile variant omits ARM uniforms and uses a separate shader cache key', () => {
  const shader=shaderStub(), mobile=attachTerrainMaterial({},textures,PROFILES.mobile);
  mobile.onBeforeCompile(shader);
  assert.ok(!shader.fragmentShader.includes('#define IT_PACKED_ARM'));
  assert.ok(!('uGrassA' in shader.uniforms));
  assert.notEqual(mobile.customProgramCacheKey(),attachTerrainMaterial({},textures,PROFILES.desktop).customProgramCacheKey());
});
test('missing upstream shader chunks fail loudly', () => {
  const shader=shaderStub(); shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>','');
  assert.throws(()=>attachTerrainMaterial({},textures,PROFILES.desktop).onBeforeCompile(shader),/normal_fragment_maps/);
});
