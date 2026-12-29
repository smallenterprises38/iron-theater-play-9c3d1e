// Run: node qa/v4_offline_assembly.mjs [desktop|balanced|mobile] [optional output directory]
// Real Three r170 loads every supplied GLB, constructs the full demo scene,
// evaluates the rig and animation, validates finite geometry and scene budget.
// No browser or actual WebGL rendering; the renderer/DOM are intentionally mocked.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.IRON_OFFLINE_ASSEMBLY='1';
await import('./local-three-loader.mjs');
const THREE=await import('three');
const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
const {RGBELoader}=await import('three/addons/loaders/RGBELoader.js');
const root=fileURLToPath(new URL('../',import.meta.url));
const quality=process.argv[2]||'desktop', output=process.argv[3]?path.resolve(process.argv[3]):null, modelPreset=process.env.IRON_MODELS||'';
if(!['desktop','balanced','mobile'].includes(quality))throw new Error('Invalid quality');
if(output)await fs.mkdir(output,{recursive:true});
const els=new Map();
const el=()=>({style:{},classList:{add(){},toggle(){},remove(){}},addEventListener(){},appendChild(){},setAttribute(){},textContent:'',value:''});
globalThis.document={getElementById(id){if(!els.has(id))els.set(id,el());return els.get(id);},querySelectorAll:()=>[]};
globalThis.window={innerWidth:1280,innerHeight:720,devicePixelRatio:1,addEventListener(){}};
globalThis.location={search:'?qa=1&quality='+quality+'&seed=2026'+(modelPreset?'&models='+modelPreset:''),href:'http://localhost/demo.html?qa=1',assign(){}};
globalThis.matchMedia=()=>({matches:false});
globalThis.requestAnimationFrame=()=>1;
globalThis.self=globalThis;
globalThis.Image=class {set src(v){this.height=1;this.width=1;queueMicrotask(()=>this.onload?.());}};
let imageId=0;
globalThis.createImageBitmap=async blob=>{
  const image={width:4,height:4,close(){}};
  if(output){
    const ext=blob.type.includes('webp')?'webp':blob.type.includes('jpeg')?'jpg':'png';
    const target=path.join(output,'embedded-'+imageId+++'.'+ext);
    await fs.writeFile(target,Buffer.from(await blob.arrayBuffer()));image.previewPath=target;
  }
  return image;
};
GLTFLoader.prototype.load=function(url,success,progress,fail){
  fs.readFile(path.join(root,url)).then(b=>this.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).then(success,fail);
};
THREE.TextureLoader.prototype.load=function(url,success,progress,fail){
  const filename=path.join(root,url),tex=new THREE.Texture({width:4,height:4,previewPath:filename});
  fs.access(filename).then(()=>success(tex),fail);return tex;
};
RGBELoader.prototype.load=function(url,success,progress,fail){
  const tex=new THREE.DataTexture(new Uint8Array([128,128,128,255]),1,1);
  fs.access(path.join(root,url)).then(()=>success(tex),fail);return tex;
};
await import('../demo/demo.js');
const start=Date.now();
while(!window.__DEMO__?.ready){
  if(els.get('loader-status')?.textContent?.startsWith('Error:'))throw new Error(els.get('loader-status').textContent);
  if(Date.now()-start>60000)throw new Error('assembly timeout');
  await new Promise(r=>setTimeout(r,20));
}
const demo=window.__DEMO__, data=demo.getSceneForTest();
demo.setCamera('village');demo.stepAndRender(.25);
const stats=demo.getStats(), diagnostics=demo.getVisualDiagnostics();
let invalid=0,meshes=0,triangles=0,skinned=0;
for(const scene of [data.scene,data.vfxScene]){
  scene.updateMatrixWorld(true);
  scene.traverse(o=>{if(!o.isMesh)return;meshes++;if(o.isSkinnedMesh)skinned++;
    const p=o.geometry.attributes.position;
    if(!p||!p.array.every(Number.isFinite)||!o.matrixWorld.elements.every(Number.isFinite))invalid++;
    triangles+=(o.geometry.index?.count||p.count)/3*(o.isInstancedMesh?o.count:1);
  });
}
const expectedTurretParts=stats.tankModelMode==='articulated'?5:9;
const skinnedOk=stats.modelPreset==='legacy'?skinned===4:skinned>=4;
if(invalid||stats.squadCount!==4||stats.ruinedBuildings!==1||stats.turretParts!==expectedTurretParts||stats.treeTriangles>250000||!(stats.triangles<1600000)||!skinnedOk)throw new Error(JSON.stringify({stats,invalid,skinned}));
console.log(JSON.stringify({quality,stats,diagnostics,meshes,triangles,skinned,invalid,mode:'assembly only; not GPU rendering'},null,2));
if(output){
  // Optional actual-scene geometry capture for a separate offline 3D inspection.
  const {exportScene}=await import('./v4_static_export.mjs');
  await exportScene(data.scene,data.camera,output);
}
if(['4.4','4.5','4.6','4.7','4.8'].includes(stats.artRevision)){
  const {inspectSmokeSightlines}=await import('./v44_visibility.mjs');
  data.camera.aspect=({desktop:1280/720,balanced:1024/768,mobile:852/393})[quality];data.camera.updateProjectionMatrix();
  for(const name of ['tank','squad']){
    demo.setCamera(name);demo.stepAndRender(0);
    const sight=inspectSmokeSightlines(data.scene,data.vfxScene,data.camera);
    console.log('V44 sightline '+name+' '+JSON.stringify(sight));
    if(sight.clearColumns.length<(quality==='desktop'?2:1)||sight.ruinClear<1)throw new Error('V4.4 smoke occlusion regression: '+JSON.stringify(sight));
  }
}
if(stats.artRevision==='4.5'){
  const seen=new Set(),positions=new Set();let grounded=true,shots=0, maxRecoil=0;
  for(let i=0;i<80;i++){
    demo.stepAndRender(.125);
    const poses=demo.getVisualDiagnostics().poses;seen.add(poses[0].state);positions.add(poses[0].position.map(x=>x.toFixed(2)).join(','));
    for(const p of poses){
      if(!p.hips.every(Number.isFinite)||!p.head.every(Number.isFinite)||p.feet.some(f=>!f.every(Number.isFinite)))grounded=false;
      shots=Math.max(shots,p.shots);maxRecoil=Math.max(maxRecoil,p.recoil);
    }
    const kneel=poses[1],prone=poses[2],lean=poses[3];
    if(kneel.hips[1]-kneel.position[1]>.58 || prone.head[1]-prone.position[1]>.55 || lean.head[1]-lean.position[1]<1.35)grounded=false;
  }
  if(!grounded||seen.size!==3||positions.size<10||shots===0||maxRecoil<=0||stats.infantryGearParts<4||Object.values(stats.treeSpecies).some(n=>n<1))throw Error('V45 motion QA failed '+JSON.stringify({seen:[...seen],positions:positions.size,grounded,shots,maxRecoil}));
  console.log('V45 motion QA PASS '+JSON.stringify({states:[...seen],positions:positions.size,grounded,shots,maxRecoil,species:stats.treeSpecies}));
}
if(['4.6','4.7','4.8'].includes(stats.artRevision)){
  const actions=Array.from({length:4},()=>new Set()), feet=Array.from({length:4},()=>new Set()), shots=[0,0,0,0];
  let maxSize=0,maxLife=0,maxRecoil=0,minFoot=Infinity,maxMovingFoot=-Infinity;
  for(let i=0;i<120;i++){
    demo.stepAndRender(.1);
    const current=demo.getStats(),poses=demo.getVisualDiagnostics().poses;
    maxSize=Math.max(maxSize,current.maxTransientSize);maxLife=Math.max(maxLife,current.maxTransientLife);
    poses.forEach((p,j)=>{
      actions[j].add(p.action);shots[j]=Math.max(shots[j],p.shots);maxRecoil=Math.max(maxRecoil,p.recoil);
      if(![...p.hips,...p.head,...p.feet.flat()].every(Number.isFinite))throw Error('Nonfinite pose');
      if(p.rigBones.length<20)throw Error('Missing canonical humanoid bones');
      const moving=p.state==='walk'||p.state==='rush';
      if(moving){const ground=Math.min(...p.feet.map(f=>f[1]-p.position[1]));minFoot=Math.min(minFoot,ground);maxMovingFoot=Math.max(maxMovingFoot,ground);feet[j].add(p.feet.flat().map(n=>n.toFixed(2)).join(','));}
    });
  }
  const motion={actions:actions.map(s=>[...s]),movingFrames:feet.map(s=>s.size),shots,maxRecoil,minFoot,maxMovingFoot,maxSize,maxLife};
  console.log('V46 motion & local dust '+JSON.stringify(motion));
  if(actions.some(s=>['aim','fire','reload','rush','cover','walk'].some(a=>!s.has(a)))||feet.some(s=>s.size<5)||shots.some(n=>n<1)||maxRecoil<=0||minFoot<-.12||maxMovingFoot>.35||maxSize>2.65||maxLife>1.5||stats.foliageAtlases!==4)throw Error('V46 performance/dust regression '+JSON.stringify(motion));
}
if(stats.artRevision==='4.8'){
  const {assertV48Pose}=await import('./v48_pose_checks.mjs');
  for(let actor=0;actor<4;actor++){
    const c=demo.captureSquadActionForTest('cover',actor);
    assertV48Pose(c,stats.bagHeight);
    console.log('V48 cover '+actor+' bag '+stats.bagHeight+' '+JSON.stringify(c.visual));
    const rush=demo.captureSquadActionForTest('rush',actor);
    assertV48Pose(rush,stats.bagHeight);
    console.log('V48 rush '+actor+' '+JSON.stringify(rush.visual));
    const rel=demo.captureSquadActionForTest('reload',actor);
    if(stats.hasMagazineProp)assertV48Pose(rel,stats.bagHeight);
    else if(!(rel.visual.muzzleHeight>=.10&&rel.visual.magazineOffset>.90))throw Error('Test-model reload pose failed '+JSON.stringify(rel.visual));
    console.log('V48 reload '+actor+' '+JSON.stringify(rel.visual));
  }
  for(const phase of [.11,.89]){
    const c=demo.captureSquadActionForTest('reload',0,{reloadPhase:phase,detail:true});
    if(stats.hasMagazineProp)assertV48Pose(c,stats.bagHeight);
    else if(!(c.visual.muzzleHeight>=.10))throw Error('Test-model reload endpoint failed '+JSON.stringify(c.visual));
    console.log('V48 reload endpoint '+JSON.stringify(c.visual));
  }
}
const beforeDamage=demo.getStats();
if(!demo.triggerDestruction()||demo.triggerDestruction()||demo.getStats().ruinedBuildings!==2)throw new Error('V4 structure state swap failed');
if(['4.7','4.8'].includes(stats.artRevision)){
  const actions=['aim','fire','reload','walk','rush','cover'],capture=actions.map(a=>demo.captureSquadActionForTest(a,0));
  if(capture.some((c,i)=>c.action!==actions[i]||c.time<=c.before||c.pose.some(v=>!Number.isFinite(v))||(i>0&&c.renderSerial<=capture[i-1].renderSerial))||new Set(capture.map(c=>JSON.stringify(c.pose))).size!==actions.length||capture[1].recoil<.4)throw Error('V47 action capture failed '+JSON.stringify(capture));
  console.log('V47 independent action seek, time, bone transforms PASS '+JSON.stringify(capture.map(({action,time,renderSerial,recoil})=>({action,time,renderSerial,recoil}))));
}
demo.triggerSalvo();demo.stepAndRender(.035);
const after=demo.getStats();
if(after.debris>after.debrisLimit||after.particles>after.particleLimit||after.buildings!==beforeDamage.buildings)throw new Error('V4 combat effects budget failed');
if(['4.3','4.4','4.5','4.6','4.7','4.8'].includes(beforeDamage.artRevision)){
  if(beforeDamage.architectureStyles!==8||beforeDamage.dormers!==3||beforeDamage.porches!==2||beforeDamage.distantSmokeColumns!==3||beforeDamage.ruinSmokePuffs!==({desktop:12,balanced:9,mobile:6}[quality])||after.cannonFlashActive<1)throw new Error('V4.3 presentation stats failed '+JSON.stringify(after));
  demo.stepAndRender(.27);
  if(demo.getStats().cannonFlashActive!==0)throw new Error('V4.3 cannon flash did not expire');
  console.log('V4.3 architectural, atmosphere and flash lifecycle: PASS (assembly only).');
}