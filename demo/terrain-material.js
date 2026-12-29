import { CRATERS } from './slice-layout.js';
import { PUDDLE_SITES } from './ground-detail.js';
// Three.js MeshStandardMaterial augmentation; custom sampling is shared by
// colour, roughness and indirect occlusion. No new external dependencies.
const COMMON = `
#include <common>
varying vec4 vSplat;
varying vec3 vWorldPos;
varying float vGroundContact;
varying vec4 vField;
uniform sampler2D uGrassD, uForestD, uCobbleD, uMudD, uRockD;
uniform sampler2D uGrassN, uCobbleN;
uniform sampler2D uPuddleSky;
#ifdef IT_PACKED_ARM
uniform sampler2D uGrassA, uForestA, uCobbleA, uMudA, uRockA;
#endif
uniform float uNormalStrength;
float itHash(vec2 p) { p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float itNoise(vec2 p) { vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(itHash(i),itHash(i+vec2(1.,0.)),f.x),mix(itHash(i+vec2(0.,1.)),itHash(i+vec2(1.,1.)),f.x),f.y); }
// Discontinuous elongated fracture segments with antialiased edges.
float itFractures(vec2 p) {
  vec2 warp=vec2(itNoise(p*.54+2.7),itNoise(p*.67-7.3))-.5;
  p+=warp*1.44;
  vec2 q=vec2(p.x*.43+p.y*.34,p.y*.82-p.x*.21);
  float row=floor(q.y);
  float shifted=q.x+itHash(vec2(row,7.3))*.67;
  vec2 id=vec2(floor(shifted),row);
  float bend=(itNoise(p*2.8+3.1)-.5)*.17;
  float d=abs(fract(q.y)-.5+bend);
  float aa=clamp(fwidth(q.y),.004,.065);
  float line=1.0-smoothstep(.005,.013+aa,d);
  float gap=smoothstep(.06,.17,fract(shifted))*(1.0-smoothstep(.76,.97,fract(shifted)));
  return line*gap*smoothstep(.37,.69,itHash(id+5.0))*smoothstep(.28,.65,itNoise(p*.26+3.0));
}
float itBasin(vec2 p, vec4 basin) {
  vec2 q=(p-basin.xy)/basin.zw;
  return 1.0-smoothstep(.22,1.58,dot(q,q));
}
float itRuts(float dist, float along) {
  float da=(abs(dist)-1.15)/0.34, db=(abs(dist)-2.35)/0.30;
  float a=exp(-da*da);
  float b=exp(-db*db);
  return clamp((a+b*0.70)*(0.80+0.20*sin(along*14.0)),0.0,1.0);
}
`;
// Shared coordinates; generate a small unrolled GLSL expression once.
const craterScorch = CRATERS.map(([x,z,r])=>`exp(-pow(length(itXZ-vec2(${x.toFixed(3)},${z.toFixed(3)}))/${(r*1.48).toFixed(3)},2.0))`).join('+');
const craterCore = CRATERS.map(([x,z,r])=>`exp(-pow(length(itXZ-vec2(${x.toFixed(3)},${z.toFixed(3)}))/${(r*.72).toFixed(3)},2.0))`).join('+');
// Quadratic footprint in the curved road coordinate system (or crater-local
// coordinates). These are small, explicitly spaced hollows, not a noise mask
// that can turn entire sections of road into giant mirrors.
const puddleSites = PUDDLE_SITES.map(([axis,a,b,rx,ry]) => {
  const pos=axis==='EW'?'vec2(itXZ.x,itEW)':axis==='NS'?'vec2(itXZ.y,itNS)':'itXZ';
  return `itBasin(${pos},vec4(${a.toFixed(3)},${b.toFixed(3)},${rx.toFixed(3)},${ry.toFixed(3)}))`;
}).reduce((a,b)=>a?`max(${a},${b})`:b,'');
const MAP = `
// All layers use the same normalized weights for colour, roughness and AO.
// Channel mapping: r=asphalt road (uCobble*), g=mud/ruts (uMud*), b=woodland floor (uForest*), a=gravel shoulder (uRock*).
vec2 itXZ=vWorldPos.xz;
float itEW=itXZ.y-sin(itXZ.x*0.042)*1.15;
float itNS=itXZ.x-sin(itXZ.y*0.048)*1.05;
float itRoadDist=min(abs(itEW),abs(itNS));
float itScorch=clamp(${craterScorch},0.0,1.0);
float itCraterCore=clamp(${craterCore},0.0,1.0);
float itShoulderJitter=(itNoise(itXZ*.64)-.5)*1.10+(itNoise(itXZ*.24)-.5)*.83+(itNoise(itXZ*2.7)-.5)*.55;
float itExactRoad=(1.0-smoothstep(3.02,3.68,itRoadDist+itShoulderJitter))*(1.0-itCraterCore*.78);
float itCob=clamp(mix(vSplat.r,itExactRoad,.65+.35*smoothstep(25.0,36.0,length(itXZ))),0.0,1.0);
float itMud=clamp(vSplat.g,0.0,1.0)*(1.0-itCob*0.58);
float itForest=clamp(vSplat.b,0.0,1.0)*(1.0-itCob)*(1.0-itMud*0.50);
float itRock=clamp(vSplat.a,0.0,1.0)*(1.0-itCob*0.78)*(.76+.23*itNoise(itXZ*.67));
float itGrass=max(0.0,1.0-itCob-itMud-itForest-itRock);
float itSum=max(0.001,itGrass+itForest+itCob+itMud+itRock);
itGrass/=itSum; itForest/=itSum; itCob/=itSum; itMud/=itSum; itRock/=itSum;
vec2 itGrassUV=itXZ*0.33;
vec2 itForestUV=itXZ*0.45;
vec2 itCobbleUV=itXZ*0.62;
vec2 itMudUV=itXZ*0.38;
vec2 itRockUV=itXZ*0.48;

// Calibrated LINEAR reflectances. A bright asphalt constant in V4 overwhelmed
// the supplied dark aggregate image. Keep the aggregate, use darker binder.
// Fractal pasture: damp hollows, worn sandy patches and differently coloured
// grasses, retaining the supplied photographic albedo at two spatial scales.
float itBroad=itNoise(itXZ*.058+vec2(11.,-2.));
float itMeso=itNoise(itXZ*.22+vec2(-9.,12.));
float itDetailNoise=itNoise(itXZ*.83+vec2(5.,2.));
float itMacro=.68+itBroad*.54+itMeso*.22;
float itPatchGrass=smoothstep(.22,.80,itMeso*.72+itBroad*.28);
vec3 itRawGrass=texture2D(uGrassD,itGrassUV).rgb;
vec3 itGrassAlt=texture2D(uGrassD,vec2(itXZ.y,-itXZ.x)*.71+vec2(8.7,2.4)).rgb;
float itGrassLuma=dot(itRawGrass,vec3(.2126,.7152,.0722));
float itGrassGrain=dot(itGrassAlt,vec3(.2126,.7152,.0722));
vec3 itGrassCol=mix(vec3(.029,.044,.014),vec3(.087,.113,.035),itPatchGrass);
itGrassCol*=clamp(.27+itGrassLuma*3.1+itGrassGrain*3.4,.34,1.85);
itGrassCol=mix(itGrassCol,(itRawGrass*.55+itGrassAlt*.45)*vec3(.81,.88,.53),.38);
float itBare=smoothstep(.52,.81,.45*itBroad+.37*itMeso+.18*itDetailNoise);
float itDry=smoothstep(.44,.77,itNoise(itXZ*.10-6.0))*smoothstep(.26,.64,itDetailNoise);
itGrassCol=mix(itGrassCol,vec3(.110,.090,.042)*(.52+itGrassGrain*2.7),itDry*.66);
itGrassCol*=.75+.42*itDetailNoise+.22*itNoise(itXZ*3.1);
vec3 itForestCol=texture2D(uForestD,itForestUV).rgb*vec3(.55,.65,.41);
itForestCol=mix(itForestCol,itGrassCol*.58,.32);
vec3 itRawAsphalt=texture2D(uCobbleD,itCobbleUV).rgb;
float itAggregate=dot(itRawAsphalt,vec3(.2126,.7152,.0722));
float itAggregateFine=dot(texture2D(uCobbleD,itXZ*2.4+vec2(-2.2,5.1)).rgb,vec3(.2126,.7152,.0722));
vec3 itAsphaltCol=vec3(.017,.018,.016)+vec3(itAggregate*.30+itAggregateFine*.20);
vec3 itMudCol=texture2D(uMudD,itMudUV).rgb*vec3(.65,.55,.44);
itGrassCol=mix(itGrassCol,itMudCol*.85,itBare*.65);
vec3 itGravelCol=texture2D(uRockD,itRockUV).rgb*vec3(.56,.59,.56);
float itAsphWear=.64+.52*itNoise(itXZ*.31)+.34*itNoise(itXZ*1.2);
// Millimetre-scale aggregate and metre-scale repairs, not color-only stripes.
float itAggregateBreakup=itNoise(itXZ*3.1)*.62+itNoise(itXZ*6.2)*.38;
itAsphaltCol*=itAsphWear*(.78+.44*itAggregateBreakup);
float itSealRepair=smoothstep(.55,.72,itNoise(itXZ*.44+vec2(4.,12.))*.65+itNoise(itXZ*1.6)*.35);
itAsphaltCol*=1.0-itSealRepair*.24;
// Four worn wheel paths. Patch boundaries and irregular broken seal lines,
// with tracked dirt most visible near village shoulders and crossings.
float itWorn=abs(itEW)<abs(itNS)?itRuts(itEW,itXZ.x):itRuts(itNS,itXZ.y);
float itPatch=smoothstep(.52,.73,itNoise(itXZ*.37+vec2(12.,-7.)));
float itPatch2=smoothstep(.43,.64,itNoise(itXZ*.18-vec2(6.0,7.0)))*smoothstep(.30,.66,itNoise(itXZ*.70));
float itCrack=max(itFractures(itXZ),itFractures(vec2(itXZ.y*.91,-itXZ.x*.88)+7.1)*.67);
float itSpillTongues=smoothstep(.35,.76,itNoise(itXZ*.52+7.)*.73+itNoise(itXZ*2.8)*.27);
float itEdgeDirt=smoothstep(1.40,3.45,itRoadDist+itShoulderJitter*2.1)*(.18+.82*itSpillTongues);
float itTracking=(1.0-smoothstep(7.,15.,length(itXZ)))*itNoise(itXZ*.57)*itWorn;
itAsphaltCol*=1.0-itWorn*.22-itPatch*.42+itPatch2*.16;
itAsphaltCol=mix(itAsphaltCol,vec3(.009,.009,.008),itCrack*.62);
itAsphaltCol=mix(itAsphaltCol,itMudCol*(.72+.42*itAggregateFine),clamp(itEdgeDirt*.95+itTracking*.75,0.,.93));

// Persistent paired vehicle tread marks across the western approach. The
// curved centreline meets the display tank's position and heading, rather
// than wallpapering the whole road with regular tire-like stripes.
float itTrackCenter=sin(itXZ.x*.042)*1.15+.89*smoothstep(-23.0,-5.0,itXZ.x)+.22*(itXZ.x+5.0)*exp(-((itXZ.x+5.0)/7.0)*((itXZ.x+5.0)/7.0));
float itTrackSide=itXZ.y-itTrackCenter;
float itTrackBand=1.0-smoothstep(.21,.39,abs(abs(itTrackSide)-1.20));
float itTrackLength=smoothstep(-42.0,-32.0,itXZ.x)*(1.0-smoothstep(-6.0,-4.0,itXZ.x));
float itTreadQ=itXZ.x*3.4+itTrackSide*.62+itNoise(itXZ*1.7)*.14;
float itTreadAA=min(.24,fwidth(itTreadQ));
float itPads=smoothstep(.09,.18+itTreadAA,fract(itTreadQ))*(1.0-smoothstep(.60,.78+itTreadAA,fract(itTreadQ)));
float itTracks=itTrackBand*itTrackLength*(.36+.64*itNoise(itXZ*.57+4.0));
float itMudTrack=itTracks*(.39+.61*itPads)*(.52+.48*itNoise(itXZ*2.2));
itAsphaltCol=mix(itAsphaltCol,vec3(.085,.056,.031),itMudTrack*.74);
itAsphaltCol*=1.0-itTracks*.17;
// Dark paired rubber impressions leading up the southern road to the MRAP.
float itTireSide=itXZ.x-sin(itXZ.y*.048)*1.05;
float itTire=exp(-((abs(itTireSide+.45)-.86)/.16)*((abs(itTireSide+.45)-.86)/.16))*smoothstep(12.0,15.0,itXZ.y)*(1.0-smoothstep(31.0,42.0,itXZ.y));
itAsphaltCol*=1.0-itTire*.24;

// Faded European dashed center lane markings along E-W and N-S roads (broken by wear & crossroads)
float itCrossClear=smoothstep(4.2,6.4,length(itXZ));
float itDashEW=(1.0-smoothstep(0.06,0.12,abs(itEW)))*step(0.45,fract(itXZ.x*0.22))*itCrossClear;
float itDashNS=(1.0-smoothstep(0.06,0.12,abs(itNS)))*step(0.45,fract(itXZ.y*0.22))*itCrossClear;
float itEdgeEW=1.0-smoothstep(0.05,0.10,abs(abs(itEW)-3.15));
float itEdgeNS=1.0-smoothstep(0.05,0.10,abs(abs(itNS)-3.15));
float itPaintWear=(.15+.65*smoothstep(.25,.68,itNoise(itXZ*.81)))*smoothstep(.22,.62,itNoise(itXZ*4.0+vec2(6.0,3.0)));
itPaintWear*=1.0-max(itTracks*.88,itScorch*.88);
float itLanePaint=clamp((itDashEW+itDashNS)*0.65+(itEdgeEW+itEdgeNS)*0.22*itCrossClear,0.0,0.70)*itCob*itPaintWear;
itAsphaltCol=mix(itAsphaltCol,vec3(0.36,0.34,0.29),itLanePaint*0.62);

float itShoulderGrit=smoothstep(.52,.77,itAggregateBreakup)*smoothstep(2.35,3.10,itRoadDist)*(1.0-smoothstep(3.55,4.7,itRoadDist));
itAsphaltCol=mix(itAsphaltCol,itGravelCol*.85,itShoulderGrit*.42);
vec3 itColor=(itGrassCol*itGrass+itForestCol*itForest+itMudCol*itMud+itGravelCol*itRock)*itMacro+itAsphaltCol*itCob;
// Parcel mask and row coordinates are supplied in real metres by layout.
// Smooth row patterns at distance to avoid moire on mobile.
float itParcel=clamp(vField.x+vField.y+vField.z,0.,1.)*(1.0-itCob);
float itRowWarp=(itNoise(itXZ*.24)-.5)*.48*(1.0-vField.z);
float itRowCoord=vField.w*(1.15+vField.z*.37)+.035*itNoise(itXZ*.7)+itRowWarp;
float itRowAA=1.0-smoothstep(.18,.58,fwidth(itRowCoord));
float itRow=(.5+.5*cos(itRowCoord*6.283185)) * itRowAA+.5*(1.0-itRowAA);
float itSoilPatch=itNoise(itXZ*.21)*.58+itNoise(itXZ*1.13)*.29+itNoise(itXZ*4.2)*.13;
float itHeadland=smoothstep(.20,.88,itParcel);
float itFurrowStrength=itHeadland*mix(.28,.80,smoothstep(.24,.76,itSoilPatch));
float itFurrow=mix(.5,itRow,itFurrowStrength);
vec3 itPlowed=(itMudCol*.67+vec3(.015,.008,.004))*(.55+itSoilPatch*.72)*(.64+itFurrow*.66);
vec3 itStubble=mix(vec3(.045,.029,.015),vec3(.113,.087,.043),itSoilPatch)*(.71+itFurrow*.51)*(.72+itGrassGrain*1.8);
vec3 itCrop=mix(itPlowed,vec3(.047,.079,.022)*(.68+itGrassGrain*3.2),smoothstep(.31,.77,itRow));
float itRutPhase=fract((vField.w+itRowWarp)*.125);
float itWheelRut=max(1.0-smoothstep(.025,.058,abs(itRutPhase-.34)),1.0-smoothstep(.025,.058,abs(itRutPhase-.56)));
itWheelRut*=itHeadland*(1.0-vField.z)*smoothstep(.26,.66,itNoise(itXZ*.12+vec2(12.,9.)))*(1.0-smoothstep(.05,.13,fwidth(itRutPhase)));
vec3 itFieldCol=(itPlowed*vField.x+itStubble*vField.y+itCrop*vField.z)/max(.001,vField.x+vField.y+vField.z);
float itHeadlandScuff=(1.0-itHeadland)*itParcel*itNoise(itXZ*.74+3.1);
itFieldCol*=1.0-itWheelRut*.40-itHeadlandScuff*.22;
itFieldCol=mix(itFieldCol,itMudCol*.72,itHeadlandScuff*.42*(1.0-vField.z));
itColor=mix(itColor,itFieldCol*itMacro,smoothstep(.08,.94,itParcel+(itNoise(itXZ*.82)-.5)*.50*itParcel+(itNoise(itXZ*2.8)-.5)*.22*itParcel)*.96);

// Muddy tank track ruts pressed across verges & tracking dirt onto the asphalt
float itRut=max(itRuts(itEW,itXZ.x)*(1.0-smoothstep(3.4,4.9,abs(itEW))),itRuts(itNS,itXZ.y)*(1.0-smoothstep(3.4,4.9,abs(itNS))))*(1.0-itCob)*0.6;
// The craters are also displaced in terrainHeight; darken bowls and the
// irregular blast halo without painting conspicuous round black stickers.
float itBlastEdge=clamp(itScorch*(.61+.62*itNoise(itXZ*1.55)),0.,1.);
float itWet=clamp(smoothstep(0.54,0.78,itNoise(itXZ*0.26))*(itMud*0.72+itRut*0.48+itCob*0.025),0.0,0.68);
itColor=mix(itColor,vec3(.087,.057,.032),itRut*(.25+.35*(1.0-itCob)));
itColor=mix(itColor,vec3(.032,.025,.019),itBlastEdge*.65);
itColor=mix(itColor,vec3(.014,.012,.009),itCraterCore*.82);
// Waterline: narrow derivative-antialiased boundary separating standing water
// from rough damp soil. Sample the identical world-aligned sky panorama along
// the reflected camera ray (not a blue painted stain or screen-space decal).
float itPoolNoise=itNoise(itXZ*1.65+vec2(7.,3.));
float itPoolSite=0.0;
if(itRoadDist<3.9) itPoolSite=${puddleSites};
float itPoolLevel=itPoolSite+(itPoolNoise-.5)*.12;
float itWaterAA=clamp(fwidth(itPoolLevel)*.8,.009,.055);
float itPuddle=smoothstep(.64-itWaterAA,.64+itWaterAA,itPoolLevel);
float itWaterline=smoothstep(.55,.63,itPoolLevel)*(1.0-itPuddle);
float itDamp=smoothstep(.08,.62,itPoolSite);
vec3 itEye=normalize(cameraPosition-vWorldPos);
vec3 itRipple=vec3((itNoise(itXZ*9.)-.5)*.016,1.,(itNoise(itXZ*8.+5.)-.5)*.016);
vec3 itReflected=reflect(-itEye,normalize(itRipple));
vec2 itReflectionUV=vec2(atan(itReflected.z,itReflected.x)*.15915494+.5,asin(clamp(itReflected.y,-1.,1.))*.31830989+.5);
vec3 itPuddleReflection=texture2D(uPuddleSky,itReflectionUV).rgb;
float itFresnel=.15+.85*pow(1.-clamp(itEye.y,0.,1.),5.);
// Turbid shallow water reflects very little at overhead angles. Desaturate
// the reflected environment, never paint full-strength sky into the albedo.
vec3 itMutedSky=mix(vec3(dot(itPuddleReflection,vec3(.2126,.7152,.0722))),itPuddleReflection,.12);
itColor=mix(itColor,itColor*vec3(.49,.46,.43),itDamp*.70);
itColor=mix(itColor,vec3(.021,.021,.018),itWaterline*.46);
itColor=mix(itColor,vec3(.012,.014,.013)+itMutedSky*.012,itPuddle*.87);
itWet=max(itWet,itDamp*.75);
// Broad static irradiance variation evokes broken cloud cover without a
// new shadow-map pass; deliberately not animated or painted into the assets.
float itCloudDapple=smoothstep(.21,.76,itNoise(itXZ*.034+vec2(18.,-7.))*.72+itNoise(itXZ*.072)*.28);
itColor*=mix(.67,1.13,itCloudDapple);
// Contact at masonry footings and curb lips, baked from exact village layout.
float itContact=clamp(vGroundContact,0.,.60);
diffuseColor.rgb*=itColor*(1.0-itWet*0.22)*(1.0-itContact*.65);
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
float itDetailFade=(1.0-smoothstep(22.0,78.0,length(vViewPosition)))*(1.0-itWet*0.45)*(1.0-itPuddle*.98);
float itStrength=uNormalStrength*itDetailFade*(1.0-itMud*0.35-itForest*0.20)*mix(1.0,0.43,itCob);
vec3 itViewX=mat3(viewMatrix)*vec3(1.0,0.0,0.0);
vec3 itTangent=normalize(itViewX-normal*dot(normal,itViewX)+vec3(0.00001));
vec3 itBitangent=normalize(cross(itTangent,normal));
normal=normalize(normal+(itTangent*itDetail.x+itBitangent*itDetail.y)*itStrength);
float itFurrowSlope=sin(itRowCoord*6.283185)*itRowAA*itParcel*itFurrowStrength*.095*(1.0-smoothstep(18.,63.,length(vViewPosition)));
normal=normalize(normal+itTangent*itFurrowSlope);
normal=normalize(mix(normal,mat3(viewMatrix)*vec3(0.,1.,0.),itPuddle*.95));
`;
const ROUGHNESS = `
#include <roughnessmap_fragment>
// Matte battlefield surfaces: dry asphalt/grass/gravel stay matte, only damp ruts catch subtle sheen.
float itRough=mix(clamp(itARM.g,0.72,0.98),0.52,itWet*0.55);
roughnessFactor=clamp(max(roughnessFactor*0.72,0.0)+itRough*0.28,0.62,0.98);
roughnessFactor=mix(roughnessFactor,0.92,itCob);
roughnessFactor=mix(roughnessFactor,0.96,itScorch*0.65);
roughnessFactor=mix(roughnessFactor,.24,itPuddle*.94);
roughnessFactor=mix(roughnessFactor,.34,itPuddle*.95);
`;
const AO = `
#include <aomap_fragment>
// Per-layer cavity occlusion from the packed ARM red channel, plus subtle rut darkening.
float itAO=mix(1.0,clamp(itARM.r,0.52,1.0),0.62)*(1.0-itRut*0.18)*(1.0-itContact*.70);
reflectedLight.indirectDiffuse*=itAO;
`;

function replaceOnce(source, needle, replacement, label) {
  const index = source.indexOf(needle);
  if (index < 0) throw new Error(`Terrain shader hook missing: ${label}`);
  return source.slice(0, index) + replacement + source.slice(index + needle.length);
}

export function attachTerrainMaterial(material, textures, profile) {
  const useArm = Boolean(profile.arm && textures.grassA && textures.forestA && textures.cobbleA && textures.mudA && textures.rockA);
  material.customProgramCacheKey = () => `it-terrain-v43-v45-v47-${useArm ? 'arm' : 'lite'}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrassD: { value: textures.grassD }, uForestD: { value: textures.forestD },
      uCobbleD: { value: textures.cobbleD }, uMudD: { value: textures.mudD }, uRockD: { value: textures.rockD },
      uGrassN: { value: textures.grassN }, uCobbleN: { value: textures.cobbleN },
      uPuddleSky: { value: textures.sky ?? textures.grassD },
      uNormalStrength: { value: profile.normalStrength },
    });
    if (useArm) Object.assign(shader.uniforms, {
      uGrassA: { value: textures.grassA }, uForestA: { value: textures.forestA },
      uCobbleA: { value: textures.cobbleA }, uMudA: { value: textures.mudA }, uRockA: { value: textures.rockA },
    });
    shader.vertexShader = replaceOnce(shader.vertexShader, '#include <common>',
      '#include <common>\nattribute vec4 aSplat;\nattribute float aGroundContact;\nattribute vec4 aField;\nvarying vec4 vSplat;\nvarying vec3 vWorldPos;\nvarying float vGroundContact;\nvarying vec4 vField;', 'vertex common');
    shader.vertexShader = replaceOnce(shader.vertexShader, '#include <begin_vertex>',
      '#include <begin_vertex>\nvSplat=aSplat;\nvGroundContact=aGroundContact;\nvField=aField;\nvWorldPos=(modelMatrix*vec4(transformed,1.0)).xyz;', 'begin_vertex');
    const common = useArm ? `#define IT_PACKED_ARM\n${COMMON}` : COMMON;
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <common>', common, 'fragment common');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>\n${MAP}`, 'map_fragment');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <roughnessmap_fragment>', ROUGHNESS, 'roughnessmap_fragment');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <normal_fragment_maps>', NORMAL, 'normal_fragment_maps');
    shader.fragmentShader = replaceOnce(shader.fragmentShader, '#include <aomap_fragment>', AO, 'aomap_fragment');
    if(shader.fragmentShader.includes('#include <opaque_fragment>'))shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>','outgoingLight=mix(outgoingLight,itMutedSky*.20,itPuddle*(.025+.075*itFresnel));\n#include <opaque_fragment>');
  };
  return material;
}
