// Optional development-only exporter: real assembled scene geometry to glTF.
// Uses sharp for offline image baking. This is NOT a WebGL screenshot; custom
// GLSL, sprites, postprocessing and realtime lights are not exported.
import * as THREE from 'three';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { layerWeights, hash, noise, SLICE, roadEW,roadNS,groundContact,parcelSample,craterMask } from '../demo/slice-layout.js';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const root=new URL('../',import.meta.url);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
async function bakeGround(out){
  const files=['demo/assets/textures/grass_ground_diff.jpg','assets/textures/brown_mud_leaves_01_diff.jpg','demo/assets/textures/worn_asphalt_diff.jpg','assets/textures/brown_mud_diff.jpg','demo/assets/textures/gravel_road_diff.jpg'];
  const textures=await Promise.all(files.map(f=>sharp(new URL(f,root).pathname).resize(256,256,{fit:'fill'}).removeAlpha().raw().toBuffer()));
  // Approximate the calibrated runtime colour mixing in a baked map for the
  // offline geometry inspector only. Runtime GLSL remains the source of truth.
  const dim=1536, rgb=new Uint8Array(dim*dim*3),freq=[.33,.45,.62,.38,.48];
  const linear=v=>v<.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);
  const srgb=v=>v<.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055;
  const sample=(a,x,z,c)=>{const u=x*freq[a],v=z*freq[a];const ix=Math.floor((u-Math.floor(u))*256),iz=Math.floor((1-(v-Math.floor(v)))*255);return linear(textures[a][(iz*256+ix)*3+c]/255);};
  const shade=(a,x,z)=>sample(a,x,z,0)*.2126+sample(a,x,z,1)*.7152+sample(a,x,z,2)*.0722;
  for(let j=0;j<dim;j++)for(let i=0;i<dim;i++){
    const x=(i+.5)/dim*SLICE.visualHalf*2-SLICE.visualHalf,z=(j+.5)/dim*SLICE.visualHalf*2-SLICE.visualHalf;
    const [road,mud,forest,rock]=layerWeights(x,z),g=Math.max(0,1-road-mud-forest-rock),sum=Math.max(.001,g+road+mud+forest+rock);
    const weights=[g,forest,road,mud,rock].map(v=>v/sum);
    const macro=.76+.38*noise(x*.055,z*.055)+.18*noise(x*.20,z*.20);
    const ew=Math.abs(z-roadEW(x)),ns=Math.abs(x-roadNS(z)),dist=Math.min(ew,ns);
    const field=parcelSample(x,z),scorch=craterMask(x,z);
    const row=.5+.5*Math.cos(field.row*(field.kind==="crop"?1.52:1.15)*Math.PI*2);
    const paint=(.25+.75*noise(x*2.7,z*2.7))*(1-scorch)* (Math.hypot(x,z)>6&&((ew<.10&&((x*.22%1+1)%1)>.45)||(ns<.10&&((z*.22%1+1)%1)>.45))?road*.32:0);
    const patch=noise(x*.24-9,z*.24+12),grassLight=clamp(.42+shade(0,x,z)*4.2+shade(0,x*3.88+4.2,z*3.88-1.7)*1.5,.46,1.70);
    const asphalt=shade(2,x,z)*.30+shade(2,x*3.87-2.2,z*3.87+5.1)*.20;
    const edge=clamp((dist-2.34)/1.03,0,1)*(.36+.64*noise(x*.83,z*.83));
    const wear=.74+.48*noise(x*.31,z*.31)+.17*noise(x*1.2,z*1.2);
    const rut=Math.exp(-Math.pow((dist-1.15)/.34,2))+Math.exp(-Math.pow((dist-2.35)/.30,2))*.7;
    const occlusion=1-groundContact(x,z)*.65;
    const trackCenter=roadEW(x)+.89*clamp((x+23)/18,0,1)+.22*(x+5)*Math.exp(-Math.pow((x+5)/7,2));
    const track=clamp(1-Math.abs(Math.abs(z-trackCenter)-1.2)/.4,0,1)*clamp((x+42)/10,0,1)*clamp((-4-x)/2,0,1)*(.35+.65*noise(x*3.4,z*3.4));
    for(let c=0;c<3;c++){
      const grass=([.041,.060,.018][c]+[.041,.052,.014][c]*patch)*grassLight;
      const wood=(sample(1,x,z,c)*[.55,.65,.41][c])*.68+grass*.58*.32;
      let roadCol=(([.017,.018,.016][c]+asphalt)*wear*(1-rut*.20))*(1-edge*.74)+[.066,.043,.027][c]*edge*.74;
      roadCol=roadCol*(1-track*.65)+[.085,.056,.031][c]*track*.65;
      const m=sample(3,x,z,c)*[.65,.55,.44][c],gr=sample(4,x,z,c)*[.56,.59,.56][c];
      let col=((grass*weights[0]+wood*weights[1]+m*weights[3]+gr*weights[4])*macro+roadCol*weights[2]);
      if(field.weight){
        const plow=(m*.8+[.016,.009,.005][c])*(.62+row*.63);
        const stubble=([.100,.072,.032][c]+row*[.06,.061,.034][c])*(.72+grassLight*.34);
        const crop=plow*(1-row)+[.047,.079,.022][c]*(.68+grassLight*.55)*row;
        const fc=field.kind==='plow'?plow:field.kind==='stubble'?stubble:crop;
        col=col*(1-field.weight*.94)+fc*macro*field.weight*.94;
      }
      col=(col*(1-scorch*.82)+[.027,.023,.016][c]*scorch*.82)*occlusion;
      rgb[(j*dim+i)*3+c]=Math.round(255*clamp(srgb(Math.max(0,col*(1-paint)+[.42,.40,.35][c]*paint)),0,1));
    }
  }
  const file=path.join(out,'terrain-preview-bake.png');
  await sharp(rgb,{raw:{width:dim,height:dim,channels:3}}).png().toFile(file);return file;
}
function bbox(array){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<array.length;i++) {let j=i%3;min[j]=Math.min(min[j],array[i]);max[j]=Math.max(max[j],array[i]);}return{min,max};}
export async function exportScene(scene,camera,out){
  await fs.mkdir(path.join(out,'images'),{recursive:true});
  const groundPath=await bakeGround(out);
  const sky=scene.background?.image;
  if(sky?.data)await sharp(sky.data,{raw:{width:sky.width,height:sky.height,channels:4}}).flip().png().toFile(path.join(out,'sky-preview.png'));
  const doc={asset:{version:'2.0',generator:'Iron Theater V4.2 offline geometry inspector'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],textures:[],images:[],samplers:[{wrapS:10497,wrapT:10497,magFilter:9729,minFilter:9987}],accessors:[],bufferViews:[],buffers:[{uri:'scene.bin',byteLength:0}],cameras:[],extensionsUsed:['KHR_texture_transform']};
  let cursor=0;const buffers=[],imageMap=new Map(),textureMap=new Map(),materialMap=new Map();
  function access(values,type,componentType,target,position=false){
    const src=Buffer.from(values.buffer,values.byteOffset,values.byteLength),pad=(4-cursor%4)%4;
    if(pad){buffers.push(Buffer.alloc(pad));cursor+=pad;}
    const idx=doc.bufferViews.length;doc.bufferViews.push({buffer:0,byteOffset:cursor,byteLength:src.length,target});
    cursor+=src.length;buffers.push(src);
    const obj={bufferView:idx,componentType,count:values.length/({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[type]),type};
    if(position)Object.assign(obj,bbox(values));doc.accessors.push(obj);return doc.accessors.length-1;
  }
  async function imageFor(file){
    if(imageMap.has(file))return imageMap.get(file);
    const index=doc.images.length;imageMap.set(file,index);
    const name='tex-'+index+'.png';
    await sharp(file).ensureAlpha().png().toFile(path.join(out,'images',name));
    doc.images.push({uri:'images/'+name});
    return index;
  }
  async function getTexture(texture,fileOverride){
    const file=fileOverride||texture?.image?.previewPath;if(!file)return null;
    const key=file;if(!textureMap.has(key)){
      const index=doc.textures.length;doc.textures.push({sampler:0,source:await imageFor(file)});textureMap.set(key,index);
    }
    const info={index:textureMap.get(key)};
    if(texture&&(texture.repeat.x!==1||texture.repeat.y!==1)){
      info.extensions={KHR_texture_transform:{scale:[texture.repeat.x,texture.repeat.y],offset:[0,texture.flipY?1-texture.repeat.y:0]}};
    }
    return info;
  }
  async function getMaterial(mat,ground=false){
    const key=ground?'terrain':mat.uuid;if(materialMap.has(key))return materialMap.get(key);
    const presentation=mat.customProgramCacheKey?.()||'';
    const m={name:presentation.startsWith('it-v41-weather-')?presentation+'-'+key:mat.name||key,pbrMetallicRoughness:{baseColorFactor:ground?[1,1,1,1]:[mat.color?.r??1,mat.color?.g??1,mat.color?.b??1,mat.opacity??1],
      metallicFactor:ground?0:mat.metalness??0,roughnessFactor:ground?.96:mat.roughness??.9},doubleSided:mat.side===THREE.DoubleSide};
    const diffuse=await getTexture(mat.map,ground?groundPath:null);
    if(diffuse)m.pbrMetallicRoughness.baseColorTexture=diffuse;
    if(!ground){
      const normal=await getTexture(mat.normalMap);if(normal)m.normalTexture={...normal,scale:mat.normalScale?.x??1};
      const arm=await getTexture(mat.roughnessMap===mat.metalnessMap?mat.roughnessMap:null);if(arm)m.pbrMetallicRoughness.metallicRoughnessTexture=arm;
      if(mat.alphaTest>0){m.alphaMode='MASK';m.alphaCutoff=mat.alphaTest;}else if(mat.transparent)m.alphaMode='BLEND';
      if(mat.emissive && mat.emissiveIntensity>0)m.emissiveFactor=mat.emissive.toArray().map(v=>clamp(v*mat.emissiveIntensity,0,1));
    }
    doc.materials.push(m);materialMap.set(key,doc.materials.length-1);return doc.materials.length-1;
  }
  const meshes=[];scene.updateMatrixWorld(true);scene.traverse(o=>{if(o.isMesh&&o.visible)meshes.push(o);});
  for(const o of meshes){
    const geo=o.geometry,p=geo.attributes.position,n=geo.attributes.normal,uv=geo.attributes.uv;
    const isGround=Boolean(geo.attributes.aSplat), count=o.isInstancedMesh?o.count:1;
    const mats=Array.isArray(o.material)?o.material:[o.material];
    const groups=mats.length>1&&geo.groups.length?geo.groups:[{start:0,count:geo.index?.count||p.count,materialIndex:0}];
    const inst=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3(),world=new THREE.Matrix4(),pos=new THREE.Vector3(),normal=new THREE.Vector3(),color=new THREE.Color();
    const vertices=p.count*count;
    const ps=new Float32Array(vertices*3),ns=new Float32Array(vertices*3),uvs=new Float32Array(vertices*2),colors=(o.instanceColor||geo.attributes.color)?new Float32Array(vertices*3):null;
    const flipUV=isGround?false:(mats[0].map?.flipY??true);
    for(let k=0;k<count;k++){
      world.copy(o.matrixWorld);
      if(o.isInstancedMesh){o.getMatrixAt(k,inst);world.multiply(inst);}
      normalMatrix.getNormalMatrix(world);
      if(colors){ if(o.instanceColor)o.getColorAt(k,color);else color.setRGB(1,1,1); }
      for(let i=0;i<p.count;i++){
        const j=k*p.count+i;
        if(o.isSkinnedMesh)o.getVertexPosition(i,pos);else pos.fromBufferAttribute(p,i);
        pos.applyMatrix4(world);ps.set(pos.toArray(),j*3);
        if(n)normal.fromBufferAttribute(n,i).applyMatrix3(normalMatrix).normalize();else normal.set(0,1,0);
        ns.set(normal.toArray(),j*3);
        if(uv)uvs.set([uv.getX(i),flipUV?1-uv.getY(i):uv.getY(i)],j*2);
        if(colors){const vc=geo.attributes.color;colors.set(vc?[color.r*vc.getX(i),color.g*vc.getY(i),color.b*vc.getZ(i)]:color.toArray(),j*3);}
      }
    }
    const attributes={POSITION:access(ps,'VEC3',5126,34962,true),NORMAL:access(ns,'VEC3',5126,34962),TEXCOORD_0:access(uvs,'VEC2',5126,34962)};
    if(colors)attributes.COLOR_0=access(colors,'VEC3',5126,34962);
    const primitives=[];
    for(const g of groups){
      const source=geo.index, indices=new Uint32Array(g.count*count);
      for(let k=0;k<count;k++)for(let j=0;j<g.count;j++)indices[k*g.count+j]=k*p.count+(source?source.getX(g.start+j):g.start+j);
      primitives.push({attributes,indices:access(indices,'SCALAR',5125,34963),material:await getMaterial(mats[g.materialIndex],isGround)});
    }
    const index=doc.meshes.length;doc.meshes.push({name:o.name||'mesh-'+index,primitives});
    doc.scenes[0].nodes.push(doc.nodes.length);doc.nodes.push({mesh:index,name:o.name||'mesh-'+index});
  }
  camera.updateMatrixWorld(true);
  doc.cameras.push({type:'perspective',perspective:{yfov:camera.fov*Math.PI/180,znear:camera.near,zfar:camera.far,aspectRatio:camera.aspect}});
  doc.scenes[0].nodes.push(doc.nodes.length);doc.nodes.push({name:'V4 Camera',camera:0,matrix:camera.matrixWorld.toArray()});
  doc.buffers[0].byteLength=cursor;
  await fs.writeFile(path.join(out,'scene.bin'),Buffer.concat(buffers));
  await fs.writeFile(path.join(out,'scene.gltf'),JSON.stringify(doc));
  console.log('Offline geometry export:',doc.meshes.length,'meshes,',Math.round(cursor/1e6),'MB');
}
