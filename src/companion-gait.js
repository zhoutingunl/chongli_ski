// Stride profiles for imported rigs without a running clip. Distances are
// in downhill world metres, with negative Z pointing forward.
const tau=2*Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const mix=(a,b,t)=>a+(b-a)*t;
function plantTravel(t){
  const ease=.16;
  if(t<ease)return t*t/(2*ease*(1-ease));
  if(t>1-ease)return 1-(1-t)**2/(2*ease*(1-ease));
  return (t-.5*ease)/(1-ease);
}
function smooth(x,a,b){
  const t=clamp((x-a)/(b-a),0,1);
  return t*t*(3-2*t);
}
const trot=[0,.5,.5,0];
// Front pair lands in succession, then the rear pair comes through under
// the torso. Shiba keeps more overlap and a shorter aerial phase.
const canter={bengal:[0,.10,.53,-.35],shiba:[0,.12,.43,-.438]};
export const strideStyle=(speed,id)=>id==='bengal'?smooth(speed,2.65,4.55):smooth(speed,3.10,5.18);
export function gaitCadence(speed){return 1.30+1.50*smooth(speed,.6,7.6)+.78*smooth(speed,7.9,12.5);}

export function sampleGait(phase,speed,height,amount,out,leg=0,id='bengal'){
  const cat=id==='bengal',fast=strideStyle(speed,id),front=leg<2;
  const local=phase-mix(trot[leg],canter[id][leg],fast);
  const t=local-Math.floor(local);
  const stance=mix(.61,cat?(front?.29:.285):(front?.35:.385),fast);
  const planted=t<stance;
  const p=planted?t/stance:(t-stance)/(1-stance);
  const rearShiba=!cat&&!front;
  const depth=clamp(speed*stance/(2*gaitCadence(speed)),.046,height*mix(.40,cat?(front?.46:.56):(front?.56:.25),fast));
  // The contact curve is nearly linear mid-stance and is smooth at lift-off.
  // Airborne paws recover forward on a rounded arc instead of tracing a line.
  const recovery=rearShiba?mix(p,p+.16*Math.sin(Math.PI*p)**2,fast):p;
  const travel=planted?mix(-Math.cos(p*Math.PI),2*plantTravel(p)-1,.36):Math.cos(recovery*Math.PI);
  const swingHeight=height*mix(.100,cat?(front?.18:.235):front?.235:.197,fast)*(front?1:1.15);
  const reachBias=(front?-.010:rearShiba?-height*.141:.024)*fast;
  out.z=(travel*depth+reachBias)*amount;
  out.y=planted?0:Math.sin(p*Math.PI)**2*swingHeight*amount;
  out.toeCurl=cat&&!planted?fast*Math.sin(p*Math.PI)**2:0;
  out.planted=planted;
  out.progress=p;
  out.support=planted?smooth(p,0,.18)*(1-smooth(p,.82,1)):0;
  return out;
}

export function bodyStride(phase,speed,height,amount,id,out){
  const run=strideStyle(speed,id),cat=id==='bengal';
  const rock=Math.sin(tau*(phase-.39))*run*amount;
  const gather=Math.cos(tau*(phase-.44))*run*amount;
  out.run=run;
  out.pitch=rock*(cat?.14:.105)-run*.018;
  out.back=gather*(cat?.19:.107);
  out.neck=-out.pitch*.60-out.back*.38;
  out.lift=height*amount*(mix(.017,.035,run)*(1-Math.cos(tau*phase*2))+
    .057*run*Math.max(0,Math.cos(tau*(phase-.905))));
  return out;
}
