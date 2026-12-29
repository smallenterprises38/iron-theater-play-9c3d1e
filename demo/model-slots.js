import * as THREE from 'three';
import {attachAbramsTurret} from './unit-presentation.js';

// Defaults intentionally refer to the unchanged, already-approved slice assets.
// To integrate a licensed alternative, edit this manifest only after Tee approves.
// All dimensions are local GLB units; forward +Z, up +Y, authored pivots.
export const MODEL_SLOTS=Object.freeze({
  tank:Object.freeze({url:'./demo/assets/abrams_m1a2.glb',mode:'legacy',scale:.78,baseYaw:.62,groundOffset:0,preserveMaterials:false}),
  infantry:Object.freeze({url:'./demo/assets/soldier_nato_opt.glb',
    nativeClips:Object.freeze({walk:'walk',run:'run'}),
    // Example shape (not an actual asset): {walk:{url:'./demo/assets/walk.glb',clip:'Walk'}}
    externalClips:Object.freeze({}),
    embeddedWeapon:null,preserveMaterials:false,proceduralGear:true}),
});

const TEST_INFANTRY_SLOT=Object.freeze({
  url:'./assets/models/test/soldier_test.glb',
  nativeClips:Object.freeze({walk:'walk',run:'run'}),
  externalClips:Object.freeze({}),
  embeddedWeapon:'M4A1_Carbine',
  preserveMaterials:true,
  proceduralGear:false,
});

const TEST_V2_INFANTRY_SLOT=Object.freeze({
  url:'./assets/models/test-v2/soldier_test.glb',
  nativeClips:Object.freeze({walk:'walk',run:'run'}),
  externalClips:Object.freeze({}),
  embeddedWeapon:'M4A1_Carbine',
  preserveMaterials:true,
  proceduralGear:false,
});

export const MODEL_SLOT_PRESETS=Object.freeze({
  legacy:MODEL_SLOTS,
  test:Object.freeze({
    tank:Object.freeze({url:'./assets/models/test/abrams_test.glb',mode:'articulated',scale:1,baseYaw:.62,groundOffset:-.06,preserveMaterials:true}),
    infantry:TEST_INFANTRY_SLOT,
  }),
  'test-lod1':Object.freeze({
    tank:Object.freeze({url:'./assets/models/test/abrams_test_lod1.glb',mode:'articulated',scale:1,baseYaw:.62,groundOffset:-.06,preserveMaterials:true}),
    infantry:TEST_INFANTRY_SLOT,
  }),
  'test-v2':Object.freeze({
    tank:Object.freeze({url:'./assets/models/test-v2/abrams_test.glb',mode:'articulated',scale:1,baseYaw:.62,groundOffset:-.092,preserveMaterials:true}),
    infantry:TEST_V2_INFANTRY_SLOT,
  }),
  'test-v2-lod1':Object.freeze({
    tank:Object.freeze({url:'./assets/models/test-v2/abrams_test_lod1.glb',mode:'articulated',scale:1,baseYaw:.62,groundOffset:-.092,preserveMaterials:true}),
    infantry:TEST_V2_INFANTRY_SLOT,
  }),
});

export const DEFAULT_MODEL_PRESET='test-v2';

export function resolveModelSlots(presetName){
  const key=(presetName||DEFAULT_MODEL_PRESET).toLowerCase();
  const slots=MODEL_SLOT_PRESETS[key];
  if(!slots)throw Error(`Unknown model preset: ${presetName}`);
  return {preset:key,tank:slots.tank,infantry:slots.infantry};
}

const names=Object.freeze({hull:['Hull','Chassis'],turret:['Turret'],gun:['Gun','MainGun','Barrel'],leftTrack:['Track_L','LeftTrack','Tracks_L'],rightTrack:['Track_R','RightTrack','Tracks_R'],muzzle:['Muzzle','MuzzleMarker']});
function selectNode(root,role,requested){
  const wanted=requested?[requested]:names[role],nodes=[];
  root.traverse(o=>{if(o!==root&&wanted.some(n=>n.toLowerCase()===o.name.toLowerCase()))nodes.push(o);});
  if(nodes.length!==1)throw Error(`Tank slot ${role}: expected one unique node (${wanted.join(', ')}), found ${nodes.length}`);
  return nodes[0];
}
function descendant(o,ancestor){for(let p=o;p;p=p.parent)if(p===ancestor)return true;return false;}

function collectTrackBeltsAndTextures(tracks){
  const belts=[];
  const seenTex=new Map();
  const textures=[];
  const mapKeys=['map','normalMap','roughnessMap','metalnessMap','aoMap'];
  for(const t of tracks){
    const named=[];
    t.traverse(o=>{if(o.isMesh&&/belt/i.test(o.name))named.push(o);});
    const targets=named.length?named:[];
    if(!targets.length)t.traverse(o=>{if(o.isMesh)targets.push(o);});
    for(const mesh of targets){
      belts.push(mesh);
      const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
      const cloned=mats.map(m=>{
        if(!m)return m;
        const nm=m.clone();
        for(const key of mapKeys){
          const tex=nm[key];
          if(!tex)continue;
          let copy=seenTex.get(tex);
          if(!copy){
            copy=tex.clone();
            copy.wrapS=THREE.RepeatWrapping;
            copy.wrapT=THREE.RepeatWrapping;
            copy.needsUpdate=true;
            seenTex.set(tex,copy);
            textures.push(copy);
          }
          nm[key]=copy;
        }
        return nm;
      });
      mesh.material=Array.isArray(mesh.material)?cloned:cloned[0];
    }
  }
  return {trackBelts:belts,trackTextures:textures};
}

function collectRoadWheels(hull){
  const wheels=[];
  hull.traverse(o=>{
    if(/^(RoadWheel_[LR]_\d+|DriveWheel_[LR]|IdlerWheel_[LR])$/i.test(o.name))wheels.push(o);
  });
  wheels.sort((a,b)=>a.name.localeCompare(b.name));
  return wheels;
}

export function prepareTankRig(root,slot=MODEL_SLOTS.tank){
  if(slot.mode==='legacy'){
    const rig=attachAbramsTurret(root);return {...rig,muzzleFrame:rig.turret,gun:null,tracks:[],roadWheels:[],trackBelts:[],trackTextures:[],trackOffset:0,wheelAngle:0,mode:'legacy'};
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
  const {trackBelts,trackTextures}=collectTrackBeltsAndTextures([leftTrack,rightTrack]);
  const roadWheels=collectRoadWheels(hull);
  return {hull,turret,gun,tracks:[leftTrack,rightTrack],trackBelts,trackTextures,roadWheels,trackOffset:0,wheelAngle:0,muzzleFrame,muzzleLocal,parts:roles.length,mode:'articulated'};
}

export function advanceTankDrive(rig,distanceMeters){
  if(!rig||!Number.isFinite(distanceMeters)||distanceMeters===0)return;
  rig.trackOffset=(rig.trackOffset??0)+distanceMeters*.25;
  for(const tex of rig.trackTextures??[]){
    tex.offset.y=rig.trackOffset;
  }
  rig.wheelAngle=(rig.wheelAngle??0)+distanceMeters/.34;
  for(const w of rig.roadWheels??[]){
    w.rotation.x=rig.wheelAngle;
  }
}

export function tankMuzzle(rig){
  rig.muzzleFrame.updateWorldMatrix(true,false);
  return {origin:rig.muzzleFrame.localToWorld(rig.muzzleLocal.clone()),
    direction:new THREE.Vector3(0,0,1).transformDirection(rig.muzzleFrame.matrixWorld)};
}
