import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, terrainHeight, hash } from './slice-layout.js';

// A genuinely different building kit: metric texture UVs, recessed window bays,
// open upper floors and broken masonry on the damaged corner. Batch by material.
const boxCache = new Map();
function brickBox(w,h,d){
  const key=[w,h,d].join('|'); if(boxCache.has(key))return boxCache.get(key).clone();
  const g=new THREE.BoxGeometry(w,h,d); const uv=g.attributes.uv, p=g.attributes.position, n=g.attributes.normal;
  // Tiles have real-world repeat size, independent of the object size.
  for(let i=0;i<uv.count;i++){
    const nx=Math.abs(n.getX(i)),ny=Math.abs(n.getY(i));
    uv.setXY(i,nx>.5?p.getZ(i):p.getX(i),ny>.5?p.getZ(i):p.getY(i));
  }
  boxCache.set(key,g);return g.clone();
}
function taperWall(width,height,depth,topPoints){
  const shape=new THREE.Shape();shape.moveTo(-width/2,0);shape.lineTo(width/2,0);
  for(const [x,y] of [...topPoints].reverse())shape.lineTo(x,y);
  shape.closePath();const g=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false});g.translate(0,0,-depth/2);
  const p=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<p.count;i++)uv.setXY(i,p.getX(i),p.getY(i));
  g.computeVertexNormals();return g;
}
function gable(depth,rise,thick){
  return taperWall(depth,rise,thick,[[-depth/2,0],[0,rise],[depth/2,0]]);
}
function house(spec,mats){
  const root=new THREE.Group(), pools=new Map();
  root.name=spec.id;
  const fixture=(geo,mat,x,y,z,rx=0,ry=0,rz=0)=>{
    if(geo.index){const expanded=geo.toNonIndexed();geo.dispose();geo=expanded;}
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)),new THREE.Vector3(1,1,1)));
    if(!pools.has(mat))pools.set(mat,[]);pools.get(mat).push(geo);
  };
  const b=(mat,w,h,d,x,y,z,rx=0,ry=0,rz=0)=>fixture(brickBox(w,h,d),mat,x,y,z,rx,ry,rz);
  const {w,d,h,rise,type}=spec, wall=mats[spec.finish], roof=mats[spec.roof], thick=.28;
  const tall=h>4.5, destroyed=type==='ruin';
  b(mats.stone,w+.22,.50,d+.22,0,.12,0);
  b(mats.floor,w-.08,.15,d-.08,0,.36,0);
  // Wall bays constructed as lintel/sill/pier segments, not glass painted on solid blocks.
  function facade(length,depth,angle,front,damage=false){
    const c=Math.cos(angle),s=Math.sin(angle);
    const add=(mat,W,H,D,x,y,z)=>b(mat,W,H,D,x*c+z*s,y,-x*s+z*c,0,angle);
    const count=Math.max(2,Math.round(length/2.35)), span=length/count, stories=tall?2:1, story=(h-.42)/stories;
    for(let level=0;level<stories;level++){
      const y0=.42+level*story;
      for(let j=0;j<count;j++){
        const cx=-length/2+span*(j+.5);
        if(damage && ((level===1&&j>=count-2)||(level===0&&j===count-1))){
          // Jagged exposed edge survives with actual openings and a fractured wall cap.
          const keep=(j===count-1)?.28:.42, height=level===0?1.15:.66;
          const g=taperWall(span*keep,height,thick,[[-span*keep/2,height*.65],[-span*keep*.22,height],[span*keep*.05,height*.78],[span*keep/2,height*.35]]);
          fixture(g,mats.brick,cx-span*.30,y0,depth,0,angle);
          continue;
        }
        const door=front&&level===0&&j===Math.floor(count/2), garage=door&&(type==='barn'||type==='workshop');
        const winW=garage?span*.82:door?Math.min(span*.61,1.05):Math.min(span*.59,type==='workshop'?1.45:.98);
        const openH=garage?Math.min(story-.3,2.2):door?Math.min(2.15,story-.2):Math.min(1.48,story*.60);
        const sill=door?0:.78, top=Math.max(.08,story-sill-openH);
        const pier=(span-winW)/2;
        add(wall,pier+.01,story,thick,cx-winW/2-pier/2,y0+story/2,depth);
        add(wall,pier+.01,story,thick,cx+winW/2+pier/2,y0+story/2,depth);
        if(sill>0)add(wall,winW,sill,thick,cx,y0+sill/2,depth);
        add(wall,winW,top,thick,cx,y0+sill+openH+top/2,depth);
        const oy=y0+sill+openH/2;
        if(door){
          add(garage?mats.metal:mats.door,winW-.07,openH-.06,.05,cx,oy,depth-.08);
          if(!garage)add(mats.metal,.045,.045,.09,cx+winW*.32,oy,depth-.025);
        } else {
          const broken=destroyed&&hash(cx,level+.3)>.36;
          if(!broken)add(mats.glass,winW-.08,openH-.08,.04,cx,oy,depth-.09);
          else add(mats.dark,winW-.13,openH-.12,.04,cx,oy,depth-.16);
          for(const sgn of [-1,1]){
            add(mats.trim,.085,openH+.08,.11,cx+sgn*winW*.5,oy,depth+.065);
            add(mats.trim,winW+.13,.085,.11,cx,oy+sgn*openH*.5,depth+.065);
          }
          add(mats.frame,.045,openH-.04,.055,cx,oy,depth+.015);
          if(!broken)add(mats.frame,winW-.04,.045,.055,cx,oy+.07,depth+.015);
          add(mats.stone,winW+.24,.105,.35,cx,y0+sill-.04,depth+.07);
          if(type==='house' && spec.finish!=='brick' && hash(cx,level+9)>.3){
            for(const sign of [-1,1]){
              const sw=winW*.34;
              add(mats.shutter,sw,openH+.06,.07,cx+sign*(winW*.5+sw*.54),oy,depth+.13);
              for(let k=0;k<6;k++)add(mats.frame,sw*.82,.023,.04,cx+sign*(winW*.5+sw*.54),oy-openH*.38+k*openH*.15,depth+.18);
            }
          }
        }
      }
    }
    if(!damage)add(mats.stone,length+.09,.12,.34,0,h-.05,depth);
  }
  // +Z is the street-facing side; nearest ruined wing has missing upper bays.
  facade(w,d/2,0,true,destroyed);facade(w,d/2,Math.PI,false,false);
  facade(d,w/2,Math.PI/2,false,false);facade(d,w/2,-Math.PI/2,false,destroyed);
  if(tall){
    const fw=destroyed?w*.56:w-.44;
    b(mats.floor,fw,.20,d-.42,destroyed?-w*.22:0,2.75,0);
    if(destroyed){
      for(let k=0;k<9;k++)b(mats.wood,.11,.14,d-.28,-w*.44+k*.43,2.68,0);
      for(let k=0;k<4;k++)b(mats.wood,1.7,.12,.16,w*.15+k*.37,2.62-k*.32,.4+k*.45,0,0,-.27);
    }
  }
  // Gabled roof with gutters, exposed rafters and broken roof on the damaged house.
  const half=d*.5+.32, slope=Math.atan2(rise,half), roofLen=Math.hypot(half,rise);
  for(const sign of [-1,1]){
    const width=destroyed?(sign===1?w*.47:w*.72):w+.66;
    const rx=destroyed?(-w*.5+width*.5-.16):0;
    b(roof,width,.135,roofLen+.12,rx,h+rise*.5,sign*half*.5,sign*slope);
    b(mats.wood,width,.13,.13,rx,h-.015,sign*half);
    b(mats.metal,width,.095,.105,rx,h-.10,sign*(half+.07));
    if(!destroyed)b(mats.metal,.085,h-.2,.09,w*.44,(h-.2)*.5,sign*(half-.13));
  }
  fixture(gable(d,rise,.24),wall,-w/2,h,0,0,-Math.PI/2);
  if(!destroyed)fixture(gable(d,rise,.24),wall,w/2,h,0,Math.PI/2);
  else {
    for(let j=0;j<6;j++){
      const x=-w*.33+j*w*.15;
      for(const sign of [-1,1])b(mats.wood,.13,.17,roofLen,x,h+rise*.5-.12,sign*half*.5,sign*slope);
    }
    // A fractured gable remnant and roof debris, rather than a texture-only state.
    fixture(taperWall(d,rise,.28,[[-d/2,.25],[-d*.31,1.4],[-d*.14,.38],[0,.65],[d*.30,.21],[d/2,.10]]),mats.brick,w/2,h,0,0,Math.PI/2);
  }
  b(roof,destroyed?w*.54:w+.60,.16,.19,destroyed?-w*.23:0,h+rise+.08,0);
  if(type!=='barn'){
    b(mats.brick,.59,1.35,.61,-w*.28,h+rise*.7+.67,-d*.13);
    b(mats.stone,.72,.10,.72,-w*.28,h+rise*.7+1.37,-d*.13);
  }
  // Add real porch steps. No floating facades.
  b(mats.stone,1.32,.19,.52,0,.28,d/2+.24);
  b(mats.stone,1.52,.11,.70,0,.16,d/2+.47);
  for(const [mat,geos] of pools){
    const merged=mergeGeometries(geos,false); if(!merged)throw new Error('incompatible village geometry');
    for(const g of geos)g.dispose();
    const mesh=new THREE.Mesh(merged,mat);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
  }
  root.position.set(spec.x,terrainHeight(spec.x,spec.z)-.10,spec.z);
  root.rotation.y=spec.yaw;root.userData.ruined=destroyed;return root;
}
export function buildVillage(scene,mats){
  const roots=BUILDINGS.map(b=>house(b,mats));roots.forEach(x=>scene.add(x));return roots;
}

// Surface weathering uses world-independent local coordinates; no extra texture
// fetches or post-processing needed. Remains a standard PBR material.
export function weatherArchitecture(material,{roof=false}={}){
  material.customProgramCacheKey=()=>roof?'it-v4-weather-roof':'it-v4-weather-masonry';
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 itBuildingPos;').replace('#include <begin_vertex>','#include <begin_vertex>\nitBuildingPos=transformed;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 itBuildingPos;\nfloat itBHash(vec2 q){q=fract(q*vec2(123.4,456.7));q+=dot(q,q+45.3);return fract(q.x*q.y);}\nfloat itBNoise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.0-2.0*f);return mix(mix(itBHash(i),itBHash(i+vec2(1.,0.)),f.x),mix(itBHash(i+vec2(0.,1.)),itBHash(i+vec2(1.)),f.x),f.y);}')
      .replace('#include <color_fragment>',`#include <color_fragment>
      float itBuildingLuma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(itBuildingLuma),${roof?'.32':'.14'});
      float itBW=itBNoise(itBuildingPos.xz*.9+vec2(itBuildingPos.y*.22));
      float itStreak=itBNoise(vec2((itBuildingPos.x+itBuildingPos.z)*5.,itBuildingPos.y*.55));
      diffuseColor.rgb*=.89+itBW*.17;
      ${roof?'diffuseColor.rgb*=.92+itStreak*.10;':'diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.67,.66,.57),(1.0-smoothstep(.15,1.35,itBuildingPos.y))*.38); diffuseColor.rgb*=1.0-.12*smoothstep(.53,.80,itStreak);'}`);
  };
  return material;
}

// Demo-only geometry state change. Deliberately separate from simulation V2.1.
export function damageVillageBuilding(scene,roots,id,mats){
  const index=roots.findIndex(r=>r.name===id);
  const spec=BUILDINGS.find(b=>b.id===id);
  if(index<0||!spec||roots[index].userData.ruined)return null;
  const previous=roots[index],replacement=house({...spec,type:'ruin'},mats);
  replacement.position.copy(previous.position);replacement.quaternion.copy(previous.quaternion);
  scene.remove(previous);scene.add(replacement);roots[index]=replacement;
  previous.traverse(o=>{if(o.isMesh)o.geometry.dispose();});
  return replacement;
}
