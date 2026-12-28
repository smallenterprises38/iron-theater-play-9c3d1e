import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRandom } from './render-quality.js';
import { SLICE, terrainHeight, roadDist, inBuilding, fieldMask, craterMask, hash } from './slice-layout.js';

// A new woodland mesh, using the existing licensed oak card and bark textures.
// Trees have branches at metre scale; no 5x scaling a 2m shrub.
function branch(start,end,r0,r1){
  const dir=new THREE.Vector3().subVectors(end,start), len=dir.length();
  const g=new THREE.CylinderGeometry(r1,r0,len,6,1);
  g.rotateZ(0);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));
  g.translate(...start.clone().lerp(end,.5).toArray());return g;
}
function prototype(seed,quality,leafMat,barkMat){
  const rnd=makeRandom(seed), stalks=[], clusters=[];
  const h=7.6+rnd()*1.7;
  const a=new THREE.Vector3(0,-.08,0), b=new THREE.Vector3(.13,h*.43,-.11), c=new THREE.Vector3(.02,h*.78,.15);
  stalks.push(branch(a,b,.32,.20),branch(b,c,.20,.10),branch(c,new THREE.Vector3(.12,h,.19),.10,.025));
  for(let i=0;i<10;i++){
    const angle=i*2.399+rnd()*.42, top=i/10;
    const y=h*(.38+top*.42);
    const start=new THREE.Vector3(.08,y,.10), rad=(2.65-top*.7)*(.75+rnd()*.45);
    const mid=start.clone().add(new THREE.Vector3(Math.cos(angle)*rad*.58, .6+rnd()*.48,Math.sin(angle)*rad*.58));
    const end=mid.clone().add(new THREE.Vector3(Math.cos(angle)*rad*.52,.7+rnd()*.65,Math.sin(angle)*rad*.52));
    stalks.push(branch(start,mid,.13*(1-top*.4),.065),branch(mid,end,.065,.025));
    for(let k=0;k<3;k++){
      const theta=angle+(k-1)*.86, tip=end.clone().add(new THREE.Vector3(Math.cos(theta)*(.5+rnd()*.5),rnd()*.55,Math.sin(theta)*(.5+rnd()*.5)));
      stalks.push(branch(mid,tip,.045,.009));clusters.push([tip, .95+(1-top)*.34+rnd()*.25]);
    }
  }
  clusters.push([new THREE.Vector3(.12,h-.15,.19),1.2]);
  const cards=quality==='desktop'?24:quality==='balanced'?18:12;
  const positions=[],normals=[],uv=[],indices=[];
  for(const [center,radius] of clusters){
    for(let i=0;i<cards;i++){
      const angle=rnd()*Math.PI*2, u=rnd()*2-1, r=Math.cbrt(rnd())*radius;
      const p=center.clone().add(new THREE.Vector3(Math.cos(angle)*Math.sqrt(1-u*u)*r,u*r*.70,Math.sin(angle)*Math.sqrt(1-u*u)*r));
      const size=.48+rnd()*.42;
      const yaw=rnd()*Math.PI*2, tilt=(rnd()-.5)*1.25;
      const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt,yaw,(rnd()-.5)*.8));
      const base=positions.length/3, n=new THREE.Vector3(p.x*.22,.90,(p.z)*.22).normalize();
      for(const [x,y,t,s] of [[-.5,-.5,0,0],[.5,-.5,1,0],[.5,.5,1,1],[-.5,.5,0,1]]){
        const off=new THREE.Vector3(x*size,y*size*1.14,0).applyQuaternion(q).add(p);
        positions.push(...off.toArray());normals.push(...n.toArray());uv.push(t,s);
      }
      indices.push(base,base+1,base+2,base,base+2,base+3);
    }
  }
  const leaves=new THREE.BufferGeometry();leaves.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  leaves.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));leaves.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));leaves.setIndex(indices);leaves.computeBoundingSphere();
  const trunk=mergeGeometries(stalks);stalks.forEach(g=>g.dispose());
  return {trunk,leaves,leafMat,barkMat,h};
}
function batch(scene,geometry,mat,items,castShadow){
  if(!items.length)return null;
  const m=new THREE.InstancedMesh(geometry,mat,items.length);
  for(let i=0;i<items.length;i++){
    m.setMatrixAt(i,items[i].matrix);if(items[i].color)m.setColorAt(i,items[i].color);
  }
  m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;
  m.castShadow=castShadow;m.receiveShadow=true;m.computeBoundingSphere();scene.add(m);return m;
}
export function buildWoodland(scene,{oak,barkD,barkN,qualityKey,seed=2026}){
  let map=null;oak.traverse(o=>{if(o.isMesh&&/foliage/i.test(o.name))map=o.material.map;});
  if(!map)throw new Error('oak leaf atlas missing');
  const barkMat=new THREE.MeshStandardMaterial({map:barkD,normalMap:barkN,color:0x9b9384,normalScale:new THREE.Vector2(.45,.45),roughness:.93,metalness:0});
  const leafMat=new THREE.MeshStandardMaterial({map,alphaTest:.37,alphaToCoverage:true,side:THREE.DoubleSide,roughness:.96,metalness:0,color:0xf2f1d9,emissive:0x42562b,emissiveIntensity:.25,envMapIntensity:.35});
  const proto=[prototype(seed+41,qualityKey,leafMat,barkMat),prototype(seed+45,qualityKey,leafMat,barkMat)];
  const rng=makeRandom(seed+8), buckets=proto.map(()=>[[],[]]);
  const anchors=[[-21,-8,8.5],[21,-16,9.3],[-13,-22,8.6],[15,21,8.0],[-21,20,8.6],[-29,3.8,8.9],[30,9,8.4]];
  // Two irregular tree belts leave agricultural fields and road sight-lines open.
  const limit=qualityKey==='mobile'?28:qualityKey==='balanced'?43:64;
  let p=anchors.slice();
  for(let j=0;j<800&&p.length<limit;j++){
    const x=(rng()-.5)*132,z=(rng()-.5)*132;
    const belt=(z<-25&&Math.abs(x)>8)||(x<-28&&z<20)||(x>34&&z<13)||(x<-33&&z>32);
    if(!belt||roadDist(x,z)<8||inBuilding(x,z,3)||p.some(t=>Math.hypot(x-t[0],z-t[1])<4.2))continue;
    p.push([x,z,7+rng()*4.6]);
  }
  const dummy=new THREE.Object3D();
  let triangles=0;
  p.forEach(([x,z,h],i)=>{
    const k=i%2, pr=proto[k], scale=h/pr.h;
    dummy.position.set(x,terrainHeight(x,z)-.06,z);dummy.rotation.set(0,rng()*Math.PI*2,0);
    dummy.scale.set(scale*(.84+rng()*.33),scale,scale*(.86+rng()*.32));dummy.updateMatrix();
    // Nearby crowns cast shadows, far belt avoids repeated shadow rendering.
    const near=Math.hypot(x,z)<31&&qualityKey!=='mobile';
    buckets[k][near?0:1].push({matrix:dummy.matrix.clone(),color:new THREE.Color([0xe0e7c7,0xd5e0b9,0xe6ddba,0xd4e1b9][i%4])});
    triangles+=(pr.trunk.index.count+pr.leaves.index.count)/3;
  });
  proto.forEach((pr,i)=>buckets[i].forEach((items,far)=>{
    batch(scene,pr.trunk,barkMat,items.map(x=>({matrix:x.matrix})),far===0);
    batch(scene,pr.leaves,leafMat,items,far===0);
  }));
  const farProto=prototype(seed+57,'mobile',leafMat,barkMat),farItems=[];
  const farCount=qualityKey==='mobile'?13:qualityKey==='balanced'?18:23;
  for(let i=0,attempt=0;i<farCount&&attempt<500;attempt++){
    const angle=rng()*Math.PI*2,rad=74+rng()*38,x=Math.cos(angle)*rad,z=Math.sin(angle)*rad;
    if(roadDist(x,z)<8)continue;
    const sc=(8+rng()*4)/farProto.h;dummy.position.set(x,terrainHeight(x,z)-.06,z);dummy.rotation.set(0,rng()*Math.PI*2,0);
    dummy.scale.set(sc,sc,sc);dummy.updateMatrix();farItems.push({matrix:dummy.matrix.clone(),color:new THREE.Color(0xd8dfbd)});i++;
  }
  batch(scene,farProto.trunk,barkMat,farItems.map(x=>({matrix:x.matrix})),false);
  batch(scene,farProto.leaves,leafMat,farItems,false);
  triangles+=farItems.length*(farProto.trunk.index.count+farProto.leaves.index.count)/3;
  return {treeCount:p.length+farItems.length,nearTreeCount:p.length,backgroundTreeCount:farItems.length,treeTriangles:triangles};
}
// Real blade silhouettes instead of black cross-card clumps. Small curved
// vertex-coloured blades; one reusable low-triangle geometry per profile.
export function makeGrassGeometry(seed=2026,blades=12){
  const rnd=makeRandom(seed),pos=[],colors=[],indices=[],normals=[];
  const tones=[0x819451,0x9aaa61,0xafab69,0xbfa875,0x70834a];
  for(let i=0;i<blades;i++){
    const angle=rnd()*Math.PI*2,dx=Math.cos(angle),dz=Math.sin(angle),r=Math.sqrt(rnd())*.14;
    const x=dx*r,z=dz*r,h=.13+rnd()*.23,w=.023+rnd()*.021,bend=.04+rnd()*.09;
    const sideX=-dz*w,sideZ=dx*w,base=pos.length/3;
    const points=[[x-sideX,0,z-sideZ],[x+sideX,0,z+sideZ],[x+dx*bend*.38+sideX*.58,h*.50,z+dz*bend*.38+sideZ*.58],[x+dx*bend*.38-sideX*.58,h*.50,z+dz*bend*.38-sideZ*.58],[x+dx*bend,h,z+dz*bend]];
    const tint=new THREE.Color(tones[i%tones.length]);
    points.forEach((v,j)=>{pos.push(...v);const shade=j===0||j===1?.73:j===4?1.12:.9;colors.push(tint.r*shade,tint.g*shade,tint.b*shade);normals.push(dx*.23,.945,dz*.23);});
    indices.push(base,base+1,base+2,base,base+2,base+3,base+3,base+2,base+4);
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeBoundingSphere();return geo;
}
export function buildMeadow(scene,texture,qualityKey,seed=2026){
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:1,color:0xffffff,emissive:0x30391d,emissiveIntensity:.19,envMapIntensity:.30});
  const geo=makeGrassGeometry(seed+21,qualityKey==='mobile'?8:12);
  const rng=makeRandom(seed+127), count=qualityKey==='mobile'?1300:qualityKey==='balanced'?2700:4900, items=[],dummy=new THREE.Object3D();
  for(let i=0;i<count*8&&items.length<count;i++){
    let x,z;
    if(i<count*3){const along=(rng()-.5)*106,off=4.8+rng()*6.0,side=rng()>.5?1:-1;if(i%2){x=along;z=off*side+Math.sin(x*.042)*1.15;}else{z=along;x=off*side+Math.sin(z*.048)*1.05;}}
    else{x=(rng()-.5)*126;z=(rng()-.5)*126;}
    if(roadDist(x,z)<4.8||inBuilding(x,z,1.15)||craterMask(x,z)>.2||Math.hypot(x-4,z-4)<5||fieldMask(x,z)>.6||hash(Math.floor(x*.7),Math.floor(z*.7))<.25)continue;
    const s=.62+rng()*.72;
    dummy.position.set(x,terrainHeight(x,z)-.02,z);dummy.rotation.set(0,rng()*Math.PI*2,0);dummy.scale.set(s,s*(.7+rng()*.6),s);dummy.updateMatrix();
    items.push({matrix:dummy.matrix.clone()});
  }
  batch(scene,geo,mat,items,false);return items.length;
}
