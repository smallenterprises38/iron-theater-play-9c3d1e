// Dimensions in local metres. Axes follow the same curved road reference as
// the terrain shader; XY sites are centered in existing depressed crater bowls.
// Radii bound the damp fringe; the standing water core is smaller still.
export const PUDDLE_SITES=Object.freeze([
  ['EW',-27.4,-2.62,.92,.28],['EW',-18.2,2.65,.78,.26],
  ['EW',-8.5,-2.7,.73,.25],['EW',7.9,2.68,.64,.22],
  ['EW',21.7,-2.65,.82,.26],['EW',33.1,2.50,1.04,.27],
  ['EW',49.4,-2.62,.68,.23],['NS',-24.7,-2.56,.84,.29],
  ['NS',-39.2,2.63,1.04,.24],['NS',-14.4,2.58,.71,.22],
  ['NS',9.2,-2.58,.68,.24],['NS',20.5,2.61,.91,.28],
  ['NS',35.3,-2.5,.75,.22],['NS',48.1,2.44,.88,.25],
  ['EW',25.4,1.14,.65,.18],['NS',-31.7,-1.15,.62,.18],
  ['XY',12.6,-2.5,.55,.37],['XY',-13,-1.35,.47,.31],
  ['XY',-1.6,-10.9,.45,.32],
].map(v=>Object.freeze(v)));

// Broad, shallow local depressions around the painted water core. Keep the
// existing crater geometry, and don't disturb the centre line or footings.
// At coarse LOD some sub-metre bowls are resolved primarily by material.
export function puddleDepression(x,z,ew,ns){
  if(Math.min(Math.abs(ew),Math.abs(ns))>3.9)return 0;
  let depth=0;
  for(const [axis,a,b,rx,ry] of PUDDLE_SITES){
    if(axis==='XY')continue;
    const u=(axis==='EW'?x:z)-a,v=(axis==='EW'?ew:ns)-b;
    if(Math.abs(u)>rx*1.7||Math.abs(v)>ry*1.8+.22)continue;
    const q=(u/(rx*1.7))**2+(v/(ry*1.8+.22))**2;
    const w=Math.max(0,1-q);depth=Math.max(depth,.055*w*w);
  }
  return depth;
}
