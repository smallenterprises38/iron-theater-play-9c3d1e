import * as THREE from 'three';

// Supports both a direct named 'Magazine' child (Model Test v2+) and the legacy
// GLB's two cosmetic magazine meshes. Preserve geometry, textures and seated rest.
export function prepareMagazineProp(weapon){
  const named=weapon.getObjectByName('Magazine');
  let pieces=null, anchor=[0,-.116,.13];
  if(named?.isMesh){
    pieces=[named];
    anchor=[0,-.119,.005];
  }else{
    const legacy=['geometry_11','geometry_17'].map(n=>weapon.getObjectByName(n));
    if(legacy.every(p=>p?.isMesh))pieces=legacy;
  }
  if(!pieces)return null;
  const group=new THREE.Group();group.name='presentation-magazine';
  group.userData.anchor=anchor;
  weapon.add(group);weapon.updateWorldMatrix(true,true);
  for(const p of pieces)group.attach(p);
  return group;
}
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
// Staged visual-only prop motion: seated, swung out, briefly held, seated.
export function reloadPropOffset(phase){
  if(phase==null)return 0;
  return smooth((phase-.16)/.24)*(1-smooth((phase-.64)/.27));
}
export function updateMagazineProp(prop,phase){
  const offset=reloadPropOffset(phase);
  if(prop){prop.position.set(-.055*offset,-.16*offset,.018*offset);prop.rotation.set(.16*offset,0,-.15*offset);}
  return offset;
}
