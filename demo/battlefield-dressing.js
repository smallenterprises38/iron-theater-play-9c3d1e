import * as THREE from 'three';
import { makeRandom } from './render-quality.js';
import { terrainHeight, roadDist, inBuilding, CRATERS } from './slice-layout.js';

// All additions are original, local-meter geometry. The scenery is decorative,
// not part of Simulation Core navigation/collision.
export const WALLS=[
  [-19.2,-5.9,-15.0,-5.9],[-12.6,-5.9,-10,-5.9],
  [-19.2,-5.9,-19.2,-17],[-19.2,-17,-11.4,-17],
  [-5.9,-23.9,-5.9,-15.0],[5.8,-15.0,5.8,-9.6],
  [17.7,-5.8,27.7,-5.8],[27.7,-5.8,27.7,-16.5],[27.7,-16.5,20.2,-16.5],
  [-20.1,6.1,-16.9,6.1],[-13.0,6.1,-10,6.1],
  [10.1,6.0,13.4,6.0],[17.7,6.0,22.0,6.0]
];
export const FENCES=[
  [-20.4,6.8,-20.4,17.1],[-20.4,17.1,-10.0,17.1],
  [-28.8,6.8,-23.0,6.8],[-31.4,8,-31.4,19],[-31.4,19,-22.1,19],
  [9.6,16.9,14.4,16.9],[17.2,16.9,23.1,16.9],[23.1,16.9,23.1,24.5],[23.1,24.5,10.6,24.5],
  [-25.8,-17.4,-25.8,-8.4],[-25.8,-8.4,-21.0,-8.4],
  [-27.8,-23.7,-10.4,-23.7],[29.1,6.7,55.0,6.7]
];
export function buildBattlefieldDressing(scene,mats,profile='desktop',seed=2026,onContact=()=>{}){
  const rnd=makeRandom(seed+412),dummy=new THREE.Object3D(),batches=new Map();
  const box=new THREE.BoxGeometry(1,1,1),chip=new THREE.DodecahedronGeometry(.5,0);
  const cylinder=new THREE.CylinderGeometry(.5,.5,1,12), ring=new THREE.TorusGeometry(.5,.095,5,14);
  const own=(material,color)=>{const m=material.clone();m.color.setHex(color);m.roughness=.94;return m;};
  const plain=color=>new THREE.MeshStandardMaterial({color,roughness:.94,metalness:0,envMapIntensity:.22});
  const stone=own(mats.stone,0xb8b09e),cap=own(mats.stone,0xd1c9b5),brick=own(mats.brick,0xb7a495),
    wood=own(mats.wood,0x927c62), darkwood=own(mats.wood,0x574b38),
    plaster=own(mats.cream,0xbeb39a),metal=own(mats.metal,0x8c8170),
    straw=plain(0x9d8b4f),tyre=plain(0x33342e),blue=plain(0x46656c),white=plain(0xc5c4aa),ash=plain(0x4a443b);
  const palette=[0xffffff,0xdfd7c3,0xb5b0a1,0xcac9b8];
  function put(g,m,x,y,z,sx,sy,sz,yaw=0,rx=0,rz=0){
    const key=g.uuid+m.uuid;
    if(!batches.has(key))batches.set(key,{g,m,instances:[]});
    dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);dummy.rotation.set(rx,yaw,rz);dummy.updateMatrix();
    batches.get(key).instances.push({matrix:dummy.matrix.clone(),color:new THREE.Color(palette[Math.floor(rnd()*palette.length)])});
  }
  const b=(m,x,y,z,sx,sy,sz,yaw=0,rx=0,rz=0)=>put(box,m,x,y,z,sx,sy,sz,yaw,rx,rz);
  const usable=(x,z)=>roadDist(x,z)>5.0&&!inBuilding(x,z,.22);
  let wallMeters=0,fenceMeters=0,yardProps=0,rubblePieces=0;
  for(const [ax,az,bx,bz] of WALLS){
    const len=Math.hypot(bx-ax,bz-az),n=Math.ceil(len/.84),yaw=-Math.atan2(bz-az,bx-ax);
    const h=.68+rnd()*.23;
    for(let i=0;i<n;i++){
      const t=(i+.5)/n,x=ax+(bx-ax)*t,z=az+(bz-az)*t;
      if(!usable(x,z))continue;
      const y=terrainHeight(x,z),dx=len/n;
      for(let row=0;row<3;row++){
        const w=dx*(.96+rnd()*.035);
        b(stone,x,y+(row+.5)*h/3-.055,z,w,h/3+.015,.38+(row===0?.12:0),yaw,0,(rnd()-.5)*.045);
      }
      b(cap,x,y+h-.015,z,dx*.99,.13,.48,yaw,0,(rnd()-.5)*.055);
      if(i%5===0)b(stone,x,y+h*.51,z,.49,h+.16,.53,yaw);
      onContact(x,z,.85,.23);wallMeters+=dx;
    }
  }
  for(const [ax,az,bx,bz] of FENCES){
    const len=Math.hypot(bx-ax,bz-az),n=Math.ceil(len/2.1),yaw=-Math.atan2(bz-az,bx-ax),dx=(bx-ax)/n,dz=(bz-az)/n;
    for(let i=0;i<=n;i++){
      const x=ax+dx*i,z=az+dz*i,y=terrainHeight(x,z);
      if(!usable(x,z))continue;
      b(darkwood,x,y+.50,z,.14,1.08,.14,yaw,0,(rnd()-.5)*.10);
      if(i===n||!usable(x+dx,z+dz)||!usable(x+dx*.5,z+dz*.5))continue;
      const y2=terrainHeight(x+dx,z+dz),tilt=Math.atan2(y2-y,len/n);
      // Fence rails follow the local grade, leaving gates between segments.
      for(const h of [.31,.76])b(wood,x+dx*.5,(y+y2)/2+h,z+dz*.5,len/n,.11,.095,yaw,0,tilt);
      onContact(x,z,.38,.15);fenceMeters+=len/n;
    }
  }
  function prop(x,z,fn){
    if(!usable(x,z))return;
    fn(terrainHeight(x,z));yardProps++;onContact(x,z,1.05,.24);
  }
  function crate(x,z,sc=1){
    prop(x,z,y=>{
      const yaw=(rnd()-.5)*1.5;
      b(wood,x,y+.24*sc,z,.66*sc,.48*sc,.55*sc,yaw);
      for(const a of [-1,1])b(darkwood,x+a*.23*sc*Math.cos(yaw),y+.49*sc,z-a*.23*sc*Math.sin(yaw),.08*sc,.045*sc,.57*sc,yaw);
    });
  }
  function barrel(x,z,sc=1){
    prop(x,z,y=>{
      put(cylinder,metal,x,y+.42*sc,z,.56*sc,.84*sc,.56*sc);
      for(const h of [.16,.66])put(cylinder,ash,x,y+h*sc,z,.59*sc,.055*sc,.59*sc);
    });
  }
  function bale(x,z){
    prop(x,z,y=>{
      put(cylinder,straw,x,y+.47,z,.90,.85,.90,0,0,Math.PI/2);
      for(const off of [-.26,.26])put(ring,darkwood,x+off,y+.47,z,.82,.82,.82,Math.PI/2);
    });
  }
  function cart(x,z){
    prop(x,z,y=>{
      b(darkwood,x,y+.60,z,1.06,.16,2.1);
      for(const side of [-1,1]){
        b(wood,x+side*.51,y+.83,z,.07,.35,2.05);
        put(ring,tyre,x+side*.70,y+.39,z,.69,.69,.69,Math.PI/2);
        put(cylinder,wood,x+side*.70,y+.39,z,.18,.13,.18,0,0,Math.PI/2);
        for(let i=0;i<6;i++)b(wood,x+side*.70,y+.39,z,.065,.51,.055,0,i*Math.PI/3);
        b(darkwood,x+side*.39,y+.50,z-1.42,.09,.11,1.25);
      }
      b(wood,x,y+.80,z+1.02,1.0,.32,.08);
    });
  }
  [[-21.1,9.1],[-22.0,9.6],[18.8,-15.7],[26.5,-17.4],[10.5,18.3],[11.3,18.5],[-10.6,-16.8]].forEach(([x,z])=>crate(x,z,.8+rnd()*.4));
  [[-21.3,8.0],[26.7,-15.2],[-9.9,-15.3],[21.5,17.9],[10.2,19.5]].forEach(([x,z])=>barrel(x,z,.8+rnd()*.25));
  cart(-22.2,6.9);cart(29.4,-8.4);
  for(const [x,z] of [[-24,24],[-25.3,24.4],[-23,25.1],[21,-25],[22.4,-24.6],[23.5,-26.1],[36,-49],[38,-49.4]])bale(x,z);
  for(const [x,z,angle] of [[-5.0,-6.8,.05],[5.6,19.4,Math.PI/2],[22.6,-4.9,Math.PI/2]]){
    // Small weathered directional roadside signs with a simple painted stripe.
    if(inBuilding(x,z,.3)||roadDist(x,z)<4.4)continue;
    const y=terrainHeight(x,z);b(metal,x,y+.96,z,.075,1.98,.075);
    b(blue,x,y+1.77,z,.76,.30,.055,angle);
    const sn=Math.sin(angle)*.033,cs=Math.cos(angle)*.033;
    b(white,x+sn,y+1.77,z+cs,.54,.035,.01,angle);yardProps++;
  }

  // Localized rubble fans. Never scatter high props across the vehicles or
  // squad's demo positions; craters/debris are just visual dressing.
  const safe=(x,z)=>!inBuilding(x,z,.08)&&Math.hypot(x+5,z-.65)>4.4&&Math.hypot(x+.5,z-12.4)>3.5&&!(x>-.5&&x<8&&z>1&&z<6.2);
  const rubble=(x,z,size)=>{
    if(!safe(x,z))return;
    const y=terrainHeight(x,z),kind=rnd(), mat=kind<.46?brick:kind<.72?stone:kind<.9?plaster:ash;
    const h=size*(.35+rnd()*.42);put(kind<.52?box:chip,mat,x,y+h*.22,z,size,h,size*(.50+rnd()*.68),rnd()*6.28,(rnd()-.5)*.4,(rnd()-.5)*.5);
    rubblePieces++;
  };
  const per=profile==='mobile'?20:profile==='balanced'?32:45;
  for(const [cx,cz,r] of CRATERS)for(let i=0;i<per;i++){
    const a=rnd()*Math.PI*2,d=r*(.66+rnd()*1.08);
    rubble(cx+Math.cos(a)*d,cz+Math.sin(a)*d,.045+rnd()*.18);
  }
  for(let i=0;i<per*4;i++){
    const x=8+rnd()*7.8,z=-5.6+Math.pow(rnd(),1.7)*6;
    rubble(x,z,.07+rnd()*.25);
  }
  let dressingTriangles=0;
  for(const {g,m,instances} of batches.values()){
    const mesh=new THREE.InstancedMesh(g,m,instances.length);mesh.name='V42 battlefield dressing';
    instances.forEach((v,i)=>{mesh.setMatrixAt(i,v.matrix);mesh.setColorAt(i,v.color);});
    mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
    mesh.castShadow=profile!=='mobile';mesh.receiveShadow=true;scene.add(mesh);
    dressingTriangles+=(g.index?g.index.count:g.attributes.position.count)/3*instances.length;
  }
  return {wallMeters:Math.round(wallMeters),fenceMeters:Math.round(fenceMeters),yardProps,rubblePieces,dressingTriangles,dressingBatches:batches.size};
}
