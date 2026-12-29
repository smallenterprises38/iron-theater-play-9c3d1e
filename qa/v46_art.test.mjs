import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
const {makeFoliageAtlas}=await import('../demo/foliage-atlas.js');
const {SQUAD_LAYOUT,sampleInfantryPerformance,resolveInfantryBones,MIXAMO_BONES}=await import('../demo/infantry-motion.js');
import {attachTerrainMaterial} from '../demo/terrain-material.js';
const {makeBattleSky}=await import('../demo/atmosphere.js');
import {PROFILES} from '../demo/render-quality.js';
const THREE=await import('three');

test('V46 original species-specific foliage has different silhouettes, pigment, and open alpha',()=>{
  const results=[];
  for(let sp=0;sp<4;sp++){
    const tex=makeFoliageAtlas(sp,2026),a=tex.image.data;
    let opaque=0,partial=0,red=0,green=0,blue=0;
    for(let i=0;i<a.length;i+=4){if(a[i+3]>90){opaque++;red+=a[i];green+=a[i+1];blue+=a[i+2];}if(a[i+3]>0&&a[i+3]<255)partial++;}
    const coverage=opaque/(a.length/4);
    assert.ok(coverage>.065&&coverage<.65,coverage);assert.ok(partial>100);
    assert.ok(tex.generateMipmaps);assert.equal(tex.colorSpace,THREE.SRGBColorSpace);
    results.push([tex.name,Math.round(red/opaque),Math.round(green/opaque),Math.round(blue/opaque),coverage]);
    assert.deepEqual(makeFoliageAtlas(sp,2026).image.data,a);
  }
  assert.equal(new Set(results.map(r=>r.slice(1,4).join(','))).size,4);
  console.log('Foliage cutout coverage',results);
});
test('V46 authored full-squad cycle includes every action and varied time/position',()=>{
  for(const cfg of SQUAD_LAYOUT){
    const actions=new Set(),poses=new Set();let reload=0,cover=0;
    for(let i=0;i<1200;i++){
      const p=sampleInfantryPerformance(cfg,i*.01);
      actions.add(p.action);poses.add([p.x.toFixed(2),p.z.toFixed(2)].join(','));
      assert.ok([p.x,p.z,p.yaw,p.speed,p.cover,p.reload].every(Number.isFinite));
      assert.ok(p.cover>=0&&p.cover<=1&&p.reload>=0&&p.reload<=1);
      reload=Math.max(reload,p.reload);cover=Math.max(cover,p.cover);
    }
    assert.ok(['aim','fire','reload','rush','cover','walk'].every(a=>actions.has(a)));assert.ok(poses.size>20&&reload>.95&&cover>.7);
  }
});
test('V46 canonical skeleton resolver accepts Mixamo prefix and current spine aliases',()=>{
  const group=new THREE.Group();
  for(const name of MIXAMO_BONES){const b=new THREE.Bone();b.name=name==='Spine1'?'Spine01':name==='Spine2'?'Spine02':'mixamorig:'+name;group.add(b);}
  const bones=resolveInfantryBones(group);
  assert.deepEqual(Object.keys(bones),MIXAMO_BONES);
});
test('V46 puddle shader uses shared sky, reflective ray, waterline, low roughness and road spills',()=>{
  for(const p of Object.values(PROFILES)){
    const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));tex.sky=new THREE.Texture();
    const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,p);
    const s={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};mat.onBeforeCompile(s);
    assert.equal(s.uniforms.uPuddleSky.value,tex.sky);
    for(const term of ['itWaterline','itWaterAA','itPuddleReflection','reflect(-itEye','itFresnel','itSpillTongues','outgoingLight=mix(outgoingLight'])assert.ok(s.fragmentShader.includes(term),term);
  }
});
test('V46 sky is deterministic and has defined, contrasting cloud edges',()=>{
  const a=makeBattleSky('mobile',2026).image,b=makeBattleSky('mobile',2026).image;
  assert.deepEqual(a.data,b.data);
  let edge=0;for(let j=Math.floor(a.height*.5);j<Math.floor(a.height*.66);j++)for(let i=1;i<a.width;i++){const k=(j*a.width+i)*4;if(Math.abs(a.data[k]-a.data[k-4])>13)edge++;}
  assert.ok(edge>75,edge);
});
