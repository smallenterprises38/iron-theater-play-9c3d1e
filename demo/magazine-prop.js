import * as THREE from 'three';

// Existing GLB has two separate meshes making up the cosmetic magazine.
// Preserve their geometry, textures and material; animate only their group.
export function prepareMagazineProp(weapon){
  const pieces=['geometry_11','geometry_17'].map(n=>weapon.getObjectByName(n));
  if(pieces.some(p=>!p?.isMesh))return null;
  const group=new THREE.Group();group.name='presentation-magazine';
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
