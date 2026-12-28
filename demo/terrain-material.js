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
  float da=(abs(dist)-1.15)/0.34, db=(abs(dist)-2.35)/0.30;
  float a=exp(-da*da);
  float b=exp(-db*db);
  return clamp((a+b*0.70)*(0.80+0.20*sin(along*14.0)),0.0,1.0);
}
`;
const MAP = `
// All layers use the same normalized weights for colour, roughness and AO.
// Channel mapping: r=asphalt road (uCobble*), g=mud/ruts (uMud*), b=woodland floor (uForest*), a=gravel shoulder (uRock*).
vec2 itXZ=vWorldPos.xz;
float itEW=itXZ.y-sin(itXZ.x*0.042)*1.15;
float itNS=itXZ.x-sin(itXZ.y*0.048)*1.05;
float itRoadDist=min(abs(itEW),abs(itNS));
float itExactRoad=1.0-smoothstep(3.13,3.54,itRoadDist+(itNoise(itXZ*.22)-.5)*.16);
float itCob=clamp(mix(vSplat.r,itExactRoad,smoothstep(25.0,36.0,length(itXZ))),0.0,1.0);
float itMud=clamp(vSplat.g,0.0,1.0)*(1.0-itCob*0.58);
float itForest=clamp(vSplat.b,0.0,1.0)*(1.0-itCob)*(1.0-itMud*0.50);
float itRock=clamp(vSplat.a,0.0,1.0)*(1.0-itCob*0.78);
float itGrass=max(0.0,1.0-itCob-itMud-itForest-itRock);
float itSum=max(0.001,itGrass+itForest+itCob+itMud+itRock);
itGrass/=itSum; itForest/=itSum; itCob/=itSum; itMud/=itSum; itRock/=itSum;
vec2 itGrassUV=itXZ*0.33;
vec2 itForestUV=itXZ*0.45;
vec2 itCobbleUV=itXZ*0.62;
vec2 itMudUV=itXZ*0.38;
vec2 itRockUV=itXZ*0.48;

// Two-scale natural albedo without regular light/dark bands across asphalt.
float itMacro=0.87+itNoise(itXZ*0.045)*0.20+itNoise(itXZ*0.14)*0.09;
float itFieldStrip=0.94+0.08*sin(itXZ.x*1.35+itXZ.y*.15);
vec3 itGrassCol=texture2D(uGrassD,itGrassUV).rgb*vec3(0.94,1.03,0.74)*itFieldStrip;
vec3 itForestCol=texture2D(uForestD,itForestUV).rgb*vec3(0.84,0.83,0.70);
vec3 itRawAsphalt=texture2D(uCobbleD,itCobbleUV).rgb;
float itAggregate=dot(itRawAsphalt,vec3(.2126,.7152,.0722));
vec3 itAsphaltCol=mix(vec3(.115,.121,.121),vec3(itAggregate),.52);
vec3 itMudCol=texture2D(uMudD,itMudUV).rgb*vec3(.92,.86,.72);
vec3 itGravelCol=texture2D(uRockD,itRockUV).rgb*vec3(.80,.82,.79);
float itAsphWear=0.94+0.10*itNoise(itXZ*.24);
itAsphaltCol*=itAsphWear;
// Irregular patched road seals, fine branching fissures and tracked roadside dirt.
// Low contrast, distance-independent world scale, no brightly repeating bands.
float itPatch=smoothstep(.57,.74,itNoise(itXZ*.36+vec2(12.,-7.)));
float itCrack=(1.0-smoothstep(.009,.025,abs(itNoise(itXZ*1.1)-.5)))*smoothstep(.48,.74,itNoise(itXZ*.26+5.0));
float itEdgeDirt=smoothstep(2.40,3.35,itRoadDist)*smoothstep(.28,.67,itNoise(itXZ*.88));
itAsphaltCol=mix(itAsphaltCol,itAsphaltCol*.78,itPatch*.42);
itAsphaltCol=mix(itAsphaltCol,itAsphaltCol*.50,itCrack*.54);
itAsphaltCol=mix(itAsphaltCol,vec3(.18,.145,.105),itEdgeDirt*.36);

// Faded European dashed center lane markings along E-W and N-S roads (broken by wear & crossroads)
float itCrossClear=smoothstep(4.2,6.4,length(itXZ));
float itDashEW=(1.0-smoothstep(0.06,0.12,abs(itEW)))*step(0.45,fract(itXZ.x*0.22))*itCrossClear;
float itDashNS=(1.0-smoothstep(0.06,0.12,abs(itNS)))*step(0.45,fract(itXZ.y*0.22))*itCrossClear;
float itEdgeEW=1.0-smoothstep(0.05,0.10,abs(abs(itEW)-3.15));
float itEdgeNS=1.0-smoothstep(0.05,0.10,abs(abs(itNS)-3.15));
float itPaintWear=smoothstep(0.28,0.74,itNoise(itXZ*0.65));
float itLanePaint=clamp((itDashEW+itDashNS)*0.65+(itEdgeEW+itEdgeNS)*0.22*itCrossClear,0.0,0.70)*itCob*itPaintWear;
itAsphaltCol=mix(itAsphaltCol,vec3(0.68,0.66,0.60),itLanePaint*0.65);

vec3 itColor=(itGrassCol*itGrass+itForestCol*itForest+itMudCol*itMud+itGravelCol*itRock)*itMacro+itAsphaltCol*itCob;

// Muddy tank track ruts pressed across verges & tracking dirt onto the asphalt
float itRut=max(itRuts(itEW,itXZ.x)*(1.0-smoothstep(3.4,4.9,abs(itEW))),itRuts(itNS,itXZ.y)*(1.0-smoothstep(3.4,4.9,abs(itNS))))*(1.0-itCob)*0.6;
// Displaced shell craters with scorched inner soil
float itScorch=clamp(
  exp(-pow(length(itXZ-vec2(8.0,-5.2))/2.1,2.0))+
  exp(-pow(length(itXZ-vec2(12.6,-2.5))/1.75,2.0))+
  exp(-pow(length(itXZ-vec2(-10.4,2.9))/1.65,2.0)),
  0.0,1.0);
float itWet=clamp(smoothstep(0.54,0.78,itNoise(itXZ*0.26))*(itMud*0.72+itRut*0.48+itCob*0.025),0.0,0.68);
itColor=mix(itColor,vec3(0.23,0.19,0.15),itRut*(0.42+0.26*(1.0-itCob)));
itColor=mix(itColor,vec3(0.065,0.058,0.050),itScorch*0.72);
diffuseColor.rgb*=itColor*(1.0-itWet*0.22);
#ifdef IT_PACKED_ARM
  vec3 itARM=texture2D(uGrassA,itGrassUV).rgb*itGrass+
    texture2D(uForestA,itForestUV).rgb*itForest+
    texture2D(uCobbleA,itCobbleUV).rgb*itCob+
    texture2D(uMudA,itMudUV).rgb*itMud+
    texture2D(uRockA,itRockUV).rgb*itRock;
#else
  // Bandwidth-saving mobile variant: five fewer texture lookups.
  vec3 itARM=vec3(0.98,0.92*itGrass+0.94*itForest+0.84*itCob+0.82*itMud+0.88*itRock,0.0);
#endif
`;
const NORMAL = `
#include <normal_fragment_maps>
// Two existing photographic normal maps, not an artificial displacement map.
// Project world X/Z texture axes into the view-space surface tangent plane.
vec3 itNGrass=texture2D(uGrassN,itGrassUV).xyz*2.0-1.0;
vec3 itNCob=texture2D(uCobbleN,itCobbleUV).xyz*2.0-1.0;
float itCobDetail=clamp(itCob+itRock*0.45,0.0,1.0);
vec3 itDetail=normalize(mix(itNGrass,itNCob,itCobDetail));
float itDetailFade=(1.0-smoothstep(22.0,78.0,length(vViewPosition)))*(1.0-itWet*0.45);
float itStrength=uNormalStrength*itDetailFade*(1.0-itMud*0.35-itForest*0.20)*mix(1.0,0.16,itCob);
vec3 itViewX=mat3(viewMatrix)*vec3(1.0,0.0,0.0);
vec3 itTangent=normalize(itViewX-normal*dot(normal,itViewX)+vec3(0.00001));
vec3 itBitangent=normalize(cross(itTangent,normal));
normal=normalize(normal+(itTangent*itDetail.x+itBitangent*itDetail.y)*itStrength);
`;
const ROUGHNESS = `
#include <roughnessmap_fragment>
// Matte battlefield surfaces: dry asphalt/grass/gravel stay matte, only damp ruts catch subtle sheen.
float itRough=mix(clamp(itARM.g,0.72,0.98),0.52,itWet*0.55);
roughnessFactor=clamp(max(roughnessFactor*0.72,0.0)+itRough*0.28,0.62,0.98);
roughnessFactor=mix(roughnessFactor,0.92,itCob);
roughnessFactor=mix(roughnessFactor,0.96,itScorch*0.65);
`;
const AO = `
#include <aomap_fragment>
// Per-layer cavity occlusion from the packed ARM red channel, plus subtle rut darkening.
float itAO=mix(1.0,clamp(itARM.r,0.52,1.0),0.62)*(1.0-itRut*0.18);
reflectedLight.indirectDiffuse*=itAO;
`;

function replaceOnce(source, needle, replacement, label) {
  const index = source.indexOf(needle);
  if (index < 0) throw new Error(`Terrain shader hook missing: ${label}`);
  return source.slice(0, index) + replacement + source.slice(index + needle.length);
}

export function attachTerrainMaterial(material, textures, profile) {
  const useArm = Boolean(profile.arm && textures.grassA && textures.forestA && textures.cobbleA && textures.mudA && textures.rockA);
  material.customProgramCacheKey = () => `it-terrain-v4-${useArm ? 'arm' : 'lite'}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrassD: { value: textures.grassD }, uForestD: { value: textures.forestD },
      uCobbleD: { value: textures.cobbleD }, uMudD: { value: textures.mudD }, uRockD: { value: textures.rockD },
      uGrassN: { value: textures.grassN }, uCobbleN: { value: textures.cobbleN },
      uNormalStrength: { value: profile.normalStrength },
    });
    if (useArm) Object.assign(shader.uniforms, {
      uGrassA: { value: textures.grassA }, uForestA: { value: textures.forestA },
      uCobbleA: { value: textures.cobbleA }, uMudA: { value: textures.mudA }, uRockA: { value: textures.rockA },
    });
    shader.vertexShader = replaceOnce(shader.vertexShader, '#include <common>',
      '#include <common>\nattribute vec4 aSplat;\nvarying vec4 vSplat;\nvarying vec3 vWorldPos;', 'vertex common');
    shader.vertexShader = replaceOnce(shader.vertexShader, '#include <begin_vertex>',
      '#include <begin_vertex>\nvSplat=aSplat;\nvWorldPos=(modelMatrix*vec4(transformed,1.0)).xyz;', 'begin_vertex');
    const common = useArm ? `#define IT_PACKED_ARM\n${COMMON}` : COMMON;
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <common>', common, 'fragment common');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>\n${MAP}`, 'map_fragment');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <roughnessmap_fragment>', ROUGHNESS, 'roughnessmap_fragment');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <normal_fragment_maps>', NORMAL, 'normal_fragment_maps');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <aomap_fragment>', AO, 'aomap_fragment');
  };
  return material;
}
