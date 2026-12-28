// Three.js MeshStandardMaterial augmentation; custom sampling is shared by
// colour, roughness and indirect occlusion. No new external dependencies.
const COMMON = `
#include <common>
varying vec4 vSplat;
varying vec3 vWorldPos;
uniform sampler2D uGrassD, uForestD, uCobbleD, uMudD, uRockD;
uniform sampler2D uGrassN, uCobbleN;
#ifdef IT_PACKED_ARM
uniform sampler2D uGrassA, uForestA, uCobbleA, uMudA, uRockA;
#endif
uniform float uNormalStrength;
float itHash(vec2 p) { p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float itNoise(vec2 p) { vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(itHash(i),itHash(i+vec2(1.,0.)),f.x),mix(itHash(i+vec2(0.,1.)),itHash(i+vec2(1.,1.)),f.x),f.y); }
float itRuts(float dist, float along) {
  float da=(abs(dist)-1.15)/0.31, db=(abs(dist)-2.30)/0.28;
  float a=exp(-da*da);
  float b=exp(-db*db);
  return clamp((a+b*0.66)*(0.84+0.16*sin(along*16.0)),0.0,1.0);
}
`;
const MAP = `
// All layers use the same normalized weights for colour, roughness and AO.
float itCob=clamp(vSplat.r,0.0,1.0);
float itMud=clamp(vSplat.g,0.0,1.0)*(1.0-itCob*0.62);
float itForest=clamp(vSplat.b,0.0,1.0)*(1.0-itCob)*(1.0-itMud*0.55);
float itRock=clamp(vSplat.a,0.0,1.0)*(1.0-itCob);
float itGrass=max(0.0,1.0-itCob-itMud-itForest-itRock);
float itSum=max(0.001,itGrass+itForest+itCob+itMud+itRock);
itGrass/=itSum; itForest/=itSum; itCob/=itSum; itMud/=itSum; itRock/=itSum;
vec2 itXZ=vWorldPos.xz;
vec2 itGrassUV=itXZ*0.18;
vec2 itForestUV=itXZ*0.20;
vec2 itCobbleUV=itXZ*0.36;
vec2 itMudUV=itXZ*0.24;
vec2 itRockUV=itXZ*0.16;
// Preserve original photographic texture hue; use a subtle broad-scale tint.
float itMacro=0.82+itNoise(itXZ*0.047)*0.20+itNoise(itXZ*0.13)*0.13;
vec3 itColor=(texture2D(uGrassD,itGrassUV).rgb*vec3(0.78,0.88,0.68)*itGrass+
    texture2D(uForestD,itForestUV).rgb*vec3(0.74,0.70,0.60)*itForest+
    texture2D(uCobbleD,itCobbleUV).rgb*vec3(0.84,0.83,0.80)*itCob+
    texture2D(uMudD,itMudUV).rgb*vec3(0.80,0.74,0.65)*itMud+
    texture2D(uRockD,itRockUV).rgb*vec3(0.87,0.87,0.84)*itRock)*itMacro;
float itEW=itXZ.y-sin(itXZ.x*0.042)*1.15;
float itNS=itXZ.x-sin(itXZ.y*0.048)*1.05;
float itRut=max(itRuts(itEW,itXZ.x)*(1.0-smoothstep(3.2,4.5,abs(itEW))),itRuts(itNS,itXZ.y)*(1.0-smoothstep(3.2,4.5,abs(itNS))));
float itScorch=clamp(exp(-pow(length(itXZ-vec2(6.8,-3.8))/2.2,2.0))+exp(-pow(length(itXZ-vec2(11.2,-1.5))/1.9,2.0)),0.0,1.0);
float itWet=clamp(smoothstep(0.55,0.79,itNoise(itXZ*0.28))*(itMud*0.78+itRut*0.55+itCob*0.18),0.0,0.76);
itColor=mix(itColor,itColor*vec3(0.62,0.55,0.48),itRut*0.60);
itColor=mix(itColor,vec3(0.075,0.065,0.054),itScorch*0.64);
diffuseColor.rgb*=itColor*(1.0-itWet*0.25);
#ifdef IT_PACKED_ARM
  vec3 itARM=texture2D(uGrassA,itGrassUV).rgb*itGrass+
    texture2D(uForestA,itForestUV).rgb*itForest+
    texture2D(uCobbleA,itCobbleUV).rgb*itCob+
    texture2D(uMudA,itMudUV).rgb*itMud+
    texture2D(uRockA,itRockUV).rgb*itRock;
#else
  // Bandwidth-saving mobile variant: five fewer texture lookups.
  vec3 itARM=vec3(0.98,0.90*itGrass+0.94*itForest+0.71*itCob+0.79*itMud+0.86*itRock,0.0);
#endif
`;
const NORMAL = `
#include <normal_fragment_maps>
// Two existing photographic normal maps, not an artificial displacement map.
// Project world X/Z texture axes into the view-space surface tangent plane.
vec3 itNGrass=texture2D(uGrassN,itGrassUV).xyz*2.0-1.0;
vec3 itNCob=texture2D(uCobbleN,itCobbleUV).xyz*2.0-1.0;
float itCobDetail=clamp(itCob+itRock*0.35,0.0,1.0);
vec3 itDetail=normalize(mix(itNGrass,itNCob,itCobDetail));
float itDetailFade=(1.0-smoothstep(20.0,70.0,length(vViewPosition)))*(1.0-itWet*0.55);
float itStrength=uNormalStrength*itDetailFade*(1.0-itMud*0.42-itForest*0.25);
vec3 itViewX=mat3(viewMatrix)*vec3(1.0,0.0,0.0);
vec3 itTangent=normalize(itViewX-normal*dot(normal,itViewX));
vec3 itBitangent=normalize(cross(itTangent,normal));
normal=normalize(normal*max(0.15,itDetail.z)+itTangent*itDetail.x*itStrength+itBitangent*itDetail.y*itStrength);
`;
const ROUGH = `
float roughnessFactor=clamp(mix(itARM.g,0.28,itWet),0.24,0.98);
`;
const AO = `
#include <aomap_fragment>
float itIndirectAO=mix(1.0,clamp(itARM.r,0.0,1.0),0.45);
reflectedLight.indirectDiffuse*=itIndirectAO;
reflectedLight.indirectSpecular*=mix(1.0,itIndirectAO,0.65);
`;

function inject(source, anchor, code) {
  if (!source.includes(anchor)) throw new Error('Terrain shader chunk missing: ' + anchor);
  return source.replace(anchor, code);
}
export function attachTerrainMaterial(material, textures, profile) {
  const useArm = profile.arm;
  material.customProgramCacheKey = () => 'iron-terrain-v3-' + (useArm ? 'arm' : 'mobile');
  material.onBeforeCompile = shader => {
    const uniforms = {
      uGrassD: textures.grassD, uForestD: textures.forestD, uCobbleD: textures.cobbleD,
      uMudD: textures.mudD, uRockD: textures.rockD,
      uGrassN: textures.grassN, uCobbleN: textures.cobbleN, uNormalStrength: profile.normalStrength,
    };
    if (useArm) Object.assign(uniforms, {
      uGrassA: textures.grassA, uForestA: textures.forestA, uCobbleA: textures.cobbleA,
      uMudA: textures.mudA, uRockA: textures.rockA,
    });
    for (const [key, value] of Object.entries(uniforms)) shader.uniforms[key] = { value };
    shader.vertexShader = inject(shader.vertexShader, '#include <common>',
      '#include <common>\nattribute vec4 aSplat; varying vec4 vSplat; varying vec3 vWorldPos;');
    shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>',
      '#include <begin_vertex>\nvSplat=aSplat; vWorldPos=(modelMatrix*vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>',
      (useArm ? '#define IT_PACKED_ARM\n' : '') + COMMON);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <map_fragment>', MAP);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <roughnessmap_fragment>', ROUGH);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <normal_fragment_maps>', NORMAL);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <aomap_fragment>', AO);
  };
  return material;
}
