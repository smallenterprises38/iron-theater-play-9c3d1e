import * as THREE from 'three';
import {solveLimb} from './unit-presentation.js';

// Authored presentation loop only. No simulation entities, orders or AI.
export const SQUAD_LAYOUT=Object.freeze([
  {x:1.55,z:4.35,yaw:2.55,role:'pointman',anim:'walk',speed:1,pathA:[1.55,4.35],pathB:[2.55,5.25],pathC:[1.35,4.15],gear:'radio'},
  {x:3.55,z:3.55,yaw:2.80,role:'rifleman',pose:'crouch',stance:'kneel',speed:0,gear:'roll'},
  {x:4.95,z:4.85,yaw:2.95,role:'cover',pose:'low-cover',stance:'prone',speed:0,gear:'light'},
  {x:6.25,z:3.70,yaw:2.53,role:'support',pose:'brace',stance:'lean',speed:0,gear:'pouch'},
]);
const smooth=x=>x*x*(3-2*x);
const mix=(a,b,t)=>a+(b-a)*t;
export function sampleInfantryMotion(cfg,time){
  if(!cfg.pathA)return {x:cfg.x,z:cfg.z,yaw:cfg.yaw,state:cfg.stance,speed:0};
  const t=((time%10)+10)%10;
  const phases=[[0,1.1,cfg.pathA,cfg.pathA,'watch'],[1.1,3.2,cfg.pathA,cfg.pathB,'walk'],[3.2,5.5,cfg.pathB,cfg.pathB,'watch'],[5.5,6.65,cfg.pathB,cfg.pathC,'rush'],[6.65,8.5,cfg.pathC,cfg.pathC,'watch'],[8.5,10,cfg.pathC,cfg.pathA,'walk']];
  const [a,b,p,q,state]=phases.find(v=>t<v[1])??phases[0], k=(t-a)/(b-a), s=smooth(k);
  return {x:mix(p[0],q[0],s),z:mix(p[1],q[1],s),yaw:state==='watch'?cfg.yaw:Math.atan2(q[0]-p[0],q[1]-p[1]),state,speed:Math.hypot(q[0]-p[0],q[1]-p[1])*6*k*(1-k)/(b-a)};
}
export function resetInfantryPose(unit){
  for(const p of unit.restPose){p.bone.position.copy(p.pos);p.bone.quaternion.copy(p.q);p.bone.scale.copy(p.scale);}
  unit.model.position.copy(unit.modelBase.position);unit.model.quaternion.copy(unit.modelBase.quaternion);
}
export function applyInfantryStance(unit,state,time){
  resetInfantryPose(unit);
  const b=unit.bones, h=b.Hips;if(!h)return;
  const breath=Math.sin(time*2.15+unit.phase);
  if(state==='prone'){
    // Whole rig horizontal; keeping its original silhouette and proportion.
    unit.model.rotateX(1.40);
    unit.model.position.y+=.13;
    unit.model.position.z-=.78;
    if(b.Head)b.Head.rotateX(-.68);
    unit.root.updateMatrixWorld(true);
    return;
  }
  const kneel=state==='kneel',lean=state==='lean';
  h.position.y-=(kneel?47:lean?12:9)+breath*.58;
  if(lean){
    h.position.x+=6.5;
    b.Spine?.rotateZ(-.13);
    b.Spine?.rotateX(.10);
  } else if(kneel)b.Spine?.rotateX(.06);
  unit.root.updateMatrixWorld(true);
  for(const [side,x,z,y,pz,py] of kneel?[
    ['Left',.17,.40,.13,.78,.26],['Right',-.17,-.38,.13,.03,.13]
  ]:[['Left',.16,.19,.13,.80,.42],['Right',-.20,-.23,.13,.72,.44]]){
    const upper=b[side+'UpLeg'],lower=b[side+'Leg'],foot=b[side+'Foot'];if(!upper||!lower||!foot)continue;
    const fq=foot.getWorldQuaternion(new THREE.Quaternion());
    solveLimb(upper,lower,foot,unit.root.localToWorld(new THREE.Vector3(x,y,z)),unit.root.localToWorld(new THREE.Vector3(x*1.35,py,pz)));
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(fq));foot.updateWorldMatrix(true,true);
  }
}
export function addInfantryGear(unit){
  const bone=unit.bones.Spine2??unit.bones.Spine1??unit.bones.Spine;
  if(!bone||unit.cfg.gear==='light')return 0;
  unit.root.updateMatrixWorld(true);
  const y=unit.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3())).y;
  const g=new THREE.Group(),fabric=new THREE.MeshStandardMaterial({color:0x52533a,roughness:.96}),strap=new THREE.MeshStandardMaterial({color:0x303626,roughness:1});
  const part=(geo,mat,x,dy,z,rz=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y+dy,z);m.rotation.z=rz;m.castShadow=true;g.add(m);};
  if(unit.cfg.gear==='radio'){
    part(new THREE.BoxGeometry(.115,.19,.09),fabric,-.23,.04,-.13);
    part(new THREE.CylinderGeometry(.006,.009,.42,5),strap,-.23,.31,-.13);
  } else if(unit.cfg.gear==='roll'){
    part(new THREE.CapsuleGeometry(.064,.25,3,7),fabric,0,-.14,-.27,Math.PI/2);
    for(const x of [-.10,.10])part(new THREE.CylinderGeometry(.067,.067,.024,8),strap,x,-.14,-.27,Math.PI/2);
  } else {
    part(new THREE.CapsuleGeometry(.072,.10,3,7),fabric,.22,-.16,-.02);
  }
  unit.root.add(g);unit.root.updateMatrixWorld(true);bone.attach(g);return g.children.length;
}
