import test from 'node:test';
import assert from 'node:assert/strict';
import './local-three-loader.mjs';
const {sampleSmokePlume}=await import('../demo/smoke-plume.js');
const {makeCutoutNormalMaterial,installCutoutAwareAO}=await import('../demo/cutout-ao.js');
const {prepareMagazineProp,updateMagazineProp}=await import('../demo/magazine-prop.js');
const {SQUAD_LAYOUT,nextActionTime,sampleInfantryPerformance}=await import('../demo/infantry-motion.js');
import {assertV48Pose} from './v48_pose_checks.mjs';
const T=await import('three');

test('V48 plume expands, drifts consistently without rotating centre, then fades',()=>{
  for(const kind of ['ruin','horizon']){
    const a=sampleSmokePlume(.12,0,kind),b=sampleSmokePlume(.5,0,kind),c=sampleSmokePlume(.91,0,kind);
    assert.ok(a.width<b.width&&b.width<c.width&&c.width>a.width*(kind==='horizon'?1.65:2.2));
    assert.ok(a.x>b.x&&b.x>c.x&&a.z>b.z&&b.z>c.z);
    assert.ok(a.y<b.y&&b.y<c.y&&c.opacity<b.opacity&&a.aspect<1.3);
    assert.equal(sampleSmokePlume(1,0,kind).opacity,0);
    if(kind==='horizon'){assert.ok(sampleSmokePlume(0,0,kind).width>=12);assert.ok(sampleSmokePlume(0,0,kind).opacity>=.18);}
  }
});
test('V48 normal G-buffer uses the same cutout texture, cutoff and UV transform as foliage',()=>{
  const map=new T.Texture(),src=new T.MeshStandardMaterial({map,alphaTest:.32,side:T.DoubleSide});
  const m=makeCutoutNormalMaterial(src,new T.MeshNormalMaterial());
  const s={uniforms:{},vertexShader:T.ShaderLib.normal.vertexShader,fragmentShader:T.ShaderLib.normal.fragmentShader};
  m.onBeforeCompile(s);
  assert.equal(s.uniforms.itCutoutMap.value,map);assert.equal(s.uniforms.itCutoutAlpha.value,.32);
  assert.equal(s.uniforms.itCutoutTransform.value,map.matrix);assert.equal(m.side,T.DoubleSide);
  assert.ok(s.vertexShader.includes('itCutoutUV=(itCutoutTransform*vec3(uv,1.0)).xy'));
  assert.ok(s.fragmentShader.includes('uniform sampler2D itCutoutMap;'));
  assert.ok(s.fragmentShader.includes('if(texture2D(itCutoutMap,itCutoutUV).a<itCutoutAlpha)discard;'));
});
test('V48 normal pass respects cutout, skips blended planes, restores state even when render throws',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),background=new T.Texture();scene.background=background;
  const geom=new T.PlaneGeometry(),leafMat=new T.MeshStandardMaterial({map:new T.Texture(),alphaTest:.3,side:T.DoubleSide}),decalMat=new T.MeshBasicMaterial({transparent:true}),solidMat=new T.MeshStandardMaterial();
  const leaf=new T.Mesh(geom,leafMat),decal=new T.Mesh(geom,decalMat),solid=new T.Mesh(geom,solidMat);scene.add(leaf,decal,solid);
  const pass={scene,camera,normalMaterial:new T.MeshNormalMaterial(),renderOverride(){throw Error('wrong pass');},dispose(){}};
  const color=new T.Color(0x123456);let alpha=.4;
  const renderer={autoClear:true,getClearColor:x=>x.copy(color),getClearAlpha:()=>alpha,setClearColor:c=>color.set(c),setClearAlpha:a=>alpha=a,setRenderTarget(){},clear(){},render(){
    assert.notEqual(leaf.material,pass.normalMaterial);assert.equal(solid.material,pass.normalMaterial);
    assert.equal(decal.visible,false);assert.equal(scene.background,null);assert.equal(scene.overrideMaterial,null);throw Error('test render failure');
  }};
  installCutoutAwareAO(pass);
  assert.throws(()=>pass.renderOverride(renderer,pass.normalMaterial,{},0x7777ff,1),/test render failure/);
  assert.equal(leaf.material,leafMat);assert.equal(solid.material,solidMat);assert.equal(decal.visible,true);assert.equal(scene.background,background);
  assert.equal(renderer.autoClear,true);assert.equal(alpha,.4);assert.equal(color.getHex(),0x123456);pass.dispose();
});
test('V48 magazine pieces remain the original meshes and reseat exactly after visual motion',()=>{
  const w=new T.Group();for(const n of ['geometry_11','geometry_17']){const p=new T.Mesh(new T.BoxGeometry());p.name=n;p.position.set(1,2,3);w.add(p);}
  const orig=w.children.slice(),g=prepareMagazineProp(w);assert.deepEqual(g.children,orig);assert.equal(g.position.length(),0);
  assert.equal(updateMagazineProp(g,.5),1);assert.ok(g.position.length()>.13);
  assert.equal(updateMagazineProp(g,.95),0);assert.equal(g.position.length(),0);assert.ok(Math.abs(g.rotation.x)+Math.abs(g.rotation.y)+Math.abs(g.rotation.z)===0);
});
test('V48 all four actors can reach high cover, energetic rush, independent reload stages',()=>{
  for(const cfg of SQUAD_LAYOUT){
    let t=nextActionTime(cfg,0,'cover');assert.ok(sampleInfantryPerformance(cfg,t).cover>=.98);
    t=nextActionTime(cfg,t,'rush');assert.ok(sampleInfantryPerformance(cfg,t).speed>=1.5);
    for(const phase of [.11,.5,.89]){
      t=nextActionTime(cfg,t,'reload',phase);assert.ok(Math.abs(sampleInfantryPerformance(cfg,t).reloadPhase-phase)<=.025);
    }
  }
});
test('V48 measured-pose guard rejects an upright cover, stroll and seated reload',()=>{
  const visual={cover:1,chestHeight:1,hipHeight:.8,headHeight:1.5,muzzleHeight:1,speed:.6,torsoLean:.03,footStride:.2,rifleDirection:[0,0,1],minFoot:.1,reloadPhase:.5,magazineDisplacement:0,magazineOffset:0,magazineHandDistance:.3};
  for(const action of ['cover','rush','reload'])assert.throws(()=>assertV48Pose({action,visual},.339),/measured pose regression/);
});
