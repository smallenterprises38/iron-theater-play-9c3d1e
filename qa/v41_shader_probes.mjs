// Expose exact V4.2 fragments to a standalone GLES3 syntax/link harness.
// This is an additional compile check, NOT a Three/WebGL browser frame.
import './local-three-loader.mjs';
import { attachTerrainMaterial } from '../demo/terrain-material.js';
import { PROFILES } from '../demo/render-quality.js';
const { weatherArchitecture }=await import('../demo/village-buildings.js');
const THREE=await import('three');
const start='#version 300 es\nprecision highp float;\n#define varying in\n#define texture2D texture\n';
const vstart='#version 300 es\nprecision highp float;\n';
const vert=(out,assign)=>vstart+out+'\nvoid main(){float x=float(gl_VertexID%2)*2.0-1.0;float y=float(gl_VertexID/2)*2.0-1.0;gl_Position=vec4(x,y,0.0,1.0);'+assign+'}\n';
const probes=[];
for(const [name,profile] of Object.entries(PROFILES)){
  const tex=Object.fromEntries(['grass','forest','cobble','mud','rock'].flatMap(x=>['D','A','N'].map(y=>[x+y,{}])));
  const mat=attachTerrainMaterial(new THREE.MeshStandardMaterial(),tex,profile);
  const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',
    fragmentShader:'#include <common>\n/*IT_MAIN*/\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <aomap_fragment>\n#include <opaque_fragment>'};
  mat.onBeforeCompile(shader);
  const [common,body]=shader.fragmentShader.replace(/#include <[^>]+>/g,'').split('/*IT_MAIN*/');
  probes.push({name:'terrain-'+name,
    vertex:vert('out vec4 vField;out vec4 vSplat;out vec3 vWorldPos;out float vGroundContact;out vec3 vViewPosition;','vField=vec4(.0,.4,.0,1.2);vSplat=vec4(.8,.04,.05,.1);vWorldPos=vec3(x*3.0,0.,y*3.0);vGroundContact=.12;vViewPosition=vec3(x,1.,y);'),
    fragment:start+common+'\nin vec3 vViewPosition;out vec4 fragColor;uniform mat4 viewMatrix;uniform vec3 cameraPosition;struct Reflected{vec3 indirectDiffuse;};\nvoid main(){vec4 diffuseColor=vec4(1.0);vec3 normal=vec3(0.,1.,0.);float roughnessFactor=.94;vec3 outgoingLight=vec3(.2);Reflected reflectedLight;reflectedLight.indirectDiffuse=vec3(1.0);\n'+body+'\nfragColor=vec4(diffuseColor.rgb*reflectedLight.indirectDiffuse+normal*.00001+roughnessFactor*.00001+outgoingLight*.1,1.0);}'});
}
for(const opt of [{roof:true},{plaster:true},{ground:true},{interior:true},{},{plaster:true,charred:"plaster",plasterTint:[.27,.255,.225,.88]},{charred:"stone"},{charred:"brick"},{charred:"wood"},{interior:true,charred:"floor"},{charred:"trim"},{roof:true,charred:"roof"}]){
  const mat=weatherArchitecture(new THREE.MeshStandardMaterial(),opt);
  const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:'#include <common>\n/*IT_MAIN*/\n#include <color_fragment>\n#include <normal_fragment_maps>'};
  mat.onBeforeCompile(shader);
  const [common,body]=shader.fragmentShader.replace(/#include <[^>]+>/g,'').split('/*IT_MAIN*/');
  probes.push({name:'architecture-'+(opt.charred?'charred-'+opt.charred:Object.keys(opt)[0]||'masonry'),
    vertex:vert('out vec3 itBuildingPos;out vec3 vViewPosition;'+(opt.charred?'out vec3 vRuinDims;':''),'itBuildingPos=vec3(x*3.0,y*3.0,0.0);vViewPosition=vec3(x,y,1.0);'+(opt.charred?'vRuinDims=vec3(8.2,7.6,5.45);':'')),
    fragment:start+common+'\nin vec3 vViewPosition;out vec4 fragColor;\nvoid main(){vec4 diffuseColor=vec4(.4,.3,.2,1.);vec3 normal=vec3(0.,0.,1.);\n'+body+'\nfragColor=vec4(diffuseColor.rgb+normal*.00001,1.0);}'});
}
const {calibrateVehicleMaterials}=await import('../demo/unit-presentation.js');
const root=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(2,2,4),new THREE.MeshStandardMaterial());root.add(mesh);calibrateVehicleMaterials(root);
const shader={uniforms:{},vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:'#include <common>\n/*IT_MAIN*/\n#include <color_fragment>\n#include <roughnessmap_fragment>'};
mesh.material.onBeforeCompile(shader);
const [common,body]=shader.fragmentShader.replace(/#include <[^>]+>/g,'').split('/*IT_MAIN*/');
probes.push({name:'vehicle-local-grime',
  vertex:vert('out vec3 itPartPosition;','itPartPosition=vec3(x,y,0.0);'),
  fragment:start+common+'\nout vec4 fragColor;\nvoid main(){vec4 diffuseColor=vec4(.4,.3,.2,1.);float roughnessFactor=.88;\n'+body+'\nfragColor=diffuseColor+roughnessFactor*.00001;}'});
const {makeCutoutNormalMaterial}=await import('../demo/cutout-ao.js');
const cutout=makeCutoutNormalMaterial(new THREE.MeshStandardMaterial({map:new THREE.Texture(),alphaTest:.32}),new THREE.MeshNormalMaterial());
const cutShader={uniforms:{},vertexShader:THREE.ShaderLib.normal.vertexShader,fragmentShader:THREE.ShaderLib.normal.fragmentShader};
cutout.onBeforeCompile(cutShader);
const vDecl=cutShader.vertexShader.match(/varying vec2 itCutoutUV;\nuniform mat3 itCutoutTransform;/)[0];
const vBody=cutShader.vertexShader.match(/itCutoutUV=\(itCutoutTransform[^;]+;/)[0];
const fDecl=cutShader.fragmentShader.match(/varying vec2 itCutoutUV;\nuniform sampler2D itCutoutMap;\nuniform float itCutoutAlpha;/)[0];
const fBody=cutShader.fragmentShader.match(/if\(texture2D\(itCutoutMap[^;]+;/)[0];
probes.push({name:'V48-alpha-aware-normal-depth',vertex:vstart+vDecl.replace('varying','out')+'\nvoid main(){vec2 uv=vec2(0.5);'+vBody+'gl_Position=vec4(0.,0.,0.,1.);}',fragment:start+fDecl+'\nout vec4 fragColor;void main(){'+fBody+'fragColor=vec4(0.5,0.5,1.,1.);}'});
process.stdout.write(JSON.stringify(probes));
