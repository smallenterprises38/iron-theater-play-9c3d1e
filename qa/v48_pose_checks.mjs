export function assertV48Pose(c,bagHeight){
  const v=c.visual,fail=condition=>{if(!condition)throw Error('V48 measured pose regression '+JSON.stringify(c));};
  fail(v&&Object.values(v).flat().filter(x=>typeof x==='number').every(Number.isFinite));
  if(c.action==='cover'){
    fail(v.cover>=.98&&v.chestHeight<=bagHeight+.025&&v.hipHeight<.34&&v.headHeight<bagHeight+.29&&v.muzzleHeight>=bagHeight-.025);
  }else if(c.action==='rush'){
    fail(v.speed>=1.5&&v.torsoLean>=.36&&v.footStride>=.48&&v.rifleDirection[0]<-.40&&v.rifleDirection[1]<-.30&&v.minFoot>=-.03&&v.minFoot<=.25);
  }else if(c.action==='reload'){
    if(v.reloadPhase>=.43&&v.reloadPhase<=.58)fail(v.magazineDisplacement>.13&&v.magazineOffset>.90&&v.magazineHandDistance<.19);
    else fail(v.magazineDisplacement<.025);
    fail(v.muzzleHeight>=.10);
  }
  return true;
}
