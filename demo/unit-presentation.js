import * as THREE from 'three';
// Calibrated against the supplied Abrams GLB, whose meshes are named Object_N.
// Names checked in the asset test rather than guessed from material labels.
const TURRET_PARTS=['Object_3','Object_4','Object_6','Object_13','Object_16','Object_17','Object_18','Object_23','Object_28'];
export function calibrateVehicleMaterials(root){
  const cache=new Map();
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert(), bounds=new THREE.Box3();
  root.traverse(o=>{
    if(!o.isMesh||!o.geometry)return;
    o.geometry.computeBoundingBox();
    bounds.union(o.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(o.matrixWorld)));
  });
  const minY=Number.isFinite(bounds.min.y)?bounds.min.y:0;
  const height=Math.max(.1,Number.isFinite(bounds.max.y)?bounds.max.y-minY:1);
  // One uniform matrix per vehicle; translates the shader into chassis-root
  // space regardless of map slope, position, yaw or animated turret.
  const transform={value:inverse}, lower={value:minY}, span={value:height};

  root.traverse(o=>{
    if(!o.isMesh||!o.material)return;
    const convert=orig=>{
      if(cache.has(orig.uuid))return cache.get(orig.uuid);
      const mat=orig.clone(), name=mat.name.toLowerCase();
      // The supplied GLB contains KHR_materials_clearcoat. Setting roughness
      // alone does not remove that shiny extra layer.
      if('clearcoat' in mat){mat.clearcoat=0;mat.clearcoatMap=null;mat.clearcoatNormalMap=null;mat.clearcoatRoughnessMap=null;}
      if('sheen' in mat)mat.sheen=0;
      if('transmission' in mat)mat.transmission=0;
      mat.roughnessMap=null;mat.metalnessMap=null;
      mat.roughness=/glass|lens|optic/.test(name)?.57:/rubber|wheel|track/.test(name)?.97:.88;
      mat.metalness=/glass|lens|optic/.test(name)?.13:.035;
      mat.envMapIntensity=.27;
      if(mat.color)mat.color.multiply(new THREE.Color(0xe5dfcf));
      const prev=mat.onBeforeCompile;
      mat.customProgramCacheKey=()=> 'it-v42-vehicle-grime-v45';
      mat.onBeforeCompile=shader=>{
        prev.call(mat,shader);
        shader.uniforms.itVehicleWorldToRoot=transform;
        shader.uniforms.itVehicleMinY=lower;
        shader.uniforms.itVehicleHeight=span;
        shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform mat4 itVehicleWorldToRoot;\nvarying vec3 itPartPosition;').replace('#include <begin_vertex>','#include <begin_vertex>\nitPartPosition=(itVehicleWorldToRoot*modelMatrix*vec4(transformed,1.0)).xyz;');
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
uniform float itVehicleMinY;
uniform float itVehicleHeight;
varying vec3 itPartPosition;
float itGrimeNoise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  float a=fract(sin(dot(i,vec2(127.1,311.7)))*43758.5453);
  float b=fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5453);
  float c=fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5453);
  float d=fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5453);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}`).replace('#include <color_fragment>',`#include <color_fragment>
float itLevel=(itPartPosition.y-itVehicleMinY)/itVehicleHeight;
float itStreak=itGrimeNoise(itPartPosition.xz*4.5+vec2(itPartPosition.y*.6));
float itSpeckle=itGrimeNoise(itPartPosition.xz*22.0+vec2(itPartPosition.y*4.0));
float itDust=(1.0-smoothstep(.10,.51,itLevel+(itStreak-.5)*.11))*(.24+.38*itStreak);
float itMud=(1.0-smoothstep(.04,.31,itLevel+(itSpeckle-.5)*.12))*(.35+.40*itSpeckle);
// Finer root-relative paint grain and dried mud in the running gear;
 // keep the imported camo and normal maps intact.
float itPaintGrain=itGrimeNoise(itPartPosition.xz*51.0+vec2(itPartPosition.y*30.0));
float itScuffed=smoothstep(.70,.94,itGrimeNoise(itPartPosition.xy*18.0+itPartPosition.z*.8))*smoothstep(.54,.91,itPaintGrain);
diffuseColor.rgb*=.84+.30*itPaintGrain;
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.22,.18),itScuffed*.25*(1.0-itMud));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.158,.092),itDust);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.062,.037),itMud);
`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor*.85+itPaintGrain*.15+itDust*.14+itMud*.07-itScuffed*.18,.48,1.0);
`);
      };
      cache.set(orig.uuid,mat);return mat;
    };
    o.material=Array.isArray(o.material)?o.material.map(convert):convert(o.material);
    const previous=o.onBeforeRender;
    o.onBeforeRender=function(...args){
      root.updateWorldMatrix(true,false);transform.value.copy(root.matrixWorld).invert();previous?.apply(this,args);
    };
    o.castShadow=true;o.receiveShadow=true;
  });
}
export function attachAbramsTurret(root){
  root.updateMatrixWorld(true);
  const parts=TURRET_PARTS.map(n=>root.getObjectByName(n));
  if(parts.some(o=>!o?.isMesh))throw new Error('Unsupported Abrams mesh revision; turret calibration cannot proceed');
  const gun=root.getObjectByName('Object_13');
  const inverse=root.matrixWorld.clone().invert();
  // The actual gun's leading vertices determine aperture centre in root coords.
  const transform=inverse.clone().multiply(gun.matrixWorld),p=gun.geometry.attributes.position;
  const points=[];let z=-Infinity;
  for(let i=0;i<p.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(transform);
    points.push(v);z=Math.max(z,v.z);
  }
  const muzzle=new THREE.Vector3();let n=0;
  for(const v of points)if(v.z>=z-.045){muzzle.add(v);n++;}
  if(n<3||!Number.isFinite(z))throw new Error('Cannot locate barrel endpoint');
  muzzle.multiplyScalar(1/n);muzzle.z=z+.025;
  // Pivot at measured turret body midpoint, not floor-level origin.
  const turret=new THREE.Group();turret.name='calibrated-turret';
  turret.position.set(-.04,2.13,-.30);root.add(turret);root.updateMatrixWorld(true);
  for(const part of parts)turret.attach(part);
  root.updateMatrixWorld(true);
  const muzzleLocal=turret.worldToLocal(root.localToWorld(muzzle.clone()));
  return {turret,muzzleLocal,parts:parts.length};
}
export function weaponMuzzle(weapon){
  // Supplied cosmetic carbine faces +Z; measured endpoint and bore center.
  weapon.updateWorldMatrix(true,false);
  return {origin:weapon.localToWorld(new THREE.Vector3(0,.038,.648)),
    direction:new THREE.Vector3(0,0,1).transformDirection(weapon.matrixWorld)};
}
const tmpQ=new THREE.Quaternion(), parentQ=new THREE.Quaternion(), cur=new THREE.Vector3(),des=new THREE.Vector3();
function rotateTo(bone,from,to){
  if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)return;
  tmpQ.setFromUnitVectors(from.normalize(),to.normalize());
  bone.parent.getWorldQuaternion(parentQ);
  bone.quaternion.premultiply(parentQ.clone().invert().multiply(tmpQ).multiply(parentQ));
  bone.updateWorldMatrix(true,true);
}
export function solveLimb(upper,lower,end,target,pole){
  const a=upper.getWorldPosition(new THREE.Vector3()),b=lower.getWorldPosition(new THREE.Vector3()),c=end.getWorldPosition(new THREE.Vector3());
  const l1=a.distanceTo(b),l2=b.distanceTo(c),delta=target.clone().sub(a);
  const d=THREE.MathUtils.clamp(delta.length(),Math.abs(l1-l2)+.002,l1+l2-.003);
  if(l1<.001||l2<.001||delta.lengthSq()<1e-10)return;
  delta.normalize();const bend=pole.clone().sub(a);bend.addScaledVector(delta,-bend.dot(delta));
  if(bend.lengthSq()<1e-6)bend.set(0,0,1);bend.normalize();
  const along=(l1*l1+d*d-l2*l2)/(2*d),height=Math.sqrt(Math.max(0,l1*l1-along*along));
  const joint=a.clone().addScaledVector(delta,along).addScaledVector(bend,height);
  rotateTo(upper,cur.subVectors(b,a),des.subVectors(joint,a));
  lower.getWorldPosition(b);end.getWorldPosition(c);
  rotateTo(lower,cur.subVectors(c,b),des.subVectors(target,b));
}
export function captureRestPose(bones){
  return Object.values(bones).map(b=>({bone:b,pos:b.position.clone(),q:b.quaternion.clone(),scale:b.scale.clone()}));
}
export function applyCoverPose(unit,pose='crouch',phase=0){
  if(!unit.restPose||!unit.bones.Hips)return;
  for(const p of unit.restPose){p.bone.position.copy(p.pos);p.bone.quaternion.copy(p.q);p.bone.scale.copy(p.scale);}
  const b=unit.bones,h=b.Hips;
  // Rig is in centimetres below Armature, but presentation root is metres.
  h.position.y-=(pose==='low-cover'?37:pose==='crouch'?25:7)+Math.sin(phase)*.7;
  unit.root.updateMatrixWorld(true);
  const leftZ=pose==='low-cover'?.16:.20,rightZ=pose==='low-cover'?-.23:-.12;
  for(const [side,x,z] of [['Left',.17,leftZ],['Right',-.17,rightZ]]){
    const thigh=b[side+'UpLeg'],shin=b[side+'Leg'],foot=b[side+'Foot'];if(!thigh||!shin||!foot)continue;
    const footQ=foot.getWorldQuaternion(new THREE.Quaternion());
    const target=unit.root.localToWorld(new THREE.Vector3(x,.13,z));
    const pole=unit.root.localToWorld(new THREE.Vector3(x*1.35,.43,.85));
    solveLimb(thigh,shin,foot,target,pole);
    foot.parent.getWorldQuaternion(parentQ);foot.quaternion.copy(parentQ.invert().multiply(footQ));foot.updateWorldMatrix(true,true);
  }
}
