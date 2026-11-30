import * as T from 'three';
import {loadCompanionAsset} from './companion-asset.js';
import {companionFor} from './pet-config.js';
import {bodyStride,gaitCadence,sampleGait} from './companion-gait.js';

const clamp=T.MathUtils.clamp,smooth=T.MathUtils.smoothstep;
const up=new T.Vector3(0,1,0);
const links={
  shiba:[
    [/^L_shoulder_jnt/,/^L_elbow_jnt/,/^L_wrist_jnt/,/^L_hand_jnt/,/^LF_toes_jnt/],
    [/^R_shoulder_jnt/,/^R_elbow_jnt/,/^R_wrist_jnt/,/^R_hand_jnt/,/^RF_toes_jnt/],
    [/^L_hip_jnt/,/^L_knee_jnt/,/^L_ankle_jnt/,/^L_foot_jnt/,/^LB_toes_jnt/],
    [/^R_hip_jnt/,/^R_knee_jnt/,/^R_ankle_jnt/,/^R_foot_jnt/,/^RB_toes_jnt/],
  ],
  bengal:[
    [/^Shoulder_L_/,/^Elbow_L_/,/^Wrist_L_/,/^Fingers1_L_/],
    [/^Shoulder_R_/,/^Elbow_R_/,/^Wrist_R_/,/^Fingers1_R_/],
    [/^Hip_L_/,/^Knee_L_/,/^Ankle_L_/,/^Toes1_L_/],
    [/^Hip_R_/,/^Knee_R_/,/^Ankle_R_/,/^Toes1_R_/],
  ],
};
const spines={
  bengal:[[/^Spine1_M_/,.57],[/^Spine2_M_/,.43],[/^Chest_M_/,-.47]],
  shiba:[[/^spine_1_jnt/,.56],[/^spine_2_jnt/,.44],[/^chest_jnt/,-.42]],
};
const across=new T.Vector3(1,0,0);
const catBack=new T.Vector3(0,0,1);
const hips={husky:/^Root_bone_/,collie:/^SKEL_ROOT_/};

export async function createCompanion(id,heightAt){
  const spec=companionFor(id);
  if(!spec)throw Error('Unknown snow companion');
  const {scene:model,animations}=await loadCompanionAsset(id);
  const group=new T.Group(),suspension=new T.Group(),orient=new T.Group();
  const drawn=[],nodes=[],materials=new Set(),textures=new Set(),geometries=new Set();
  model.traverse(o=>{
    nodes.push(o);
    if(!o.isMesh)return;
    drawn.push(o);
    o.frustumCulled=false;
    geometries.add(o.geometry);
    for(const mat of Array.isArray(o.material)?o.material:[o.material]){
      materials.add(mat);
      if(mat.isMeshStandardMaterial&&mat.map&&!mat.emissiveMap){
        mat.emissiveMap=mat.map;mat.emissive.setRGB(1,.965,.91);
        mat.emissiveIntensity=.21;
      }
      for(const v of Object.values(mat))if(v?.isTexture){textures.add(v);v.anisotropy=2;}
    }
    o.castShadow=false; // Dedicated snow contact shadow, no extra skinned pass.
    o.receiveShadow=false;
  });
  function dispose(){
    mixer.stopAllAction();mixer.uncacheRoot(model);
    group.removeFromParent();
    for(const g of geometries)g.dispose();
    for(const o of drawn)o.skeleton?.dispose();
    for(const m of materials)m.dispose();
    for(const t of textures){t.dispose();t.source?.data?.close?.();}
  }
  const find=pattern=>pattern&&nodes.find(o=>pattern.test(o.name));
  const mixer=new T.AnimationMixer(model);
  const actions=new Map(animations.map(a=>[a.name,mixer.clipAction(a).play()]));
  for(const [name,a] of actions)a.setEffectiveWeight(name==='idle'?1:0);
  mixer.update(0);
  const head=find(spec.head),tail=find(id==='husky'?/^Tail_01_/:spec.tail),hip=find(hips[id]);
  const scoutNeck=id==='husky'?find(/^neck_06$/):null;
  const paws=nodes.filter(o=>spec.feet.test(o.name));
  group.name='Companion · '+id;group.add(suspension);suspension.add(orient);orient.add(model);
  group.updateMatrixWorld(true);
  const world=(n)=>n.getWorldPosition(new T.Vector3());
  const rear=tail??(paws.length===4?paws.reduce((a,b)=>world(a).distanceToSquared(world(head))>world(b).distanceToSquared(world(head))?a:b):null);
  if(!drawn.length||!head||!rear||paws.length!==4){
    dispose();throw Error('Incomplete companion '+id+' '+[!!head,!!rear,paws.length]);
  }
  const forward=world(head).sub(world(rear));
  orient.rotation.y=Math.PI-Math.atan2(forward.x,forward.z);
  group.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(orient,true);
  const extent=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
  const scale=spec.height/extent.y;
  if(!Number.isFinite(scale)||scale<=0){dispose();throw Error('Invalid body size '+id);}
  orient.scale.setScalar(scale);
  orient.position.set(-center.x*scale,-bounds.min.y*scale+.008,-center.z*scale);
  const origin=orient.position.clone();
  group.updateMatrixWorld(true);
  const local=o=>group.worldToLocal(world(o));
  const initialHip=hip?local(hip):null;
  const collieRear=id==='collie'?['L','R'].map(side=>[
    find(new RegExp('^SKEL_'+side+'_Thigh_')),find(new RegExp('^SKEL_'+side+'_Toe0_'))
  ]):null;
  const neutralY=Math.min(...paws.map(o=>local(o).y));
  const sole=paws.map(p=>Math.max(spec.sole*.56,neutralY*.37+local(p).y*.63));
  const bodySpine=spines[spec.gait]?.map(([name,factor])=>[find(name),factor])??[];
  const legs=links[spec.gait]?.map((chain,i)=>{
    const bones=chain.map(find);
    if(bones.some(o=>!o))throw Error('Incomplete gait chains for '+id);
    const paw=bones.at(-1);
    return {bones,paw,rest:local(paw),index:i,sole:sole[paws.indexOf(paw)],
      anchor:new T.Vector3(),sample:{},anchored:false,planted:false};
  });
  const influenced=new Map();
  for(const o of [head,tail,scoutNeck,...bodySpine.map(([o])=>o),...(legs?.flatMap(l=>l.bones.slice(0,-1))??[])].filter(Boolean))influenced.set(o,o.quaternion.clone());
  const footfalls=[],footPositions=[],lastClear=[Infinity,Infinity,Infinity,Infinity],debounce=[0,0,0,0];
  const v=new T.Vector3(),w=new T.Vector3(),p=new T.Vector3(),target=new T.Vector3();
  const baseJoint=new T.Vector3(),endJoint=new T.Vector3(),midJoint=new T.Vector3();
  const pole=new T.Vector3(),boneLine=new T.Vector3(),toeDir=new T.Vector3();
  const gripDirection=new T.Vector3(),contactPoint=new T.Vector3();
  const mountAdjustment=new T.Vector3(),mountAxis=new T.Vector3(),mountRotation=new T.Quaternion();
  const mountStance=Array.from({length:4},()=>({base:new T.Vector3(),wrist:new T.Vector3(),min:0,max:0}));
  const pawErrors=[null,null,null,null];
  const r=new T.Quaternion(),parent=new T.Quaternion(),inverse=new T.Quaternion(),identity=new T.Quaternion();
  let phase=0,glance=0,speed=0,onGround=0,stepHeight=0,activeClip='idle';
  const effective=name=>actions.get(name);
  const duration=a=>a.getClip().duration;
  const torso={};
  const diff=(a,b)=>a.getWorldPosition(v).sub(b.getWorldPosition(p)).normalize();

  function turnAroundWorld(b,angle,direction=up){
    if(!b||!angle)return;
    // Around the vertical of the skier's terrain plane, not the arbitrary bone local axis.
    group.getWorldQuaternion(r);
    const axis=w.copy(direction).applyQuaternion(r);
    b.parent.getWorldQuaternion(inverse).invert();
    axis.applyQuaternion(inverse);
    b.quaternion.premultiply(r.setFromAxisAngle(axis,angle));
    b.updateWorldMatrix(true,true);
  }
  function solve(l,amount){
    const stride=l.sample;
    target.copy(l.rest);target.z+=stride.z;
    group.localToWorld(target);
    if(stride.planted&&(!l.planted||!l.anchored)){
      l.anchor.copy(target);l.anchored=true;
    }
    if(l.anchored){
      // Hold the supported paw against the snow while the body passes
      // above it. Blend off the contact near lift to prevent a pop.
      const rearRelease=id==='shiba'&&l.index>1?.70*smooth(speed,3.2,6.3):0;
      const lock=(stride.planted?.90*(1-smooth(stride.progress,.78-.33*rearRelease,1)):
        .26*(1-smooth(stride.progress,0,.16)))*smooth(amount,.15,.9)*(1-rearRelease);
      target.lerp(l.anchor,lock);
    }
    l.planted=stride.planted;
    target.y=heightAt(target.x,target.z)+l.sole+stride.y;
    solveTarget(l);
  }
  function aim(bone,child,point){
    diff(child,bone);
    w.copy(point).sub(p).normalize();
    if(v.dot(w)<.999995){
      r.setFromUnitVectors(v,w);bone.parent.getWorldQuaternion(parent);inverse.copy(parent).invert();
      bone.quaternion.premultiply(r.premultiply(inverse).multiply(parent));
      bone.updateWorldMatrix(true,false);
    }
  }
  function solveCat(l,direction){
    const [upper,middle,ankle,paw]=l.bones,front=l.index<2;
    upper.getWorldPosition(baseJoint);middle.getWorldPosition(midJoint);ankle.getWorldPosition(endJoint);paw.getWorldPosition(w);
    const lengthA=baseJoint.distanceTo(midJoint),lengthB=midJoint.distanceTo(endJoint),digits=w.distanceTo(endJoint);
    group.getWorldQuaternion(r);
    const curl=direction?0:l.sample.toeCurl||0;
    toeDir.set(0,-1,front?-.43+.76*curl:-.52+.23*curl).applyQuaternion(r);
    if(direction)toeDir.copy(direction);
    toeDir.normalize();
    // Solve to the wrist above the digits, not directly to the toe. A rearward
    // elbow pole and forward stifle pole preserve the real joint directions.
    endJoint.copy(target).addScaledVector(toeDir,-digits);
    boneLine.subVectors(endJoint,baseJoint);
    const reach=boneLine.length(),limit=direction?2.50:front?2.17:2.40;
    if(reach<.00001)return;
    boneLine.divideScalar(reach);
    const min=Math.sqrt(lengthA**2+lengthB**2+2*lengthA*lengthB*Math.cos(limit));
    const d=clamp(reach,min,(lengthA+lengthB)*.997);
    endJoint.copy(baseJoint).addScaledVector(boneLine,d);
    pole.copy(catBack).multiplyScalar(front?1:-1).applyQuaternion(r);
    pole.addScaledVector(boneLine,-pole.dot(boneLine)).normalize();
    const along=(lengthA*lengthA-lengthB*lengthB+d*d)/(2*d);
    midJoint.copy(baseJoint).addScaledVector(boneLine,along)
      .addScaledVector(pole,Math.sqrt(Math.max(0,lengthA*lengthA-along*along)));
    aim(upper,middle,midJoint);
    aim(middle,ankle,endJoint);
    // Preserve the intended wrist attitude even when the target is out of reach.
    ankle.getWorldPosition(endJoint).addScaledVector(toeDir,digits);
    aim(ankle,paw,endJoint);
  }
  function solveShibaRear(l){
    const [hip,knee,hock,foot,paw]=l.bones;
    hip.getWorldPosition(baseJoint);knee.getWorldPosition(midJoint);hock.getWorldPosition(endJoint);
    foot.getWorldPosition(p);paw.getWorldPosition(w);
    const a=baseJoint.distanceTo(midJoint),b=midJoint.distanceTo(endJoint),shin=endJoint.distanceTo(p),digits=p.distanceTo(w);
    group.getWorldQuaternion(r);
    // A planted paw can lag behind the posed stride when the root moves
    // rapidly over the snow. Releasing that plant keeps the hock in range.
    mountAxis.set(0,0,1).applyQuaternion(r);
    const reachBack=boneLine.subVectors(target,baseJoint).dot(mountAxis);
    const limitBack=spec.height*T.MathUtils.lerp(.52,.335,smooth(speed,3.2,6.3));
    if(reachBack>limitBack)target.addScaledVector(mountAxis,limitBack-reachBack);
    // The hock leads a short rearward push, then flexes and brings the paw
    // back underneath the hip. Toe and hock are resolved separately.
    const swing=l.sample.planted?0:Math.sin(Math.PI*l.sample.progress)**2;
    toeDir.set(0,-.32,-1).applyQuaternion(r).normalize();
    const lower=pole.set(0,-1,-.22-.53*swing).applyQuaternion(r).normalize();
    contactPoint.copy(target).addScaledVector(toeDir,-digits);
    endJoint.copy(contactPoint).addScaledVector(lower,-shin);
    boneLine.subVectors(endJoint,baseJoint);
    const reach=boneLine.length();
    if(reach<.00001)return;
    boneLine.divideScalar(reach);
    const d=clamp(reach,Math.sqrt(a*a+b*b+2*a*b*Math.cos(2.20)),(a+b)*.996),at=(a*a-b*b+d*d)/(2*d);
    endJoint.copy(baseJoint).addScaledVector(boneLine,d);
    pole.set(0,0,-1).applyQuaternion(r);pole.addScaledVector(boneLine,-pole.dot(boneLine)).normalize();
    midJoint.copy(baseJoint).addScaledVector(boneLine,at).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-at*at)));
    aim(hip,knee,midJoint);aim(knee,hock,endJoint);
    aim(hock,foot,contactPoint);aim(foot,paw,target);
  }
  function solveTarget(l,direction){
    if(id==='bengal'){solveCat(l,direction);return;}
    if(id==='shiba'&&l.index>1){solveShibaRear(l);return;}
    for(let iter=0;iter<3;iter++){
      for(let i=l.bones.length-2;i>=0;i--){
        const bone=l.bones[i];
        diff(l.paw,bone);
        w.copy(target).sub(p).normalize();
        if(v.dot(w)<.99998){
          r.setFromUnitVectors(v,w);bone.parent.getWorldQuaternion(parent);inverse.copy(parent).invert();
          r.premultiply(inverse).multiply(parent);
          // The imported joint's rest bend keeps elbow and hock orientation.
          r.slerp(identity,i===0?.04:.11);
          bone.quaternion.premultiply(r);
        }
      }
    }
  }
  function coatTarget(l,mount,out){
    return out.copy(mount.top[l.index]).addScaledVector(mount.normal,l.sole*.53);
  }
  function standOnCoat(mount,amount){
    // Find a body pose in the common reach of the four measured pads before
    // solving the legs. On a child the pads are closer together and the
    // pitch of the coat can otherwise leave both front wrists out of reach.
    gripDirection.copy(mount.normal).negate().addScaledVector(mount.course,.38).normalize();
    for(const l of legs){
      const [hip,knee,wrist,paw]=l.bones,c=mountStance[l.index];
      hip.getWorldPosition(c.base);knee.getWorldPosition(p);wrist.getWorldPosition(w);paw.getWorldPosition(v);
      const a=c.base.distanceTo(p),b=p.distanceTo(w),digits=w.distanceTo(v);
      coatTarget(l,mount,c.wrist).addScaledVector(gripDirection,-digits);
      c.max=(a+b)*.989;c.min=Math.sqrt(a*a+b*b+2*a*b*Math.cos(2.5))+.001;
    }
    mountAdjustment.set(0,0,0);
    for(let sweep=0;sweep<7;sweep++)for(const c of mountStance){
      mountAxis.subVectors(c.wrist,c.base).sub(mountAdjustment);
      const d=mountAxis.length(),fits=clamp(d,c.min,c.max);
      if(d>.000001)mountAdjustment.addScaledVector(mountAxis,.86*(d-fits)/d);
    }
    group.getWorldQuaternion(mountRotation).invert();
    suspension.position.add(mountAdjustment.clampLength(0,.085).multiplyScalar(amount).applyQuaternion(mountRotation));
    group.updateMatrixWorld(true);
  }
  function reset(){
    phase=glance=speed=onGround=stepHeight=0;footfalls.length=0;footPositions.length=0;
    lastClear.fill(Infinity);debounce.fill(0);
    if(legs)for(const l of legs){l.anchored=false;l.planted=false;}
  }

  function update(state,dt,clock,night=0,mount=null){
    for(const mat of materials)if(mat.emissiveMap===mat.map&&mat.map)mat.emissiveIntensity=.25*(1-.85*night);
    footfalls.length=0;pawErrors.fill(null);
    speed=T.MathUtils.lerp(speed,state.speed||0,dt>0?1-Math.exp(-dt*7.5):1);
    const amount=smooth(speed,.20,2.1);
    // Restore additive offsets before evaluating authored animation channels.
    for(const [bone,q] of influenced)bone.quaternion.copy(q);
    const longRun=effective('run'),walk=effective('walk'),trot=effective('trot');
    const toTrot=smooth(speed,1.1,3.7),toRun=smooth(speed,3.25,6.3);
    const weights=longRun?{idle:1-amount,walk:walk?amount*(1-toTrot):0,
      trot:trot?amount*toTrot*(1-toRun):0,
      run:walk&&trot?amount*toTrot*toRun:amount}:{idle:1};
    let maxWeight=-1;
    for(const [name,a] of actions){
      const weight=weights[name]??0;
      a.enabled=true;
      a.setEffectiveWeight(weight);
      // Keep the owner's traversal pace and paw beat independent.
      a.setEffectiveTimeScale(name==='idle'?1:clamp(duration(a)*(name==='run'?1.10+speed*.19:name==='trot'?1.17+speed*.17:.78+speed*.21),.48,2.1));
      if(weight>maxWeight){activeClip=name;maxWeight=weight;}
    }
    mixer.update(dt);
    for(const [bone,q] of influenced)q.copy(bone.quaternion);
    orient.position.copy(origin);suspension.position.set(0,0,0);suspension.rotation.x=0;
    group.updateMatrixWorld(true);
    if(hip){
      const at=local(hip);
      orient.position.x-=at.x-initialHip.x;
      orient.position.z-=at.z-initialHip.z;
    }
    group.updateMatrixWorld(true);
    if(state.attached&&legs&&mount){
      const p=state.mountProgress,stage=state.shoulderMode,hang=state.climbing;
      speed=0;onGround=0;stepHeight=0;activeClip=stage;
      footPositions.length=0;lastClear.fill(Infinity);
      // Crouch into the landing, then shift weight before standing on the seam.
      const landing=stage==='settle'?Math.sin(Math.PI*p):0;
      const pitch=stage==='grip'?.89:stage==='climb'?T.MathUtils.lerp(.89,.06,smooth(p,0,1)):
        stage==='up'?(hang?.89:.15)*state.perch:stage==='down'?-.22*Math.sin(Math.PI*p):.06;
      suspension.position.y=-spec.height*(.095+.07*landing)*state.perch;
      suspension.rotation.x=pitch;
      // At the shoulder, let the cat crouch into the measured coat surface
      // and shift its chest over the front paw pair instead of overhanging.
      const supported=stage==='perched'||stage==='settle'?1:stage==='climb'?smooth(p,.45,1):stage==='down'?1-smooth(p,0,.32):hang?0:smooth(p,.65,1);
      suspension.position.y-=.016*supported;
      suspension.position.z=-.037*supported;
      group.updateMatrixWorld(true);
      const seat=stage==='perched'||stage==='settle'?1:stage==='climb'?smooth(p,.81,1):
        stage==='down'?1-smooth(p,0,.26):stage==='up'&&!hang?smooth(p,.82,1):0;
      if(seat>0)standOnCoat(mount,seat);
      for(const l of legs){
        const i=l.index,front=i<2;
        l.anchored=l.planted=false;
        const tuck=state.perch;
        target.copy(l.rest);
        target.x*=1-.28*tuck;target.z*=1-.25*tuck;
        target.y+=spec.height*.12*(stage==='up'?.75:stage==='down'?1:.28);
        group.localToWorld(target);
        let top=1,weight=1,hop=0;
        if(stage==='up'){
          top=hang?0:1;
          weight=smooth(p,front?.55:.74,1)*(hang&&!front?.80:1);
        }else if(stage==='grip'){
          top=0;weight=front?1:T.MathUtils.lerp(.80,1,p);
        }else if(stage==='climb'){
          const from=front?.02+(i%2)*.13:.27+(i%2)*.14, to=front?from+.46:from+.57;
          top=smooth(p,from,to);hop=.033*Math.sin(top*Math.PI);
        }else if(stage==='down')weight=1-smooth(p,0,.36);
        contactPoint.copy(mount.sleeve[i]).lerp(mount.top[i],top).addScaledVector(mount.normal,(.004*(1-top)+l.sole*top*.53)+hop).addScaledVector(mount.outside,.64*hop);
        target.lerp(contactPoint,weight);
        gripDirection.copy(mount.normal).multiplyScalar(-.76-.24*top)
          .addScaledVector(mount.outside,-.65*(1-top)).addScaledVector(mount.course,.38*top).normalize();
        solveTarget(l,gripDirection);
        if(weight>.985)pawErrors[i]=l.paw.getWorldPosition(w).distanceTo(contactPoint);
      }
      turnAroundWorld(head,.07*Math.sin(clock*2.2));
      turnAroundWorld(tail,.21*Math.sin(clock*3.8));
      return;
    }
    if(legs){
      phase=(phase+dt*gaitCadence(speed))%1;
      bodyStride(phase,speed,spec.height,amount,spec.gait,torso);
      activeClip=amount<=.10?'idle':torso.run>.47?'rig-run':'rig-trot';
      if(amount>0){
        let support=0;
        for(const leg of legs){
          sampleGait(phase,speed,spec.height,amount,leg.sample,leg.index,spec.gait);
          support=Math.max(support,leg.sample.support);
        }
        // Let shoulders and hips compress over the supporting paws. Without
        // this the leg can be fully extended and still miss the snow.
        torso.lift=torso.lift*(1-.76*support)-support*amount*torso.run*spec.height*.145;
        suspension.position.y=torso.lift;
        suspension.rotation.x=torso.pitch;
        group.updateMatrixWorld(true);
        for(const [bone,weight] of bodySpine)turnAroundWorld(bone,torso.back*weight,across);
        turnAroundWorld(head,torso.neck,across);
        for(const leg of legs)solve(leg,amount);
      }else for(const leg of legs)leg.anchored=leg.planted=false;
      turnAroundWorld(tail,Math.sin(clock*3.6)*.12+Math.sin(clock*6.7-.85)*.035*amount);
    }
    const glanceLimit=spec.behavior==='scout'?1.23:spec.behavior==='close'?.87:.62;
    const wanted=state.ownerGaze==null?.045*Math.sin(clock*1.7):clamp(state.ownerGaze,-glanceLimit,glanceLimit);
    glance+=(wanted-glance)*(dt?1-Math.exp(-dt*(spec.behavior==='close'?6.4:5)):1);
    turnAroundWorld(scoutNeck,-glance*.27);
    turnAroundWorld(head,-glance*(scoutNeck?.73:1));
    let low=Infinity;
    if(!legs||amount<.05)for(let i=0;i<paws.length;i++){
      paws[i].getWorldPosition(w);
      low=Math.min(low,w.y-heightAt(w.x,w.z)-sole[i]);
    }
    // Correct only the model's contact, never the dog's world trajectory.
    let offset=Number.isFinite(low)?clamp(-low,-.16,.16)*(longRun?1-.44*smooth(speed,3,8):1):0;
    if(legs&&amount>=.05){
      let clearance=Infinity,support=0;
      for(const leg of legs)if(leg.planted&&leg.sample.support>.17){
        leg.paw.getWorldPosition(w);
        clearance=Math.min(clearance,w.y-heightAt(w.x,w.z)-leg.sole);
        support=Math.max(support,leg.sample.support);
      }
      if(Number.isFinite(clearance))offset=clamp(-clearance,-.048,.016)*support;
    }
    onGround+= (offset-onGround)*(dt?1-Math.exp(-dt*20):1);
    stepHeight=legs?torso.lift:0;
    suspension.position.y=onGround+stepHeight;
    group.updateMatrixWorld(true);
    for(let i=0;i<paws.length;i++){
      paws[i].getWorldPosition(w);
      const snow=heightAt(w.x,w.z),clear=w.y-snow-sole[i];
      debounce[i]=Math.max(0,debounce[i]-dt);
      footPositions[i]=[w.x,clear,w.z];
      const phaseContact=!legs||legs.some(l=>l.paw===paws[i]&&l.planted);
      if(dt&&speed>.6&&phaseContact&&clear<.031&&lastClear[i]>=.031&&!debounce[i]){
        footfalls.push({x:w.x,y:snow,z:w.z,heading:state.heading,side:group.worldToLocal(v.copy(w)).x>0?1:-1,speed,size:spec.height/.79});
        debounce[i]=.17;
      }
      lastClear[i]=clear;
    }
  }
  return {id,spec,group,dimensions:{isPet:true,width:extent.x*scale,length:extent.z*scale},
    footfalls,footPositions,pawErrors,update,reset,dispose,get clip(){return activeClip;},
    legMetrics(){
      return legs?.map(l=>{
        const [a,b,c]=l.bones.map(local), root=c.clone().sub(a).normalize();
        const bend=b.clone().sub(a);bend.addScaledVector(root,-bend.dot(root));
        return {behindHip:local(l.paw).z-a.z,forwardBend:bend.z,flex:Math.acos(clamp(b.clone().sub(a).normalize().dot(c.clone().sub(b).normalize()),-1,1))};
      })??collieRear?.filter(pair=>pair.every(Boolean)).map(([hip,paw])=>({behindHip:local(paw).z-local(hip).z}))??[];
    },
    stats:{meshes:drawn.length,bodies:drawn.map(o=>(o.geometry.index?.count??o.geometry.attributes.position.count)/3),bones:drawn[0].skeleton?.bones.length??0,
      textures:textures.size,height:spec.height,forward:forward.toArray(),size:extent.multiplyScalar(scale).toArray(),
      clips:Object.fromEntries([...actions].map(([name,a])=>[name,duration(a)]))}};
}
