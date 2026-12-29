// Continuous billowing plume envelope, not a twisting column. The same wind
// carries every puff; small independent turbulence disperses the aged plume.
const smooth=(a,b,t)=>{const s=Math.max(0,Math.min(1,(t-a)/(b-a)));return s*s*(3-2*s);};
export function sampleSmokePlume(t,offset=0,kind='ruin'){
  const far=kind==='horizon';
  const drift=Math.pow(t,1.25),spread=Math.pow(t,1.12);
  return {
    x:far?-18*drift+offset*(.75+2.8*t):-8.5*drift+offset*spread*.72,
    y:far?1.0+34*t:11*(t*.88+.12*Math.sqrt(t)),
    z:far?-12*drift+offset*(.5+1.5*t):-12*drift+offset*spread*.38,
    width:(far?12.5:1.75)+(far?12.5:5.7)*spread,
    aspect:far?1.04-.18*t:1.18-.16*t,
    opacity:far?(.76+.24*smooth(0,.14,t))*(1-smooth(.62,1,t))*.26:smooth(0,.075,t)*(1-smooth(.70,1,t))*.69*(1-.37*t),
  };
}
