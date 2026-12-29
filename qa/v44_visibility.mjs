import * as THREE from 'three';
// Conservative QA: the real scene geometry supplies ray occlusion, including
// alpha-tested foliage treated as solid (under-counts visible gaps).
export function inspectSmokeSightlines(scene,vfxScene,camera){
  scene.updateMatrixWorld(true);vfxScene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const rc=new THREE.Raycaster(),p=new THREE.Vector3(),v=new THREE.Vector3(),right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
  const columns=new Set(),frustumColumns=new Set();let ruin=0,ruinFrustum=0;
  const obstacles=[];
  scene.traverse(o=>{if(o.isMesh&&o.visible&&!o.material.transparent)obstacles.push(o);});
  vfxScene.traverse(o=>{
    if(!o.isSprite||o.material.opacity<.13)return;
    const type=o.userData.effect;if(type!=='horizon-smoke'&&type!=='ruin-smoke')return;
    if(type==='horizon-smoke'&&columns.has(o.userData.column))return;
    let inFrame=false,clear=false;
    for(const offset of [0,-.24,.24]){
      p.copy(o.position).addScaledVector(right,o.scale.x*offset);
      v.copy(p).project(camera);
      if(v.z< -1||v.z>1||Math.abs(v.x)>.92||v.y<-.50||v.y>.89)continue;
      inFrame=true;
      const dir=p.clone().sub(camera.position),distance=dir.length();
      rc.set(camera.position,dir.normalize());rc.near=camera.near;rc.far=distance-.2;
      if(!rc.intersectObjects(obstacles,false).length){clear=true;break;}
    }
    if(type==='horizon-smoke'){
      if(inFrame)frustumColumns.add(o.userData.column);
      if(clear)columns.add(o.userData.column);
    }else{
      if(inFrame)ruinFrustum++;if(clear)ruin++;
    }
  });
  return {frustumColumns:[...frustumColumns],clearColumns:[...columns],ruinFrustum,ruinClear:ruin};
}
