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
  const phases=[[0,1.1,cfg.pathA,cfg.pathA,'watch'],[1.1,3.2,cfg.pathA,cfg.pathB,'walk'],[3.2,5.5,cfg.pathB,cfg.pathB,'watch'],[5.5,6.25,cfg.pathB,cfg.pathC,'rush'],[6.25,8.5,cfg.pathC,cfg.pathC,'watch'],[8.5,10,cfg.pathC,cfg.pathA,'walk']];
  const [a,b,p,q,state]=phases.find(v=>t<v[1])??phases[0], k=(t-a)/(b-a), s=smooth(k);
  return {x:mix(p[0],q[0],s),z:mix(p[1],q[1],s),yaw:state==='watch'?cfg.yaw:Math.atan2(q[0]-p[0],q[1]-p[1]),state,speed:Math.hypot(q[0]-p[0],q[1]-p[1])*6*k*(1-k)/(b-a)};
}
export function resetInfantryPose(unit){
  for(const p of unit.restPose){p.bone.position.copy(p.pos);p.bone.quaternion.copy(p.q);p.bone.scale.copy(p.scale);}
  unit.model.position.copy(unit.modelBase.position);unit.model.quaternion.copy(unit.modelBase.quaternion);
}
export function applyInfantryStance(unit,state,time,amount=null,action=null){
  resetInfantryPose(unit);
  const b=unit.bones, h=b.Hips;if(!h)return;
  const breath=Math.sin(time*2.15+unit.phase);
  const weight=amount??(state==='prone'||state==='kneel'?1:0);
  if(state==='prone'&&weight>.01){
    // Whole rig horizontal; keeping its original silhouette and proportion.
    unit.model.rotateX(1.40*weight);
    unit.model.position.y+=.13*weight;
    unit.model.position.z-=.78*weight;
    if(b.Head)b.Head.rotateX(-.68*weight+.025*breath);
    unit.root.updateMatrixWorld(true);
    return;
  }
  const deep=state!=='prone'&&(action==='cover'||weight>.45);
  const kneel=state==='kneel'||weight>.01,lean=state==='lean';
  const w=kneel?weight:0;
  const deepWeight=deep?(unit.cfg.pathA?w:Math.max(0,(w-.45)/.55)):0;
  const scale=h.parent.getWorldScale(new THREE.Vector3()).y||.01;
  h.position.y-=(mix(lean?.12:.09,.47,w)+.335*deepWeight+breath*.006)/scale;
  if(lean){
    h.position.x+=.065/scale*(1-w);
    b.Spine?.rotateZ(-.13*(1-w));
    b.Spine?.rotateX(.10);
  } else if(kneel)b.Spine?.rotateX(.06);
  if(deepWeight>0&&b.Spine){
    // Fold forward at the actual spine joint, in the unit's right axis.
    const worldAxis=new THREE.Vector3(1,0,0).applyQuaternion(unit.root.getWorldQuaternion(new THREE.Quaternion()));
    const axisH=worldAxis.clone().applyQuaternion(h.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    h.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axisH,.82*deepWeight));
    unit.root.updateMatrixWorld(true);
    const axisS=worldAxis.clone().applyQuaternion(b.Spine.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    b.Spine.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axisS,.28*deepWeight));
  }
  unit.root.updateMatrixWorld(true);
  const stanceTargets=[['Left',mix(.16,.17,w),mix(.19,.40,w)-.09*deepWeight,.13,mix(.80,.78,w),mix(.42,.26,w)],['Right',mix(-.20,-.17,w),mix(-.23,-.38,w)+.11*deepWeight,.13,mix(.72,.03,w),mix(.44,.13,w)]];
  for(const [side,x,z,y,pz,py] of stanceTargets){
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

// Presentation-only choreography. Bone aliases support standard Mixamo
// naming and the current model without renaming or altering its GLB.
export const MIXAMO_BONES=Object.freeze(['Hips','Spine','Spine1','Spine2','Neck','Head','LeftShoulder','LeftArm','LeftForeArm','LeftHand','RightShoulder','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','LeftToeBase','RightUpLeg','RightLeg','RightFoot','RightToeBase']);
export function canonicalInfantryBoneName(name){
  const leaf=name.split(/[|/]/).pop().replace(/^.*:/,'');
  const k=leaf.toLowerCase().replace(/^mixamorig\d*[:_]?/,'').replace(/[^a-z0-9]/g,'').replace(/^spine0([12])$/,'spine$1');
  return MIXAMO_BONES.find(n=>n.toLowerCase()===k);
}
export function resolveInfantryBones(model){
  const found={};model.traverse(o=>{
    if(!o.isBone)return;
    const key=canonicalInfantryBoneName(o.name)??o.name;
    if(found[key]&&found[key]!==o)throw Error('Ambiguous infantry bone: '+key);
    found[key]=o;
  });return found;
}
export function validateInfantryBones(bones){
  const required=MIXAMO_BONES.filter(n=>!n.endsWith('ToeBase')&&!n.endsWith('Shoulder'));
  const missing=required.filter(n=>!bones[n]);
  if(missing.length)throw Error('Infantry replacement lacks bones: '+missing.join(', '));
  return required.length;
}
// External Mixamo rotations are mapped by canonical bone role rather than
// by exporter namespace. Bind by UUID so duplicate node names cannot route
// tracks to the wrong soldier. Translation/scale stay with procedural motion.
// Requires a compatible humanoid rest pose/local joint axes; validate new asset.
export function remapInfantryClip(clip,targetBones,sourceBones=null){
  const tracks=[];
  for(const track of clip.tracks){
    const m=/^(.*)\.quaternion$/.exec(track.name);
    if(!m)continue;
    const role=canonicalInfantryBoneName(m[1].replace(/^.*\.bones\[([^\]]+)\]$/,'$1'));
    const target=targetBones[role];if(!target)continue;
    const mapped=track.clone();mapped.name=target.uuid+'.quaternion';
    if(sourceBones?.[role]){
      const delta=target.quaternion.clone().multiply(sourceBones[role].quaternion.clone().invert());
      for(let i=0;i<mapped.values.length;i+=4){
        const q=new THREE.Quaternion().fromArray(mapped.values,i);q.premultiply(delta).normalize().toArray(mapped.values,i);
      }
    }
    tracks.push(mapped);
  }
  if(!tracks.length)throw Error('No compatible Mixamo rotation tracks in '+clip.name);
  return new THREE.AnimationClip(clip.name,clip.duration,tracks);
}
export function chooseInfantryAction(clips,name){
  const matched=clips.filter(c=>c.name.toLowerCase()===name.toLowerCase());
  if(matched.length!==1)throw Error('Expected one infantry animation named '+name+', found '+matched.length);
  return matched[0];
}
export function nextActionTime(cfg,now,action,reloadPhase=null){
  // Seek forward through the actual authored performance; do not fake a
  // state flag. Select strong poses, away from phase boundaries.
  if(reloadPhase!=null&&(action!=='reload'||reloadPhase<.10||reloadPhase>.9))throw Error('Invalid reload sample phase');
  if(!['aim','fire','reload','walk','rush','cover'].includes(action))throw Error('Unknown action '+action);
  for(let i=5;i<1500;i++){
    const t=now+i*.02,p=sampleInfantryPerformance(cfg,t);
    if(p.action!==action||sampleInfantryPerformance(cfg,t-.075).action!==action||sampleInfantryPerformance(cfg,t+.075).action!==action)continue;
    if(action==='reload'&&(reloadPhase==null?(p.reloadPhase<.43||p.reloadPhase>.58):Math.abs(p.reloadPhase-reloadPhase)>.025)||action==='cover'&&p.cover<.98||['walk','rush'].includes(action)&&p.speed<(action==='rush'?1.5:.40))continue;
    return t;
  }
  throw Error('Could not seek action '+action);
}
const localPaths=[[0,0],[.39,.38],[-.34,.32],[.36,.41]];
export function sampleInfantryPerformance(cfg,time){
  const index=Math.max(0,SQUAD_LAYOUT.indexOf(cfg));
  if(cfg.pathA){
    const p=sampleInfantryMotion(cfg,time),t=((time%10)+10)%10;
    let action=p.state==='walk'?'walk':p.state==='rush'?'rush':t<.42?'aim':t<1.10?'fire':t<4.05?'fire':t<5.12?'reload':t<5.5?'aim':t<7.7?'cover':'aim';
    const cover=action==='cover'?smooth(Math.min(1,(t-6.25)/.28))*smooth(Math.min(1,(7.7-t)/.32)):0;
    return {...p,action,cover:Math.max(0,cover),reload:action==='reload'?Math.sin(Math.PI*(t-4.05)/1.07):0,reloadPhase:action==='reload'?(t-4.05)/1.07:null};
  }
  const t=((time+index*1.67)%12+12)%12;
  let action='aim',state=cfg.stance,travel=0,speed=0,cover=cfg.stance==='prone'?1:.45,reload=0,reloadPhase=null;
  if(t>=1.8&&t<3.6)action='fire';
  else if(t>=3.6&&t<5.0){action='reload';reloadPhase=(t-3.6)/1.4;reload=Math.sin(Math.PI*reloadPhase);}
  else if(t>=5.0&&t<6.2){action='cover';cover=mix(cover,1,smooth(Math.min(1,(t-5)/.35)));}
  else if(t>=6.2&&t<7.3){action='cover';cover=1-smooth(Math.max(0,(t-6.9)/.4));}
  else if(t>=7.3&&t<7.68){action=state='rush';const k=(t-7.3)/.38;travel=smooth(k);speed=Math.hypot(...localPaths[index])*6*k*(1-k)/.38;cover=0;}
  else if(t>=7.68&&t<9.0){action='cover';travel=1;cover=smooth(Math.min(1,(t-7.68)/.34));}
  else if(t>=9.0&&t<9.65){action='aim';travel=1;cover=1-smooth((t-9)/.65);}
  else if(t>=9.65&&t<10.65){action=state='walk';travel=1-smooth(t-9.65);speed=.58;cover=0;}
  else if(t>=10.65)cover=mix(0,cfg.stance==='prone'?1:.45,smooth((t-10.65)/1.35));
  const [dx,dz]=localPaths[index],moving=state==='rush'||state==='walk';
  return {x:cfg.x+dx*travel,z:cfg.z+dz*travel,yaw:moving?Math.atan2(dx*(state==='walk'?-1:1),dz*(state==='walk'?-1:1)):cfg.yaw,state,action,cover,reload,reloadPhase,speed};
}
