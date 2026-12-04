// Season reports distinguish upper Dinosaur's moguls, Flying Dragon's
// ungroomed run and the wild fields on Soaring/Mighty. These extents and
// shapes are design profiles, not a survey of each individual snow bump.
const zones=[
  // trail, first/last fraction, half-width fraction, height, base depth, seed, dune length, drift, crest profile
  ['w878706033', .025,.94, .55, .98,.59, 12, 3.8,.26,'upper'],
  ['w259702568', .18,.92, .49, .91,.54, 64, 5.2,.49,'banks'],
  ['w639930438', .19,.90, .46, .77,.51, 27, 4.2,.32,'pockets'],
  ['w483990514', .10,.94, .51, .83,.48, 91, 3.9,.24,'fall-line'],
];
const clamp=(t,lo=0,hi=1)=>Math.max(lo,Math.min(hi,t));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};

export function wanlongMoguls(trails){
  return zones.flatMap(([id,from,to,spread,amplitude,depth,seed,spacing,driftSize,profile])=>{
    const trail=trails.get(id);if(!trail)return [];
    const width=trail.width*spread, points=trail.points;
    let cursor=0;
    const spans=points.slice(1).map(([ex,ez],i)=>{
      const [x,z]=points[i],length=Math.hypot(ex-x,ez-z),prior=cursor;
      cursor+=length;
      return {x,z,dx:(ex-x)/length,dz:(ez-z)/length,length,prior,width,
        bounds:{minX:Math.min(x,ex)-width,minZ:Math.min(z,ez)-width,maxX:Math.max(x,ex)+width,maxZ:Math.max(z,ez)+width}};
    }).filter(s=>s.length>0);
    const start=from*cursor,end=to*cursor;
    const segments=spans.filter(s=>s.prior<end&&s.prior+s.length>start).map(s=>({...s,
      start:Math.max(0,start-s.prior),end:Math.min(s.length,end-s.prior)}));
    const bounds={
      minX:Math.min(...segments.map(s=>s.bounds.minX)),maxX:Math.max(...segments.map(s=>s.bounds.maxX)),
      minZ:Math.min(...segments.map(s=>s.bounds.minZ)),maxZ:Math.max(...segments.map(s=>s.bounds.maxZ)),
    };
    return [{id,kind:'moguls',local:true,segments,bounds,width,start,end,amplitude,depth,seed,spacing,driftSize,profile}];
  });
}

const inside=(x,z,b)=>x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ;
function mark(f,x,z){
  let best=f.width**2,result,across;
  for(const s of f.segments){
    if(!inside(x,z,s.bounds))continue;
    const rx=x-s.x,rz=z-s.z,along=clamp(rx*s.dx+rz*s.dz,0,s.length);
    const d=(rx-along*s.dx)**2+(rz-along*s.dz)**2;
    if(d>=best)continue;
    best=d;result=s.prior+along;across=(rz*s.dx-rx*s.dz)/f.width;
  }
  if(result==null)return null;
  return {progress:(result-f.start)/(f.end-f.start),across,strength:
    smooth(f.start,f.start+30,result)*(1-smooth(f.end-36,f.end,result))*
    (1-smooth(f.width*.65,f.width,Math.sqrt(best)))};
}

export function wildMogulSurface(features,x,z,near,noise,hash){
  let chosen,loc,strength=0;
  for(const f of features){
    if(!inside(x,z,f.bounds))continue;
    const location=mark(f,x,z);if(!location)continue;
    let influence=location.strength;
    // Feather away from the centre of a neighbouring groomed crossing.
    if(near.trail&&near.trail.id!==f.id)influence*=smooth(3,9,near.distance);
    if(influence>strength){chosen=f;loc=location;strength=influence;}
  }
  if(!chosen)return null;
  const {seed,depth,amplitude,spacing,driftSize,profile}=chosen;
  // Independently jitter and rotate each dome. Neighbouring bumps can overlap
  // into banks or leave open troughs, rather than forming a race-course grid.
  const u=x/spacing+seed,v=z/spacing-seed;
  const i0=Math.floor(u),j0=Math.floor(v);
  let mound=0;
  for(let j=j0-1;j<=j0+1;j++)for(let i=i0-1;i<=i0+1;i++){
    const a=hash(i,j),b=hash(j,i+47),c=hash(i+257,j-31);
    if(a<.13)continue;
    const du=u-i-.12-.76*b,dv=v-j-.12-.76*c;
    const angle=(b-c)*2.7,co=Math.cos(angle),si=Math.sin(angle);
    const stretch=profile==='fall-line'?1.25:1;
    const r=Math.hypot((du*co-dv*si)/(.28+c*.42),(du*si+dv*co)/((.31+b*.49)*stretch));
    const height=amplitude*(.32+.77*a)*(1-smooth(0,1,r));
    mound=Math.max(mound,height);
  }
  const drift=noise(u*.27,v*.26),grain=noise(u*1.4,v*1.28);
  const shape=profile==='upper'?1.19-.42*smooth(.3,.92,loc.progress):
    profile==='banks'?.91+.37*smooth(.26,.86,Math.abs(loc.across)):
    profile==='pockets'?.83+.39*noise(u*.18,v*.32):.91+.24*noise(v*.20,u*.28);
  const relief=(mound*shape+(drift-.50)*driftSize+(grain-.53)*.16)*strength;
  return {kind:'moguls',relief,depth:(depth+drift*.24+grain*.10)*strength,rim:0,strength};
}
