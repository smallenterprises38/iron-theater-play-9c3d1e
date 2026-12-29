import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeFoliageAtlas } from './foliage-atlas.js';
import { makeRandom } from './render-quality.js';
import { SLICE, PARCELS, parcelSample, terrainHeight, roadDist, inBuilding, fieldMask, craterMask, hash } from './slice-layout.js';

// Original foliage cutouts with existing licensed bark textures.
// Trees have branches at metre scale; no 5x scaling a 2m shrub.
// Open, tapered branches: remove hidden end-caps to spend the triangle budget
// on curved silhouettes and fuller canopies instead of repetitive cylinders.
function branch(start,end,r0,r1,radial=5){
  const dir=new THREE.Vector3().subVectors(end,start), len=dir.length();
  const g=new THREE.CylinderGeometry(r1,r0,len,radial,1,true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));
  g.translate(...start.clone().lerp(end,.5).toArray());return g;
}
function trunkSweep(points,radii,phase){
  const pos=[],uv=[],indices=[],sides=9;
  for(let k=0;k<points.length;k++){
    const p=points[k],r=radii[k];
    for(let i=0;i<=sides;i++){
      const a=i/sides*Math.PI*2;
      const irregular=1+.09*Math.sin(a*3+phase+k*.28)+.05*Math.cos(a*5-phase);
      pos.push(p.x+Math.cos(a)*r*irregular,p.y,p.z+Math.sin(a)*r*irregular);
      uv.push(i/sides*2,p.y*.65);
    }
    if(k) for(let i=0;i<sides;i++){
      const a=(k-1)*(sides+1)+i,b=k*(sides+1)+i;
      indices.push(a,b,a+1,a+1,b,b+1);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();return geo;
}
function canopyCards(clusters,cards,rnd,{sizeMin=.58,sizeRange=.62,form=0}={}){
  const positions=[],normals=[],uv=[],indices=[],colors=[];
  for(const [center,radius,vertical=1] of clusters){
    for(let i=0;i<cards;i++){
      const angle=rnd()*Math.PI*2, u=rnd()*2-1,r=Math.cbrt(rnd())*radius;
      const p=center.clone().add(new THREE.Vector3(Math.cos(angle)*Math.sqrt(1-u*u)*r,u*r*.70*vertical,Math.sin(angle)*Math.sqrt(1-u*u)*r));
      const size=sizeMin+rnd()*sizeRange;
      const yaw=rnd()*Math.PI*2, tilt=(form===2?1.12:.72)+(rnd()-.5)*1.65;
      const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt,yaw,(rnd()-.5)*1.2));
      const base=positions.length/3, n=new THREE.Vector3((p.x-center.x)*.68+p.x*.03,.51+.38*Math.max(0,u),(p.z-center.z)*.68+p.z*.03).normalize();
      // Inner foliage stays darker; high tips have a subtly different green.
      const shade=.50+.23*rnd()+Math.min(.19,p.y*.024)+.065*Math.max(0,u);
      for(const [x,y,t,s] of [[-.5,-.5,0,0],[.5,-.5,1,0],[.5,.5,1,1],[-.5,.5,0,1]]){
        const off=new THREE.Vector3(x*size,y*size*1.14,0).applyQuaternion(q).add(p);
        positions.push(...off.toArray());normals.push(...n.toArray());uv.push(t,s);
        colors.push(shade,shade*(.95+.08*rnd()),shade*.96);
      }
      indices.push(base,base+1,base+2,base,base+2,base+3);
    }
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeBoundingSphere();return geo;
}
function prototype(seed,quality,leafMat,barkMat,form=0){
  const rnd=makeRandom(seed), stalks=[], clusters=[];
  const h=7.6+rnd()*2.0, spread=form===1?.42:form===2?.82:1;
  const phase=rnd()*Math.PI*2,bend=.42+rnd()*.44;
  const center=t=>new THREE.Vector3(Math.sin(t*2.7+phase)*bend*t,h*t,Math.cos(t*2.9+phase)*bend*t);
  const pts=[new THREE.Vector3(0,-.12,0),center(.055),center(.20),center(.40),center(.60),center(.80),center(1)];
  stalks.push(trunkSweep(pts,[.55,.29,.237,.179,.116,.067,.017],phase));
  // Root flare sits above the terrain and breaks the telephone-pole silhouette.
  for(let k=0;k<5;k++){
    const a=phase+k*Math.PI*2/5, r=.58+rnd()*.35;
    stalks.push(branch(new THREE.Vector3(Math.cos(a)*r,-.08,Math.sin(a)*r),new THREE.Vector3(0,.52,0),.035,.13,5));
  }
  if(form===2){
    // Layered fir whorls with gaps between the drooping branches.
    for(let tier=0;tier<8;tier++){
      const t=.24+tier*.093, start=center(t),radius=2.65*(1-tier/9);
      for(let j=0;j<5;j++){
        const a=phase+tier*.8+j*Math.PI*2/5, end=start.clone().add(new THREE.Vector3(Math.cos(a)*radius,-.27+radius*.12,Math.sin(a)*radius));
        stalks.push(branch(start,end,.075*(1-tier*.095),.012,5));
        clusters.push([start.clone().lerp(end,.66),radius*.35,.48],[end,radius*.32,.42]);
      }
    }
    clusters.push([center(.94),.40,1.2]);
  }else for(let i=0;i<10;i++){
    const angle=i*2.399+rnd()*.52, t=(form===1?.19:.28)+i*(form===1?.070:.056), start=center(t);
    const rad=(form===2?(3.0-i*.25):(2.65-i*.10))*spread*(.83+rnd()*.47);
    const mid=start.clone().add(new THREE.Vector3(Math.cos(angle)*rad*.54,.64+rnd()*.56,Math.sin(angle)*rad*.54));
    const end=mid.clone().add(new THREE.Vector3(Math.cos(angle)*rad*.52,.66+rnd()*.62,Math.sin(angle)*rad*.52));
    stalks.push(branch(start,mid,.13*(1-i*.045),.065),branch(mid,end,.065,.021));
    for(let k=0;k<3;k++){
      const theta=angle+(k-1)*1.15;
      const tip=end.clone().add(new THREE.Vector3(Math.cos(theta)*(.64+rnd()*.62),rnd()*.69,Math.sin(theta)*(.64+rnd()*.62)));
      stalks.push(branch(mid,tip,.037,.006));
      clusters.push([tip,(form===1?.59:form===2?.65:1.05)+(1-i*.1)*.36+rnd()*.18,form===1?1.55:form===2?.63:1.04]);
    }
    // Fill the interior of the canopy instead of exposing an umbrella of sticks.
    if(i%2===0)clusters.push([mid.clone().lerp(end,.52).add(new THREE.Vector3(0,.36,0)),form===1?.61:form===2?.66:1.12,form===2?.77:1.14]);
  }
  clusters.push([center(.94),form===1?.63:form===2?.42:1.37,1.24],[center(.82).add(new THREE.Vector3(-.25,.25,.20)),form===1?.73:form===2?.62:1.36,1.08]);
  const cards=form===2?(quality==='desktop'?10:quality==='balanced'?7:5):(quality==='desktop'?26:quality==='balanced'?19:12);
  const leaves=canopyCards(clusters,cards,rnd,{sizeMin:form===2?.68:form===1?.66:.90,sizeRange:form===2?.64:.80,form});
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
export function buildWoodland(scene,{oak,barkD,barkN,qualityKey,seed=2026,onGroundContact=()=>{}}){
  const barkMat=new THREE.MeshStandardMaterial({map:barkD,normalMap:barkN,color:0xc2b7a3,normalScale:new THREE.Vector2(.68,.68),roughness:.96,metalness:0,envMapIntensity:.22});
  const mats=Array.from({length:4},(_,i)=>{
    const mat=new THREE.MeshStandardMaterial({map:makeFoliageAtlas(i,seed),alphaTest:i===2?.24:.32,alphaToCoverage:false,side:THREE.DoubleSide,roughness:.91,vertexColors:true,color:0xffffff,emissive:0x39402e,emissiveIntensity:.025,envMapIntensity:.22});
    mat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nif (!gl_FrontFacing) normal = -normal;');};
    mat.customProgramCacheKey=()=> 'it-v47-foliage-normal';return mat;
  });
  const leafMat=mats[0],proto=mats.map((mat,i)=>prototype(seed+41+i*7,qualityKey,mat,barkMat,i===3?0:i));
  const rng=makeRandom(seed+8), buckets=proto.map(()=>[[],[]]);
  const anchors=[[-21,-8,8.5],[21,-16,9.3],[-13,-22,8.6],[15,21,8.0],[-21,20,8.6],[-29,3.8,8.9],[30,9,8.4]];
  // Two irregular tree belts leave agricultural fields and road sight-lines open.
  const limit=qualityKey==='mobile'?28:qualityKey==='balanced'?43:64;
  let p=anchors.slice();
  for(let j=0;j<800&&p.length<limit;j++){
    // Group the trees into actual loose groves; avoid a uniformly sparse lawn.
    const groves=[[-36,-30],[-24,-46],[-48,8],[42,-24],[53,-9],[-46,39],[17,-40]];
    const [gx,gz]=groves[j%groves.length];
    const x=gx+(rng()+rng()-1)*23,z=gz+(rng()+rng()-1)*24;
    const belt=(z<-25&&Math.abs(x)>8)||(x<-28&&z<20)||(x>34&&z<13)||(x<-33&&z>32);
    if(!belt||roadDist(x,z)<8||inBuilding(x,z,3)||fieldMask(x,z)>.42||p.some(t=>Math.hypot(x-t[0],z-t[1])<4.2))continue;
    p.push([x,z,7+rng()*4.6]);
  }
  const dummy=new THREE.Object3D();
  let triangles=0;const species={broadleaf:0,poplar:0,conifer:0,hedgerow:0};
  p.forEach(([x,z,h],i)=>{
    const k=i<7?[0,1,0,2,0,0,1][i]:[0,0,1,0,2,0,1,2][i%8], pr=proto[k];
    const scrub=k===0&&i>7&&i%5===0, variant=scrub?3:k, actual=proto[variant], scale=h/actual.h;
    species[scrub?'hedgerow':['broadleaf','poplar','conifer'][k]]++;
    const heightScale=scrub?.58:k===1?1.32:1;
    dummy.position.set(x,terrainHeight(x,z)-.06,z);dummy.rotation.set(0,rng()*Math.PI*2,0);
    dummy.scale.set(scale*(.72+rng()*.46)*(scrub?.85:1),scale*heightScale,scale*(.75+rng()*.44)*(scrub?.88:1));dummy.updateMatrix();
    // Nearby crowns cast shadows, far belt avoids repeated shadow rendering.
    const near=Math.hypot(x,z)<42&&qualityKey!=='mobile';
    onGroundContact(x,z,h*.32,.28);
    buckets[variant][near?0:1].push({matrix:dummy.matrix.clone(),color:new THREE.Color(k===2?0xcbd6ba:k===1?0xf0f0d7:[0xf0eed8,0xe1e7ca,0xfff6df,0xdbe6d1][i%4])});
    triangles+=(actual.trunk.index.count+actual.leaves.index.count)/3;
  });
  proto.forEach((pr,i)=>buckets[i].forEach((items,far)=>{
    batch(scene,pr.trunk,barkMat,items.map(x=>({matrix:x.matrix})),far===0);
    batch(scene,pr.leaves,pr.leafMat,items,far===0);
  }));
  const farProtos=mats.slice(0,3).map((mat,k)=>prototype(seed+57+k*7,'mobile',mat,barkMat,k)),farBuckets=[[],[],[]];
  const farCount=qualityKey==='mobile'?13:qualityKey==='balanced'?18:23;
  for(let i=0,attempt=0;i<farCount&&attempt<500;attempt++){
    const angle=rng()*Math.PI*2,rad=74+rng()*38,x=Math.cos(angle)*rad,z=Math.sin(angle)*rad;
    if(roadDist(x,z)<8)continue;
    const k=i%5===1?1:i%5===3?2:0,pr=farProtos[k];
    const sc=(8+rng()*4)/pr.h;dummy.position.set(x,terrainHeight(x,z)-.06,z);dummy.rotation.set(0,rng()*Math.PI*2,0);
    dummy.scale.set(sc,sc*(k===1?1.27:1),sc);dummy.updateMatrix();onGroundContact(x,z,pr.h*sc*.30,.20);farBuckets[k].push({matrix:dummy.matrix.clone(),color:new THREE.Color([0xe3e9d2,0xf2f1e0,0xc5d0b8][k])});i++;
  }
  farProtos.forEach((pr,k)=>{
    const items=farBuckets[k];
    batch(scene,pr.trunk,barkMat,items.map(x=>({matrix:x.matrix})),false);
    batch(scene,pr.leaves,pr.leafMat,items,false);
    triangles+=items.length*(pr.trunk.index.count+pr.leaves.index.count)/3;
  });
  const farItems=farBuckets.flat();
  // Sparse near groves open onto layered, low-cost tree belts at the horizon.
  const horizonRng=makeRandom(seed+414), horizon=[], horizonB=[[],[],[]];
  const horizonGeo=canopyCards([
    [new THREE.Vector3(0,5.6,0),2.1,1.3],[new THREE.Vector3(-1.3,4.7,.3),1.6,1.1],
    [new THREE.Vector3(1.1,4.5,-.4),1.5,1.0],[new THREE.Vector3(.2,6.6,.1),1.4,1.2]
  ],qualityKey==='mobile'?9:15,horizonRng,{sizeMin:1.35,sizeRange:1.10});
  const poplarHorizon=canopyCards([
    [new THREE.Vector3(0,5.1,0),.9,1.4],[new THREE.Vector3(.2,6.6,0),.83,1.6],
    [new THREE.Vector3(-.2,7.8,0),.60,1.5],[new THREE.Vector3(.12,8.7,0),.43,1.1]
  ],qualityKey==='mobile'?9:15,makeRandom(seed+451),{sizeMin:1.04,sizeRange:.67,form:1});
  const firHorizon=canopyCards(Array.from({length:6},(_,i)=>[new THREE.Vector3(0,2.7+i*.99,0),2.1-i*.29,.44]),
    qualityKey==='mobile'?6:10,makeRandom(seed+453),{sizeMin:1.36,sizeRange:.82,form:2});
  const horizonGeos=[horizonGeo,poplarHorizon,firHorizon];
  const horizonTrunk=new THREE.CylinderGeometry(.13,.35,5.1,5,1,true).translate(0,2.4,0);
  const target=qualityKey==='mobile'?65:qualityKey==='balanced'?100:145;
  for(let attempt=0;attempt<target*12&&horizon.length<target;attempt++){
    const theta=horizonRng()*Math.PI*2,rad=84+horizonRng()*54;
    const x=Math.cos(theta)*rad,z=Math.sin(theta)*rad;
    if(roadDist(x,z)<8||Math.sin(theta*7+rad*.08)<-.65)continue;
    const sc=.7+horizonRng()*.95;
    dummy.position.set(x,terrainHeight(x,z)-.1,z);dummy.rotation.set(0,horizonRng()*Math.PI*2,0);
    const k=attempt%5===1?1:attempt%5===3?2:0;dummy.scale.set(sc*(.74+horizonRng()*.45),sc,sc);dummy.updateMatrix();
    const item={matrix:dummy.matrix.clone(),color:new THREE.Color([0xc3d1ba,0xe3e8c9,0xbecab1][k])};
    horizon.push(item);horizonB[k].push(item);
  }
  batch(scene,horizonTrunk,barkMat,horizon.map(x=>({matrix:x.matrix})),false);
  horizonGeos.forEach((geo,k)=>batch(scene,geo,mats[k],horizonB[k],false));
  const hedgeGeo=canopyCards([
    [new THREE.Vector3(-.48,.66,0),.61,.80],
    [new THREE.Vector3(.05,.81,.04),.70,.95],
    [new THREE.Vector3(.55,.53,-.04),.59,.78],
    [new THREE.Vector3(0,.34,-.16),.52,.62]
  ],qualityKey==='mobile'?13:22,makeRandom(seed+68),{sizeMin:.35,sizeRange:.38});
  const hedges=[], hedgerows=[[-27,-6.8,-19.5,-6.8],[17.7,-6.7,27,-6.7],
    [-24,17.3,-17,17.3],[11.5,18.5,24,18.5],[-8,-24.4,-20,-24.4],
    [-36,-8,-36,18],[31,-11,31,-26],[8,39,26,39],[-31,-18,-31,-28],[29,7,29,21],[-34,21,-24,21],[14,-22,27,-22]];
  for(const [ax,az,bx,bz] of hedgerows){
    const len=Math.hypot(bx-ax,bz-az),n=Math.ceil(len/(qualityKey==='mobile'?1.5:.94));
    for(let k=0;k<n;k++){
      const t=(k+.5)/n,x=ax+(bx-ax)*t+(rng()-.5)*.24,z=az+(bz-az)*t+(rng()-.5)*.24;
      if(inBuilding(x,z,.9)||roadDist(x,z)<5.4)continue;
      dummy.position.set(x,terrainHeight(x,z)-.06,z);dummy.rotation.set(0,-Math.atan2(bz-az,bx-ax)+(rng()-.5)*.3,0);
      dummy.scale.set(.9+rng()*.33,.78+rng()*.55,.72+rng()*.38);dummy.updateMatrix();
      hedges.push({matrix:dummy.matrix.clone(),color:new THREE.Color([0xf0f0d9,0xe2ead0,0xfff5e1][k%3])});
      onGroundContact(x,z,1.05,.26);
    }
  }
  batch(scene,hedgeGeo,mats[3],hedges,qualityKey==='desktop');
  return {foliageAtlases:mats.length,treeSpecies:species,horizonTreeCount:horizon.length,horizonTreeTriangles:horizonB.reduce((sum,items,k)=>sum+items.length*(horizonGeos[k].index.count+horizonTrunk.index.count)/3,0),treeCount:p.length+farItems.length,nearTreeCount:p.length,backgroundTreeCount:farItems.length,treeTriangles:triangles,hedgeCount:hedges.length,hedgeTriangles:hedgeGeo.index.count/3*hedges.length};
}
// Real blade silhouettes instead of black cross-card clumps. Small curved
// vertex-coloured blades; one reusable low-triangle geometry per profile.
export function makeGrassGeometry(seed=2026,blades=12){
  const rnd=makeRandom(seed),pos=[],colors=[],indices=[],normals=[];
  const tones=[0x5d7839,0x708446,0x7c8c4c,0x818b4b,0x526b34,0x708046];
  for(let i=0;i<blades;i++){
    const angle=rnd()*Math.PI*2,dx=Math.cos(angle),dz=Math.sin(angle),r=Math.sqrt(rnd())*.23;
    const x=dx*r,z=dz*r,h=.09+rnd()*.18,w=.010+rnd()*.014,bend=.035+rnd()*.085;
    const sideX=-dz*w,sideZ=dx*w,base=pos.length/3;
    const points=[[x-sideX,0,z-sideZ],[x+sideX,0,z+sideZ],[x+dx*bend*.38+sideX*.58,h*.50,z+dz*bend*.38+sideZ*.58],[x+dx*bend*.38-sideX*.58,h*.50,z+dz*bend*.38-sideZ*.58],[x+dx*bend,h,z+dz*bend]];
    const tint=new THREE.Color(tones[i%tones.length]);
    points.forEach((v,j)=>{pos.push(...v);const shade=j===0||j===1?.63:j===4?1.03:.87;colors.push(tint.r*shade,tint.g*shade,tint.b*shade);normals.push(dx*.48,.875,dz*.48);});
    indices.push(base,base+1,base+2,base,base+2,base+3,base+3,base+2,base+4);
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeBoundingSphere();return geo;
}
export function buildMeadow(scene,texture,qualityKey,seed=2026){
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:1,color:0xf0f0d7,emissive:0x30441c,emissiveIntensity:.16,envMapIntensity:.18});
  // Blades have baked upward normals. Double-sided back faces must not invert
  // those normals into the dirt (black stippling in the old tactical view).
  mat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nif (!gl_FrontFacing) normal = -normal;');};
  mat.customProgramCacheKey=()=> 'it-v42-grass-normal';
  const geo=makeGrassGeometry(seed+21,qualityKey==='mobile'?5:7);
  const rng=makeRandom(seed+127), count=qualityKey==='mobile'?2600:qualityKey==='balanced'?5100:8800, items=[],dummy=new THREE.Object3D();
  for(let i=0;i<count*8&&items.length<count;i++){
    let x,z;
    if(i<count&&i%5===0){const along=(rng()-.5)*90,off=5.1+Math.pow(rng(),1.1)*12.5,side=rng()>.5?1:-1;if(i%2){x=along;z=off*side+Math.sin(x*.042)*1.15;}else{z=along;x=off*side+Math.sin(z*.048)*1.05;}}
    else{x=(rng()-.5)*126;z=(rng()-.5)*126;}
    if(roadDist(x,z)<4.8||inBuilding(x,z,1.15)||craterMask(x,z)>.2||Math.hypot(x-4,z-4)<5||fieldMask(x,z)>.6||(.58*hash(Math.floor(x*.27),Math.floor(z*.27))+.42*hash(Math.floor(x*.83),Math.floor(z*.83)))<.34)continue;
    const s=.58+rng()*.97;
    dummy.position.set(x,terrainHeight(x,z)-.02,z);dummy.rotation.set(0,rng()*Math.PI*2,0);dummy.scale.set(s,s*(.56+rng()*.91),s);dummy.updateMatrix();
    items.push({matrix:dummy.matrix.clone(),color:new THREE.Color([0xa6b283,0xd7d8ad,0xb6c59c,0xc5b997][Math.floor(rng()*4)])});
  }
  batch(scene,geo,mat,items,false);
  const crops=[], spacing=qualityKey==='mobile'?1.35:qualityKey==='balanced'?1.05:.82;
  for(const p of PARCELS.filter(p=>p.kind==='crop')){
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    for(let u=Math.ceil(-p.hx/.66)*.66;u<p.hx;u+=.66)
      for(let v=-p.hz+.45;v<p.hz;v+=spacing){
        const x=p.x+u*c+v*s+(rng()-.5)*.13,z=p.z-u*s+v*c+(rng()-.5)*.13;
        const f=parcelSample(x,z);if(f.parcel!==p.id||f.weight<.28||rng()>Math.pow(f.weight,1.4))continue;
        const sc=(.78+rng()*.38)*(.38+.62*f.weight);dummy.position.set(x,terrainHeight(x,z)-.02,z);
        dummy.rotation.set(0,rng()*Math.PI*2,0);dummy.scale.set(sc,sc*1.4,sc);dummy.updateMatrix();
        crops.push({matrix:dummy.matrix.clone(),color:new THREE.Color(0xd0dcb0)});
      }
  }
  batch(scene,geo,mat,crops,false);return {grassTufts:items.length,cropTufts:crops.length};
}
