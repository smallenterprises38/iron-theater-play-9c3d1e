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
          const fx=cx-span*.30;
          fixture(g,mats.brick,fx*c+depth*s,y0,-fx*s+depth*c,0,angle);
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
      for(let j=0;j<Math.ceil((d-.55)/.27);j++){
        const z=-d*.5+.36+j*.27, len=fw-.08+hash(z,w)*.24;
        b(mats.wood,len,.055,.23,-w*.22,2.88,z);
      }
    }
    if(destroyed){
      for(let k=0;k<9;k++)b(mats.wood,.11,.14,d-.28,-w*.44+k*.43,2.68,0);
      for(let k=0;k<4;k++)b(mats.wood,1.7,.12,.16,w*.15+k*.37,2.62-k*.32,.4+k*.45,0,0,-.27);
    }
  }
  // Gabled roof with gutters, exposed rafters and broken roof on the damaged house.
  const overhang=.32, half=d*.5+overhang, slope=Math.atan2(rise,d*.5);
  const eaveY=h-overhang*Math.tan(slope), roofLen=half/Math.cos(slope), roofY=(h+rise+eaveY)*.5;
  for(const sign of [-1,1]){
    const width=destroyed?(sign===1?w*.47:w*.72):w+.66;
    const rx=destroyed?(-w*.5+width*.5-.16):0;
    b(roof,width,.135,roofLen+.12,rx,roofY+.055,sign*half*.5,sign*slope);
    b(mats.wood,width,.13,.13,rx,eaveY-.015,sign*half);
    b(mats.metal,width,.095,.105,rx,eaveY-.10,sign*(half+.07));
    if(!destroyed)b(mats.metal,.085,h-.2,.09,w*.44,(eaveY-.2)*.5,sign*(half-.13));
  }
  fixture(gable(d,rise,.24),wall,-w/2,h,0,0,-Math.PI/2);
  // Raking fascia follows the same roof profile on both gable ends.
  for(const end of [-1,1]) if(end===-1||!destroyed){
    for(const sign of [-1,1])b(mats.wood,.11,.14,roofLen+.12,end*(w*.5+.27),roofY+.015,sign*half*.5,sign*slope);
  }
  if(!destroyed)fixture(gable(d,rise,.24),wall,w/2,h,0,0,Math.PI/2);
  else {
    for(let j=0;j<6;j++){
      const x=-w*.33+j*w*.15;
      for(const sign of [-1,1])b(mats.wood,.13,.17,roofLen,x,roofY-.12,sign*half*.5,sign*slope);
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
export function weatherArchitecture(material,{roof=false,plaster=false,ground=false,interior=false}={}){
  const mode=roof?'roof':plaster?'plaster':ground?'ground':interior?'interior':'masonry';
  material.customProgramCacheKey=()=>`it-v41-weather-${mode}`;
  material.onBeforeCompile=shader=>{
    // Local building coordinates are metric; ground uses instance-transformed world
    // coordinates so neighbouring paving slabs are not identical.
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 itBuildingPos;').replace('#include <begin_vertex>',`#include <begin_vertex>
      itBuildingPos=transformed;
      ${ground?'#ifdef USE_INSTANCING\nitBuildingPos=(instanceMatrix*vec4(transformed,1.0)).xyz;\n#endif':''}`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 itBuildingPos;
float itBHash(vec2 q){q=fract(q*vec2(123.4,456.7));q+=dot(q,q+45.3);return fract(q.x*q.y);}
float itBNoise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.0-2.0*f);return mix(mix(itBHash(i),itBHash(i+vec2(1.,0.)),f.x),mix(itBHash(i+vec2(0.,1.)),itBHash(i+vec2(1.)),f.x),f.y);}
vec2 itWallUV(vec3 p){
  // Project onto the dominant face using derivatives. Avoid diagonal texture stretching.
  vec3 n=abs(cross(dFdx(p),dFdy(p)));
  return n.y>max(n.x,n.z)?p.xz:n.x>n.z?p.zy:p.xy;
}
float itPlasterGrain(vec2 q){
  float fine=itBNoise(q*39.0), mid=itBNoise(q*8.2);
  float macro=itBNoise(q*1.35+vec2(3.1,-7.2));
  return .47*macro+.33*mid+.20*fine;
}
`)
      .replace('#include <color_fragment>',`#include <color_fragment>
      vec2 itBQ=itWallUV(itBuildingPos);
      float itBuildingLuma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      float itBuildingGrain=itPlasterGrain(itBQ);
      float itBuildingBlotch=smoothstep(.43,.73,itBNoise(itBQ*.83+3.0)*.63+itBNoise(itBQ*3.1)*.37);
      float itBuildingStreak=itBNoise(vec2(itBQ.x*6.5,itBQ.y*.52));
      float itBuildingDamp=(1.0-smoothstep(.10,1.1+itBNoise(itBQ*1.1)*.9,itBuildingPos.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(itBuildingLuma),${roof?'.20':'.10'});
      ${plaster?`
        // Mottled render, plaster pores and discoloured exposed substrate.
        float itFlake=smoothstep(.60,.78,itBNoise(itBQ*4.4)*.60+itBNoise(itBQ*.75)*.40);
        float itHair=1.0-smoothstep(.015,.05,abs(fract(itBQ.x*.71+itBNoise(itBQ*2.7)*.47)-.5));
        itHair*=smoothstep(.59,.82,itBNoise(itBQ*1.8-11.0));
        diffuseColor.rgb*=.63+itBuildingGrain*.70;
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.58,.47,.36),itFlake*.53);
        diffuseColor.rgb*=1.0-itBuildingBlotch*.28-itHair*.30;
        diffuseColor.rgb*=1.0-itBuildingDamp*.36;
        diffuseColor.rgb*=1.0-smoothstep(.55,.82,itBuildingStreak)*.15;
      `:roof?`
        diffuseColor.rgb*=.68+itBuildingGrain*.45;
        diffuseColor.rgb*=1.0-itBuildingBlotch*.23;
      `:ground?`
        diffuseColor.rgb*=.65+itBuildingGrain*.62;
        diffuseColor.rgb*=1.0-itBuildingBlotch*.34;
      `:interior?`
        diffuseColor.rgb*=.50+itBuildingGrain*.45;
      `:`
        diffuseColor.rgb*=.72+itBuildingGrain*.42;
        diffuseColor.rgb*=1.0-itBuildingBlotch*.24-itBuildingDamp*.24;
      `}
      `);
    if(plaster||ground){
      // A low-amplitude height gradient adds micro relief where the base plaster
      // normal photograph contains little information. Derivative AA at distance.
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec2 itBNQ=itWallUV(itBuildingPos);
      float itBRelief=itPlasterGrain(itBNQ);
      vec3 itBDX=dFdx(-vViewPosition),itBDY=dFdy(-vViewPosition);
      vec3 itBR1=cross(itBDY,normal),itBR2=cross(normal,itBDX);
      float itBDet=dot(itBDX,itBR1);
      vec3 itBGrad=sign(itBDet)*(dFdx(itBRelief)*itBR1+dFdy(itBRelief)*itBR2);
      normal=normalize(normal*max(abs(itBDet),.0000001)-itBGrad*.020);
      `);
    }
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
