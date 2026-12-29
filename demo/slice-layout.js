import { puddleDepression } from './ground-detail.js';
// Original Iron Theater village plan. Coordinates in scene metres; Y up.
// Keep the layout separate so placement, terrain and tests agree.
export const SLICE = Object.freeze({ half:75, visualHalf:145, roadHalf:3.25, villageRadius:26 });
export const BUILDINGS = Object.freeze([
  { id:'northwest-farm', x:-13.6,z:-10.8,w:9.5,d:7.7,h:5.2,rise:2.6, yaw:0.03, type:'house', finish:'cream', roof:'clay', door:true,style:'lime-farm',dormers:2,porch:true,shutters:'blue' },
  { id:'north-hall', x:-7.4,z:-18.5,w:6.0,d:7.5,h:5.6,rise:1.75,yaw:0.02,type:'workshop',finish:'brick',roof:'slate',door:true,style:'brick-workshop' },
  { id:'ruined-house', x:11.5,z:-10.0,w:8.2,d:7.6,h:5.45,rise:2.25,yaw:-0.07,type:'ruin',finish:'cream',roof:'clay',door:true,style:'damaged-render' },
  { id:'east-cottage', x:23.0,z:-10.5,w:7.0,d:6.4,h:3.0,rise:2.15,yaw:-0.07,type:'house',finish:'stone',roof:'clay',door:true,style:'fieldstone-cottage',shutters:'green' },
  { id:'southwest-cottage',x:-14.8,z:11.3,w:8.6,d:7.1,h:3.1,rise:2.15,yaw:Math.PI-0.09,type:'house',finish:'stone',roof:'slate',door:true,style:'stone-longhouse',shutters:'wood' },
  { id:'south-barn',x:-26,z:12.9,w:10.2,d:7.1,h:3.7,rise:2.1,yaw:Math.PI/2,type:'barn',finish:'brick',roof:'slate',door:true,style:'brick-barn' },
  { id:'southeast-house',x:15.8,z:11.7,w:8.8,d:7.4,h:5.0,rise:1.75,yaw:Math.PI+0.07,type:'house',finish:'ochre',roof:'slate',door:true,style:'limestone-townhouse',dormers:1,porch:true,shutters:'green' },
  { id:'shed',x:25.7,z:13.9,w:5.4,d:4.7,h:2.7,rise:1.2,yaw:Math.PI/2,type:'barn',finish:'stone',roof:'slate',door:true,style:'stone-shed' },
]);
// Visual craters only. Road impacts stay clear of initial vehicles and squad.
export const CRATERS=Object.freeze([[8.0,-5.2,1.65,0.43],[12.6,-2.5,1.35,0.33],[-10.4,2.9,1.2,0.26],[-13.0,-1.35,1.25,.25],[15.4,1.4,1.15,.24],[-1.60,-10.9,1.10,.25]]);
// Original plot plan, surveyed in local scene metres. Each yard/field has a
// separate cultivar/soil colour, row direction and feathered boundary.
export const PARCELS=Object.freeze([
  {id:'north-field',x:-17.8,z:-35.0,hx:8.2,hz:11.0,yaw:.14,kind:'plow'},
  {id:'east-harvest',x:20,z:-29.6,hx:9.6,hz:9.6,yaw:-.16,kind:'stubble'},
  {id:'east-crops',x:43,z:14.5,hx:13.8,hz:8.6,yaw:.07,kind:'crop'},
  {id:'south-field',x:37,z:37,hx:13,hz:11,yaw:-.19,kind:'plow'},
  {id:'west-pasture',x:-23.5,z:29.0,hx:13,hz:8.1,yaw:.18,kind:'stubble'},
  {id:'west-garden',x:-22.8,z:-12.5,hx:2.1,hz:4.2,yaw:.08,kind:'crop'},
  {id:'south-garden',x:16.5,z:20.9,hx:4.3,hz:2.1,yaw:.10,kind:'crop'},
  {id:'far-harvest',x:38,z:-55,hx:16,hz:10,yaw:.17,kind:'stubble'}
]);
export const roadEW=x=>Math.sin(x*.042)*1.15;
export const roadNS=z=>Math.sin(z*.048)*1.05;
export const roadDist=(x,z)=>Math.min(Math.abs(z-roadEW(x)),Math.abs(x-roadNS(z)));
export function hash(x,z){const v=Math.sin(x*127.1+z*311.7)*43758.5453;return v-Math.floor(v);}
export function smooth(a,b,x){const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);}
export function noise(x,z){const ix=Math.floor(x),iz=Math.floor(z),fx=smooth(0,1,x-ix),fz=smooth(0,1,z-iz);return (hash(ix,iz)*(1-fx)+hash(ix+1,iz)*fx)*(1-fz)+(hash(ix,iz+1)*(1-fx)+hash(ix+1,iz+1)*fx)*fz;}
export function fbm(x,z){return noise(x,z)*.57+noise(x*2.17+8,z*2.17-4)*.29+noise(x*4.77-3,z*4.77+8)*.14;}
export function inBuilding(x,z,padding=0){
  return BUILDINGS.some(b=>{const c=Math.cos(b.yaw),s=Math.sin(b.yaw),dx=x-b.x,dz=z-b.z;return Math.abs(dx*c-dz*s)<b.w/2+padding && Math.abs(dx*s+dz*c)<b.d/2+padding;});
}
export function courtyard(x,z){return BUILDINGS.some(b=>Math.abs(x-b.x)<b.w/2+1.3&&Math.abs(z-b.z)<b.d/2+1.3);}
export function craterMask(x,z){let w=0;for(const [cx,cz,r] of CRATERS)w=Math.max(w,1-smooth(r*.5,r*1.65,Math.hypot(x-cx,z-cz)));return w;}
export function parcelSample(x,z){
  // Row coordinate is measured in metres across the selected plot, not UVs.
  let weight=0,kind=null,row=0,parcel=null;
  const road=roadDist(x,z);
  if(road<5.0)return {weight,kind,row,parcel};
  for(const p of PARCELS){
    const margin=p.kind==='crop'?2.7:4.2;
    if(Math.abs(x-p.x)>p.hx+p.hz*.24+margin||Math.abs(z-p.z)>p.hz+p.hx*.24+margin)continue;
    if(inBuilding(x,z,.65))continue;
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),dx=x-p.x,dz=z-p.z;
    const u=dx*c-dz*s,v=dx*s+dz*c;
    const crop=p.kind==='crop';
    const jitter=(noise(x*.36,z*.36)-.5)*(crop?2.1:3.3)+(noise(x*.12+19,z*.12-8)-.5)*(crop?1.1:2.2)+(noise(x*1.15,z*1.15)-.5)*.48;
    // Harvest/plow headlands taper at rounded corners, unlike cropped garden beds.
    const edge=crop?Math.min(p.hx-Math.abs(u),p.hz-Math.abs(v))+jitter:
      Math.min(p.hx,p.hz)*(1-Math.pow(Math.pow(Math.abs(u)/p.hx,5)+Math.pow(Math.abs(v)/p.hz,5),.2))+jitter;
    const w=smooth(crop?-1.05:-1.85,crop?1.65:2.95,edge)*smooth(5.0,6.1,road);
    if(w>weight){weight=w;kind=p.kind;row=u;parcel=p.id;}
  }
  return {weight,kind,row,parcel};
}
export function fieldChannels(x,z){
  const f=parcelSample(x,z);
  return [f.kind==='plow'?f.weight:0,f.kind==='stubble'?f.weight:0,f.kind==='crop'?f.weight:0,f.row];
}
export function fieldMask(x,z){return parcelSample(x,z).weight;}
// Shared broad vegetation/field masks. These are visual only; no simulation map change.
export function woodlandCover(x,z){
  const n=fbm(x*.075+5,z*.075-11);
  const belt=Math.max(
    smooth(18,33,-z)*smooth(7,15,Math.abs(x)),
    smooth(25,38,-x)*(1-smooth(18,29,z)),
    smooth(27,39,x)*(1-smooth(9,22,z)),
    smooth(27,39,-x)*smooth(22,35,z)
  );
  return belt*(.30+.70*n)*(1-smooth(.25,.85,fieldMask(x,z))*.75)*smooth(5,9,roadDist(x,z));
}
export function groundContact(x,z){
  // Distance to actual rotated building foundation, not its centre.
  let edge=Infinity;
  for(const b of BUILDINGS){
    const c=Math.cos(b.yaw),s=Math.sin(b.yaw),dx=x-b.x,dz=z-b.z;
    const ax=Math.abs(dx*c-dz*s)-b.w*.5,az=Math.abs(dx*s+dz*c)-b.d*.5;
    const outside=Math.hypot(Math.max(ax,0),Math.max(az,0));
    edge=Math.min(edge,outside);
  }
  const building=(1-smooth(.12,1.45,edge))*.50;
  const r=roadDist(x,z), village=(1-smooth(17,23,Math.max(Math.abs(x),Math.abs(z))))*smooth(5,7,Math.max(Math.abs(x),Math.abs(z)));
  const curb=(1-smooth(.04,.44,Math.abs(r-3.54)))*village*.36;
  return Math.min(.60,building+curb);
}
export function terrainHeight(x,z){
  const ew=z-roadEW(x),ns=x-roadNS(z),r=Math.min(Math.abs(ew),Math.abs(ns)), village=smooth(22,44,Math.hypot(x,z)), off=smooth(3.2,8.5,r);
  const macro=(fbm(x*.022+1,z*.023-2)-.43)*8.8 + Math.sin(x*.039-z*.024)*.85;
  const micro=(fbm(x*.23,z*.23)-.5)*.24;
  let y=(macro*village+micro)*off+.055*Math.exp(-Math.pow(r/2.5,2));
  y-=puddleDepression(x,z,ew,ns);
  // Drained countryside shoulders; no repeated deep ridges on tarmac.
  y-=Math.exp(-Math.pow((r-5.0)/.85,2))*.24*smooth(22,34,Math.hypot(x,z));
  for(const [cx,cz,rad,depth] of CRATERS){const d=Math.hypot(x-cx,z-cz)/rad;y-=Math.exp(-d*d*3)*depth;y+=Math.exp(-Math.pow((d-1)/.32,2))*depth*.32;}
  if(inBuilding(x,z,.12)) return Math.max(-.12,Math.min(.10,y));
  return y;
}
export function layerWeights(x,z){
  const r=roadDist(x,z), c=craterMask(x,z), n=fbm(x*.22,z*.22);
  const edgeJitter=(noise(x*.65,z*.65)-.5)*.42+(n-.5)*.22;
  const asphalt=(1-smooth(3.02,3.68,r+edgeJitter))*(1-c*.74);
  const shoulder=smooth(3.05,3.54,r+edgeJitter)*(1-smooth(4.2,5.7,r+edgeJitter*.9))*(.49+.46*n);
  const court=courtyard(x,z)? .60:0;
  const f=parcelSample(x,z);
  const grassland=f.weight;
  const mud=Math.min(1,c*.92+grassland*(f.kind==='plow'?.82:f.kind==='stubble'?.46:.30)+smooth(4.1,4.8,r)*(1-smooth(5.2,6.1,r))*.35);
  const woodland=woodlandCover(x,z)*(.60+.38*n);
  return [Math.max(0,asphalt),Math.max(0,mud),Math.max(0,woodland),Math.min(1,shoulder*.9+court)];
}
