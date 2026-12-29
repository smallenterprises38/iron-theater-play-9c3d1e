import {sampleSmokePlume} from './smoke-plume.js';
import * as THREE from 'three';
import { makeRandom } from './render-quality.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
function rgbaTexture(w,h,name,shade){
  const data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const c=shade((x+.5)/w,(y+.5)/h);
    for(let i=0;i<4;i++)data[(y*w+x)*4+i]=Math.round(255*clamp(c[i]));
  }
  const tex=new THREE.DataTexture(data,w,h,THREE.RGBAFormat);
  tex.name=name;tex.colorSpace=THREE.SRGBColorSpace;tex.magFilter=tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;
  return tex;
}

// Original authored RGBA billows and flame shapes; transparent borders prevent
// rectangular cards. Texture coordinates use the same bottom-up convention as THREE.
export function makeBattleEffectTextures(seed=2026){
  const rng=makeRandom(seed+430),grid=Array.from({length:64*64},()=>rng());
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y),u=x-ix,v=y-iy;
    const a=(i,j)=>grid[(i&63)+64*(j&63)];
    return mix(mix(a(ix,iy),a(ix+1,iy),smooth(0,1,u)),mix(a(ix,iy+1),a(ix+1,iy+1),smooth(0,1,u)),smooth(0,1,v));
  }
  const lobes=[[0,0,.49]];
  for(let i=0;i<8;i++){const a=i*Math.PI/4;lobes.push([Math.cos(a)*(.34+rng()*.16),Math.sin(a)*(.34+rng()*.14),.27+rng()*.12]);}
  const smoke=rgbaTexture(128,128,'V43 billowed smoke',(u,v)=>{
    const x=u*2-1,y=v*2-1;
    let d=0;for(const [a,b,r] of lobes)d=Math.max(d,Math.exp(-((x-a)**2+(y-b)**2)/(r*r)));
    const n=noise(u*13,v*13)*.65+noise(u*31,v*31)*.35;
    const edge=(1-smooth(.79,.98,Math.max(Math.abs(x),Math.abs(y))));
    const alpha=smooth(.12,.52,d+(n-.5)*.24)*edge*.92;
    const shade=clamp(.65+.22*n+.12*y-.10*d);
    return [shade,shade*.985,shade*.96,alpha];
  });
  // Soft, turbulent incandescent pockets, not illustrated flame silhouettes.
  // Keep the density smooth in the centre and dissipate at every card edge.
  const hotCloud=(name,seedShift,elongated)=>rgbaTexture(128,128,name,(u,v)=>{
    const x=(u-.5)*2,y=(v-.5)*2;
    const nx=noise(u*9+seedShift,v*11)*.62+noise(u*24,v*29+seedShift)*.38;
    const px=x+.18*(noise(u*8,v*8+9)-.5),py=y+.24*(noise(u*9+7,v*7)-.5);
    const blob=(a,b,rx,ry)=>Math.exp(-(((px-a)/rx)**2+((py-b)/ry)**2));
    const d=Math.max(blob(-.20,-.26,.43,.45),blob(.18,-.21,.38,.49),
      blob(.01,.18,.43,elongated?.62:.42),blob(-.31,.10,.26,.33));
    const ramp=smooth(.08,.72,d+(nx-.5)*.24);
    const edge=(1-smooth(.70,.98,Math.max(Math.abs(x),Math.abs(y))));
    const hot=smooth(.34,.89,d)*(.65+.35*nx);
    return [mix(.60,.99,hot),mix(.10,.60,hot),mix(.025,.19,hot),ramp*edge*.94];
  });
  const flame=hotCloud('V44 turbulent incandescent cloud',6,true);
  const ember=rgbaTexture(96,96,'V45 soft ember radiance',(u,v)=>{
    const x=(u-.5)*2,y=(v-.5)*2;
    const n=noise(u*8+9,v*7)*.7+noise(u*21,v*23)*.3;
    const d=Math.exp(-(x*x*4.4+y*y*5.2))*(.65+.35*n);
    const edge=(1-smooth(.56,.96,Math.max(Math.abs(x),Math.abs(y))));
    return [1,.75+.20*d,.47+.22*d,d*edge*.96];
  });
  const burst=hotCloud('V44 short-lived impact core',21,false);
  // Denser charcoal billow for sustained smoke; non-additive, with soft edges.
  const soot=rgbaTexture(128,128,'V44 charcoal billow',(u,v)=>{
    const x=u*2-1,y=v*2-1;
    let d=0;for(const [a,b,r] of lobes)d=Math.max(d,Math.exp(-((x-a)**2+(y-b)**2)/((r*1.12)**2)));
    const n=noise(u*12,v*13)*.60+noise(u*29,v*33)*.40;
    const edge=1-smooth(.77,.98,Math.max(Math.abs(x),Math.abs(y)));
    const alpha=smooth(.03,.76,d+(n-.5)*.22)*edge;
    const shade=clamp(.65+.21*n+.11*y-.12*d);
    return [shade,shade*.99,shade*.98,alpha];
  });
  const flash=rgbaTexture(128,64,'V43 directional muzzle core',(u,v)=>{
    const y=Math.abs(v-.5)*2;
    const taper=.37*(1-u)**.75+.017;
    const waves=.75+.25*Math.sin(u*31+noise(u*11,v*8)*3);
    const tongue=1-y/(taper*waves);
    const streak=Math.max(0,1-Math.abs(y-.14*Math.sin(u*9))/(.065*(1-u)+.005))*.58;
    const d=Math.max(tongue,streak)*(1-smooth(.76,.995,u))*smooth(0,.02,u);
    const a=smooth(.01,.27,d),hot=smooth(.2,.8,d);
    return [1,mix(.39,1,hot),mix(.035,.87,hot),a];
  });
  return {smoke,flame,flash,burst,soot,ember};
}

export function makeRuinFire(scene,tex,profile,origin,seed=2026,anchors=null){
  const rng=makeRandom(seed+431),n=profile==='mobile'?6:profile==='balanced'?9:12, f=profile==='mobile'?2:3;
  const base=origin.clone(),vent=anchors?.vent?.clone()??base.clone().add(new THREE.Vector3(0,4.7,0));
  const pockets=anchors?.pockets??[base.clone(),base.clone().add(new THREE.Vector3(.5,0,0))];
  const smoke=[],flames=[];
  for(let i=0;i<n;i++){
    const mat=new THREE.SpriteMaterial({map:tex.soot??tex.smoke,color:[0x292c2e,0x343737,0x484947][i%3],transparent:true,opacity:.65,depthWrite:false,depthTest:true,fog:true});
    const sprite=new THREE.Sprite(mat);sprite.name='V43 ruin smoke';sprite.userData.effect='ruin-smoke';scene.add(sprite);
    smoke.push({sprite,phase:(i+.45)/n,drift:(rng()-.5)*1.1,spin:(rng()-.5)*.6});
  }
  for(let i=0;i<f;i++){
    const mat=new THREE.SpriteMaterial({map:tex.ember??tex.flame,color:i===1?0xffbe72:0xf7a75c,transparent:true,opacity:.45,depthWrite:false,depthTest:true,blending:THREE.NormalBlending});
    const sprite=new THREE.Sprite(mat);sprite.name='V43 ruin flame';sprite.userData.effect='recessed-ember';scene.add(sprite);
    flames.push({sprite,phase:rng()*6,pocket:pockets[i%pockets.length].clone(),dx:(rng()-.5)*.12,dz:(rng()-.5)*.12});
  }
  function update(seconds){
    for(const p of smoke){
      const t=(p.phase+seconds*.088)%1;
      // The broken roof is an exhaust opening; wind carries a coherent dark
      // plume west and away from the close-up cameras, into the road gap.
      const a=sampleSmokePlume(t,p.drift,'ruin');
      p.sprite.position.set(vent.x+a.x,vent.y+a.y,vent.z+a.z);
      p.sprite.scale.set(a.width,a.width*a.aspect,1);p.sprite.material.rotation=p.spin*.30;
      p.sprite.material.opacity=a.opacity;
    }
    for(const p of flames){
      const h=.50+.065*Math.sin(seconds*5+p.phase)+.025*Math.cos(seconds*11+p.phase);
      p.sprite.position.copy(p.pocket).add(new THREE.Vector3(p.dx+.025*Math.sin(seconds*5+p.phase),h*.32,p.dz));
      p.sprite.scale.set(h*.86,h,1);p.sprite.material.opacity=.34+.055*Math.sin(seconds*7+p.phase);
    }
  }
  update(0);return {smokeCount:n,flameCount:f,update};
}

// Two fixed slots, crossed local-X cards. Origin is the actual articulated
// muzzle transform passed by the existing presentation rig.
export function makeCannonFlashPool(scene,map){
  const slots=[],axis=new THREE.Vector3(1,0,0),geo=new THREE.PlaneGeometry(1,1);
  geo.translate(.5,0,0);
  for(let i=0;i<2;i++){
    const group=new THREE.Group(),mat=new THREE.MeshBasicMaterial({map,color:0xffffff,transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending});
    for(let j=0;j<2;j++){const m=new THREE.Mesh(geo,mat);m.rotation.x=j*Math.PI/2;group.add(m);}
    group.name='V43 cannon flash';group.visible=false;scene.add(group);slots.push({group,mat,age:1});
  }
  function trigger(pos,dir){
    const s=slots.find(v=>!v.group.visible)||slots.reduce((a,b)=>a.age>b.age?a:b);
    s.age=0;s.group.position.copy(pos);s.group.quaternion.setFromUnitVectors(axis,dir.clone().normalize());
    s.group.scale.set(1.8,1.15,1.15);s.mat.opacity=1;s.group.visible=true;
  }
  function update(dt){
    for(const s of slots)if(s.group.visible){
      s.age+=dt;const t=s.age/.135;
      if(t>=1){s.group.visible=false;continue;}
      s.group.scale.set(1.8+t*1.0,1.15+t*.7,1.15+t*.7);s.mat.opacity=(1-t)**.65;
    }
  }
  return {trigger,update,get activeCount(){return slots.filter(v=>v.group.visible).length;}};
}
