import * as THREE from 'three';

// Three r170 GTAOPass normally overrides every mesh with a solid normal
// material. Cutout cards then write depth even in transparent texels.
// Keep the original material coverage in the normal/depth pass.
export function makeCutoutNormalMaterial(source,base){
  const mat=base.clone();
  mat.side=source.side;mat.alphaToCoverage=false;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.itCutoutMap={value:source.map};
    shader.uniforms.itCutoutAlpha={value:source.alphaTest};
    shader.uniforms.itCutoutTransform={value:source.map.matrix};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 itCutoutUV;\nuniform mat3 itCutoutTransform;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nitCutoutUV=(itCutoutTransform*vec3(uv,1.0)).xy;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <packing>','#include <packing>\nvarying vec2 itCutoutUV;\nuniform sampler2D itCutoutMap;\nuniform float itCutoutAlpha;')
      .replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(texture2D(itCutoutMap,itCutoutUV).a<itCutoutAlpha)discard;');
  };
  mat.customProgramCacheKey=()=> 'it-v48-cutout-normal';
  return mat;
}
export function installCutoutAwareAO(pass){
  const original=pass.renderOverride.bind(pass),cache=new Map();
  pass.renderOverride=function(renderer,override,target,clearColor,clearAlpha){
    if(override!==pass.normalMaterial)return original(renderer,override,target,clearColor,clearAlpha);
    const scene=pass.scene,changes=[],hidden=[];
    const priorOverride=scene.overrideMaterial,background=scene.background,
      oldColor=renderer.getClearColor(new THREE.Color()).clone(),oldAlpha=renderer.getClearAlpha(),oldAuto=renderer.autoClear;
    const select=source=>{
      if(!source)return override;
      if(source.alphaTest>0&&source.map){
        if(!cache.has(source)){source.map.updateMatrix();cache.set(source,makeCutoutNormalMaterial(source,override));}
        return cache.get(source);
      }
      return override;
    };
    try{
      scene.traverse(o=>{
        if(!o.isMesh||!o.visible||!o.material)return;
        const mats=Array.isArray(o.material)?o.material:[o.material];
        // Blended FX/decal/contact cards are not solid occluders.
        if(mats.every(m=>m.transparent&&m.alphaTest<=0)){hidden.push(o);o.visible=false;return;}
        changes.push([o,o.material]);o.material=Array.isArray(o.material)?mats.map(select):select(mats[0]);
      });
      scene.background=null;scene.overrideMaterial=null;
      renderer.setRenderTarget(target);renderer.autoClear=false;
      renderer.setClearColor(clearColor??0x7777ff);renderer.setClearAlpha(clearAlpha??1);renderer.clear();
      renderer.render(scene,pass.camera);
    }finally{
      for(const [o,m] of changes)o.material=m;
      for(const o of hidden)o.visible=true;
      scene.overrideMaterial=priorOverride;scene.background=background;
      renderer.autoClear=oldAuto;renderer.setClearColor(oldColor);renderer.setClearAlpha(oldAlpha);
    }
  };
  const dispose=pass.dispose.bind(pass);
  pass.dispose=()=>{for(const m of cache.values())m.dispose();cache.clear();dispose();};
}
