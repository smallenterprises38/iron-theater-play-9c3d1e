import * as THREE from 'three';
import {attachAbramsTurret} from './unit-presentation.js';

// Defaults intentionally refer to the unchanged, already-approved slice assets.
// To integrate a licensed alternative, edit this manifest only after Tee approves.
// All dimensions are local GLB units; forward +Z, up +Y, authored pivots.
export const MODEL_SLOTS=Object.freeze({
  tank:Object.freeze({url:'./demo/assets/abrams_m1a2.glb',mode:'legacy',scale:.78,baseYaw:.62}),
  infantry:Object.freeze({url:'./demo/assets/soldier_nato_opt.glb',
    nativeClips:Object.freeze({walk:'walk',run:'run'}),
    // Example shape (not an actual asset): {walk:{url:'./demo/assets/walk.glb',clip:'Walk'}}
    externalClips:Object.freeze({})}),
});
const names=Object.freeze({hull:['Hull','Chassis'],turret:['Turret'],gun:['Gun','MainGun','Barrel'],leftTrack:['Track_L','LeftTrack','Tracks_L'],rightTrack:['Track_R','RightTrack','Tracks_R'],muzzle:['Muzzle','MuzzleMarker']});
function selectNode(root,role,requested){
  const wanted=requested?[requested]:names[role],nodes=[];
  root.traverse(o=>{if(o!==root&&wanted.some(n=>n.toLowerCase()===o.name.toLowerCase()))nodes.push(o);});
  if(nodes.length!==1)throw Error(`Tank slot ${role}: expected one unique node (${wanted.join(', ')}), found ${nodes.length}`);
  return nodes[0];
}
function descendant(o,ancestor){for(let p=o;p;p=p.parent)if(p===ancestor)return true;return false;}
export function prepareTankRig(root,slot=MODEL_SLOTS.tank){
  if(slot.mode==='legacy'){
    const rig=attachAbramsTurret(root);return {...rig,muzzleFrame:rig.turret,gun:null,tracks:[],mode:'legacy'};
  }
  if(slot.mode!=='articulated')throw Error('Unknown tank slot mode');
  if(!Number.isFinite(slot.scale)||slot.scale<=0)throw Error('Tank slot needs a positive scale');
  root.updateWorldMatrix(true,true);
  const hull=selectNode(root,'hull',slot.nodes?.hull),turret=selectNode(root,'turret',slot.nodes?.turret),
    gun=selectNode(root,'gun',slot.nodes?.gun),leftTrack=selectNode(root,'leftTrack',slot.nodes?.leftTrack),
    rightTrack=selectNode(root,'rightTrack',slot.nodes?.rightTrack);
  const roles=[hull,turret,gun,leftTrack,rightTrack];
  if(new Set(roles).size!==roles.length||descendant(turret,gun)||descendant(hull,gun)||descendant(hull,leftTrack)||descendant(hull,rightTrack)||descendant(leftTrack,rightTrack)||descendant(rightTrack,leftTrack)||descendant(hull,turret)||descendant(turret,leftTrack)||descendant(turret,rightTrack)||descendant(leftTrack,turret)||descendant(rightTrack,turret)||descendant(gun,leftTrack)||descendant(gun,rightTrack))throw Error('Tank role hierarchy is ambiguous or cyclic');
  // Imported sibling parts keep authored world transforms while the separate
  // gun is reparented to the rotating turret.
  if(!descendant(gun,turret)){turret.attach(gun);}
  if(!descendant(turret,hull))hull.attach(turret);
  for(const t of [leftTrack,rightTrack])if(!descendant(t,hull))hull.attach(t);
  root.updateWorldMatrix(true,true);
  let muzzleFrame=gun,muzzleLocal;
  if(slot.muzzleLocal){
    if(slot.muzzleLocal.length!==3||!slot.muzzleLocal.every(Number.isFinite))throw Error('Invalid muzzleLocal');
    muzzleLocal=new THREE.Vector3(...slot.muzzleLocal);
  }else{
    const marker=selectNode(root,'muzzle',slot.nodes?.muzzle);
    if(!descendant(marker,gun))throw Error('Tank muzzle marker must descend from the gun');
    muzzleFrame=marker;muzzleLocal=new THREE.Vector3();
  }
  return {hull,turret,gun,tracks:[leftTrack,rightTrack],muzzleFrame,muzzleLocal,parts:roles.length,mode:'articulated'};
}
export function tankMuzzle(rig){
  rig.muzzleFrame.updateWorldMatrix(true,false);
  return {origin:rig.muzzleFrame.localToWorld(rig.muzzleLocal.clone()),
    direction:new THREE.Vector3(0,0,1).transformDirection(rig.muzzleFrame.matrixWorld)};
}
