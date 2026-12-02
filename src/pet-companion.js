import {runSpeedLimit} from './pet-config.js';

const mix=(x,y,t)=>x+(y-x)*t;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const smooth=t=>t*t*(3-2*t);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const detours=[.38,-.38,.72,-.72,1.06,-1.06,1.42,-1.42,1.86,-1.86,2.42,-2.42,Math.PI];
export const companionDrawNear=(distance,visible)=>distance<(visible?39:35);
export const catShoulderSpeed=20/3.6,catGroundSpeed=14/3.6;

function axes(owner){
  const p=owner.travelHeading??owner.heading??0,fx=Math.sin(p),fz=-Math.cos(p);
  return {p,fx,fz,sx:-fz,sz:fx};
}

// On the snow both the formation and obstacle recovery use the rider's travel frame.
export class CompanionRun {
  constructor(data,random=Math.random){
    this.data=data;this.random=random;this.pace=runSpeedLimit;this.gap=1.55;this.reset();
  }
  configure(model){
    this.pace=model.pace;this.gap=model.gap??(model.height<.5?1.27:1.57);
    this.behavior=model.behavior;this.reset();
  }
  reset(){
    this.ready=false;this.age=0;this.speed=0;this.edge=0;this.pressure=0;
    this.distance=0;this.side=1;this.mode='summit';
    this.waiting=false;this.waitAge=0;this.waitCooldown=0;this.ownerGaze=null;
    this.stuck=0;this.recovering=false;
    this.cross=null;this.nextCross=1.9+3*this.random();this.lookPhase=6.28*this.random();
    this.shoulderMode='ground';this.shoulderClock=0;this.fastAge=0;this.slowAge=0;
    this.attached=false;this.perch=0;this.mountProgress=0;this.climbing=false;
  }
  get onShoulder(){return this.attached&&(this.shoulderMode==='settle'||this.shoulderMode==='perched'||this.shoulderMode==='down');}
  hit(x,z){return this.data.obstacles?.contact(x,z);}
  clearStride(bearing,length,frame,ahead,lateral){
    const {fx,fz,sx,sz}=frame,dx=Math.sin(bearing),dz=-Math.cos(bearing);
    const along=dx*fx+dz*fz,across=dx*sx+dz*sz;
    const n=Math.max(1,Math.ceil(length/.24));
    for(let i=1;i<=n;i++){
      const d=length*i/n,next=ahead+along*d;
      // Back away from the ski line by steering, never by projecting onto
      // a new lane. A genuinely clear crossing ahead of the skier is fine.
      if(Math.abs(next)<2.55&&Math.abs(lateral+across*d)<Math.min(1.01,Math.abs(lateral))-.0001)return false;
      if(this.hit(this.x+dx*d,this.z+dz*d))return false;
    }
    return true;
  }
  openLane(owner,frame,preferred=this.side,landing=false,launch=false){
    const {fx,fz,sx,sz}=frame;
    for(const side of [preferred,-preferred]){
      for(const gap of [this.gap,this.gap+.42,Math.max(1.04,this.gap-.36),this.gap+1]){
        for(const lead of launch?[-.85,-1.5,.75]:landing?[-.52,-1.1,.65]:[-1.75,-2.6,.75]){
          const x=owner.x+fx*lead+sx*gap*side,z=owner.z+fz*lead+sz*gap*side;
          if(!this.hit(x,z)&&!this.hit(x+fx*.42,z+fz*.42))return {x,z,side};
        }
      }
    }
    return null;
  }
  dropCross(){
    this.cross=null;this.nextCross=this.age+4.4+5.4*this.random();
  }
  update(owner,dt){
    const moving=owner.mode==='run'&&owner.speed>.25,frame=axes(owner),{p,fx,fz,sx,sz}=frame;
    const ownerPace=owner.speed||0, running=owner.mode==='run';
    // Only an explicit scene reset (or equipping a pet) can spawn a new
    // position. A rider changing direction or leaving the piste cannot.
    if(!this.ready){
      const spot=this.openLane(owner,frame,1,false,true);
      this.side=spot?.side??1;
      this.x=spot?.x??(owner.x+sx*this.gap-.85*fx);
      this.z=spot?.z??(owner.z+sz*this.gap-.85*fz);
      this.heading=p;this.speed=0;this.age=0;this.ready=true;
      this.waiting=false;this.waitAge=0;this.waitCooldown=0;
    }
    if(this.attached)return this;
    this.age+=moving?dt:0;
    const separation=Math.hypot(this.x-owner.x,this.z-owner.z);
    const scout=this.behavior==='scout',close=this.behavior==='close',wide=this.behavior==='wide';
    const scoutCanWait=ownerPace<8.1;
    const scoutLead=mix(8.7,2.6,smooth(clamp((ownerPace-7.4)/3.2,0,1)));
    // Reserve the extra sprint speed for fast runs and recovery. At an easy
    // pace the scouting dog must still have room to brake before the rider.
    const formationPace=scout?mix(Math.min(8.6,this.pace),this.pace,
      smooth(clamp((ownerPace-7.0)/3.7,0,1))):this.pace;
    const ahead=(this.x-owner.x)*fx+(this.z-owner.z)*fz;
    const lateral=(this.x-owner.x)*sx+(this.z-owner.z)*sz;
    if(!this.recovering&&(ahead<-8.5||separation>13||this.stuck>.30)){
      this.recovering=true;this.waiting=false;this.waitCooldown=3;
      if(this.cross)this.dropCross();
    }
    const ownerYaw=Math.atan2(owner.x-this.x,this.z-owner.z);
    this.waitCooldown=Math.max(0,this.waitCooldown-dt);
    if(this.waiting){
      this.waitAge+=dt;
      const turned=Math.abs(wrap(p-this.waitStartBearing))>(scout?.78:1.13);
      if(!running||turned||(moving&&(scout?ahead<1.95||!scoutCanWait:
        ahead<.38||ownerPace>5.65||(this.waitAge>2.40&&ownerPace>1.0)))){
        this.waiting=false;this.waitCooldown=scout?4.2:2.85;
      }
    }else if(!this.recovering&&running&&this.waitCooldown===0&&(scout?
      scoutCanWait&&ahead>6.6:
      !close&&!wide&&ahead>.83&&ahead<4.7&&ownerPace<3.32)){
      this.waiting=true;this.waitAge=0;this.waitFacing=this.heading;this.waitStartBearing=p;
    }
    // At fast cruise the dog stays nearer rather than repeatedly sprinting
    // ahead, waiting and falling outside the rider's field of view.
    let lead=scout?(running&&moving&&this.waitCooldown===0?scoutLead:-.68):wide?-.88+.69*Math.sin(this.age*.36):
      close?.61+.53*Math.sin(this.age*.62):-.45+1.70*Math.sin(this.age*.34);
    let outside=this.side*(moving?this.gap+.21*Math.min(1,Math.abs(owner.edge||0)):this.gap-.12);
    const easy=moving&&ownerPace<2.36&&!owner.airborne&&Math.abs(owner.edge||0)<.34&&
      Math.abs(owner.pivotRate||0)<.38&&owner.onTrail!==false;
    if(close&&!this.recovering&&!this.cross&&easy&&this.age>this.nextCross&&separation<4){
      const farSide=-this.side*this.gap;
      const crossClear=[0,farSide,farSide*.55,this.side*this.gap].every(lane=>
        !this.hit(owner.x+fx*4.4+sx*lane,owner.z+fz*4.4+sz*lane));
      if(crossClear)this.cross={phase:'lead',from:this.side,age:0};
      else this.dropCross();
    }
    if(this.cross){
      const c=this.cross;c.age+=dt;
      if(c.phase==='lead'&&!easy||c.age>4.8||this.stuck>.35||owner.airborne||
        c.phase==='cross'&&ahead<2.9){
        if(lateral*c.from<0)this.side=-c.from;
        this.dropCross();
      }else if(c.phase==='cross'&&lateral*c.from<-.92){
        this.side=-c.from;this.dropCross();
      }else if(c.phase==='lead'&&ahead>3.95)c.phase='cross';
    }
    const crossing=this.cross?.phase==='cross';
    if(this.cross){
      lead=crossing?Math.max(4.35,ahead+.6):5.3;
      outside=(crossing?-this.cross.from:this.cross.from)*this.gap;
    }
    let tx=owner.x+fx*lead+sx*outside,tz=owner.z+fz*lead+sz*outside;
    if(this.hit(tx,tz)){
      tx=owner.x-fx*1.75+sx*outside*.78;tz=owner.z-fz*1.75+sz*outside*.78;
    }
    if(this.recovering||this.hit(tx,tz)){
      const spot=this.openLane(owner,frame);
      if(spot){
        tx=spot.x;tz=spot.z;
        if(this.recovering&&separation<this.gap+1.8&&ahead>-2.8&&lateral*spot.side>.88){
          this.recovering=false;this.side=spot.side;
        }
      }
    }
    const dx=tx-this.x,dz=tz-this.z,range=Math.hypot(dx,dz);
    if(dt>0&&(range>.034||this.waiting||scout&&this.speed>.09)){
      const bearing=Math.atan2(dx,-dz),forwardError=dx*fx+dz*fz,lateralError=dx*sx+dz*sz;
      // An aim behind the pet would cross the ±π seam and swing the whole
      // animal around. Outside the deliberate collie crossing keep one lane.
      const laneError=lateralError+(crossing?0:this.side*clamp((close?1.05:1.20)-lateral*this.side,0,.25)*1.7);
      const aim=Math.atan2(laneError,Math.max(crossing?.34:.72+ownerPace*.17,forwardError));
      // The scouting dog keeps travelling down its flank while the head
      // looks back. Turning the whole body inwards would sweep the ski line.
      const waitingDirection=scout?p+clamp((outside-lateral)*1.18,-.25,.25):
        this.waitFacing+clamp(wrap(ownerYaw-this.waitFacing),-.48,.48);
      let wanted=this.waiting?waitingDirection:moving||crossing?p+clamp(aim,crossing?-1.37:-.63,crossing?1.37:.63):bearing;
      // Follow an open corridor from the pet's actual position. Use the
      // world-space target when behind or after a sharp turn by the owner.
      if(this.recovering)wanted=bearing;
      const stride=clamp(this.speed*.21+.52,.66,2.65);
      let avoid=false,blocked=false;
      if(!this.clearStride(wanted,stride,frame,ahead,lateral)){
        avoid=true;let best=Infinity,route=null;
        for(const delta of detours){
          const yaw=wanted+delta,score=Math.abs(delta)+.43*Math.abs(wrap(yaw-this.heading));
          if(score<best&&this.clearStride(yaw,stride,frame,ahead,lateral)){route=yaw;best=score;}
        }
        if(route===null)blocked=true;else wanted=route;
      }
      const correction=1-Math.exp(-dt*(this.waiting?3.7:moving?6.2:5.3));
      const turnRate=this.waiting?2.3:crossing||avoid||this.recovering?3.9:moving?2.7:3.3;
      this.heading+=clamp(wrap(wanted-this.heading)*correction,-turnRate*dt,turnRate*dt);
      const progress=clamp(forwardError*2.0,-8,7.5),catchup=range>3.2?Math.min(2.4,range*.18):0;
      let target=this.waiting?(scout?1.58:0):crossing?clamp(ownerPace+1.35,2.25,3.85):
        this.recovering?Math.min(this.pace,ownerPace+range*1.8):
        clamp(moving?ownerPace+progress+catchup:range*2,0,moving?formationPace:3.0);
      if(avoid||this.recovering)target*=blocked?0:clamp(1.15*Math.cos(wrap(wanted-this.heading)),0,1);
      const response=mix(this.speed,target,1-Math.exp(-dt*(this.waiting?9.3:6.9)));
      let speed=scout?this.speed+clamp(response-this.speed,-4.65*dt,5.1*dt):response;
      if(this.waiting&&!scout&&speed<.055)speed=0;
      if(blocked||!this.clearStride(this.heading,speed*dt,frame,ahead,lateral)){
        if(range>.42&&!this.waiting)this.stuck+=dt;
        speed=0;
      }else{
        this.x+=Math.sin(this.heading)*speed*dt;this.z-=Math.cos(this.heading)*speed*dt;
        this.stuck=Math.max(0,this.stuck-2*dt);
      }
      this.speed=speed;
    }else if(dt>0)this.speed*=Math.exp(-dt*12);
    this.y=this.ground=this.data.height(this.x,this.z);
    this.distance=Math.hypot(this.x-owner.x,this.z-owner.z);
    const closeLook=close&&this.distance<5.6&&(ownerPace<.78||Math.sin(this.age*1.35+this.lookPhase)>.60||crossing);
    const casualLook=this.distance<3.1&&(ownerPace<.78||Math.sin(this.age*.73+1.6)>.935&&ownerPace<7.2);
    this.ownerGaze=this.waiting||casualLook||closeLook?
      wrap(Math.atan2(owner.x-this.x,this.z-owner.z)-this.heading):null;
    this.mode=this.speed>.3?'run':running?'summit':owner.mode;
    this.edge=clamp(wrap(this.heading-p)*.6,-1,1);
    this.travelHeading=this.heading;
    return this;
  }
  rideShoulder(owner,anchor,dt,shoulderYaw=null,mount=null){
    if(this.behavior!=='shoulder')return this;
    const frame=axes(owner),{p,fx,fz,sx,sz}=frame;
    const fast=owner.mode==='run'&&owner.speed>=catShoulderSpeed;
    const slow=owner.mode!=='run'||owner.speed<=catGroundSpeed;
    this.fastAge=fast?this.fastAge+dt:0;this.slowAge=slow?this.slowAge+dt:0;
    const grip=mount?.grip,poseHeading=shoulderYaw??wrap(p+this.side*.22);
    if(this.shoulderMode==='ground'){
      if(dt<=0||this.fastAge<.40||owner.airborne||this.distance>2.6)return this;
      this.shoulderMode='up';this.shoulderClock=0;this.waiting=false;
      this.climbing=!!grip&&mount.adult!==false; // Adults are too tall for one small hop.
      this.hop={dx:this.x-owner.x,dz:this.z-owner.z,dy:this.y-owner.y,heading:this.heading};
    }else if(this.shoulderMode==='perched'&&this.slowAge>.53&&!owner.airborne){
      const spot=this.openLane(owner,frame,this.side,true);
      if(spot&&spot.side===this.side){
        this.hop={side:(spot.x-owner.x)*sx+(spot.z-owner.z)*sz,lead:(spot.x-owner.x)*fx+(spot.z-owner.z)*fz};
        this.shoulderMode='down';this.shoulderClock=0;
      }
    }
    this.attached=true;
    this.shoulderClock+=dt;
    const phase=this.shoulderMode;
    const duration={up:this.climbing?.47:.51,grip:.18,climb:.52,settle:.23,down:.53}[phase];
    const fraction=duration?clamp(this.shoulderClock/duration,0,1):1,t=smooth(fraction);
    this.mountProgress=fraction;
    const transition=next=>{
      if(fraction===1){this.shoulderMode=next;this.shoulderClock=0;this.mountProgress=0;}
    };
    if(phase==='up'){
      const end=this.climbing&&grip?grip:anchor;
      this.x=mix(owner.x+this.hop.dx,end.x,t);this.z=mix(owner.z+this.hop.dz,end.z,t);
      this.y=mix(owner.y+this.hop.dy,end.y,t)+.14*Math.sin(fraction*Math.PI)**2;
      this.heading=this.hop.heading+wrap(poseHeading-this.hop.heading)*t;
      this.perch=t;
      transition(this.climbing?'grip':'settle');
    }else if(phase==='grip'&&grip){
      this.x=grip.x;this.y=grip.y;this.z=grip.z;this.heading=poseHeading;this.perch=1;
      transition('climb');
    }else if(phase==='climb'&&grip){
      this.x=mix(grip.x,anchor.x,t);this.z=mix(grip.z,anchor.z,t);
      this.y=mix(grip.y,anchor.y,t)+.035*Math.sin(Math.PI*fraction)**2;
      this.heading=poseHeading;this.perch=1;
      transition('settle');
    }else if(phase==='down'){
      const h=this.hop;
      const x=owner.x+sx*h.side+fx*h.lead,z=owner.z+sz*h.side+fz*h.lead;
      if(this.hit(x,z)){
        this.shoulderMode='up';this.shoulderClock=0;this.climbing=false;
        this.hop={dx:this.x-owner.x,dz:this.z-owner.z,dy:this.y-owner.y,heading:this.heading};
        return this;
      }
      this.x=mix(anchor.x,x,t);this.z=mix(anchor.z,z,t);
      this.y=mix(anchor.y,this.data.height(x,z),t)+.13*Math.sin(fraction*Math.PI)**2;
      this.heading=poseHeading+wrap(p-poseHeading)*t;this.perch=1-t;
      if(fraction===1){
        this.shoulderMode='ground';this.attached=false;this.fastAge=0;
        this.speed=Math.min(this.pace,owner.speed||0);
      }
    }else{
      this.x=anchor.x;this.y=anchor.y;this.z=anchor.z;this.heading=poseHeading;this.perch=1;
      if(phase==='settle')transition('perched');
    }
    if(this.attached){this.speed=0;this.edge=0;this.ownerGaze=null;this.mode='summit';}
    this.ground=this.data.height(this.x,this.z);
    this.travelHeading=this.heading;
    this.distance=Math.hypot(this.x-owner.x,this.z-owner.z);
    return this;
  }
}
