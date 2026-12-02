// Injected into the live game only in the field test. Changes time, not art.
let benchTime=10000,recording=false,benchGround=false;
const capture=document.createElement('canvas'),cx=capture.getContext('2d');
let measurements=[];
window.companionField={
  id:()=>companion?.id??null,
  behavior:()=>({waiting:companionRun.waiting,shoulder:companionRun.shoulderMode,speed:companionRun.speed}),
  groundOnly(on){benchGround=on;},
  equip(gear,gender){
    remove(rider);opts.gear=gear;opts.gender=gender;
    rider=makeRider();sim.dimensions=rider.dimensions;snap=true;
  },
  start(view='follow',along=295,routeId='wanlong-gold',initialSpeed=4.6){
    window.companionFixture=true;
    if(frame)cancelAnimationFrame(frame);
    frame=0;helmet.reset();opts.view=view;
    start(data.allRoutes.find(r=>r.id===routeId));
    sim.traffic.populate=()=>{};sim.traffic.actors=[];
    const f=sim.route.glideFrame(along);
    sim.x=f.x;sim.z=f.z;sim.heading=sim.travelHeading=sim.guideHeading=f.angle;
    sim.speed=initialSpeed;
    sim.ground=sim.y=data.height(f.x,f.z);sim.joinLine(sim.route,along);sim.surface();
    snap=true;paused=false;benchGround=false;descentFrames.reset();fx.reset();pawSnow?.reset();
    companionRun.random=()=>.3;companionRun.reset();companion?.reset();rider.reset?.();
    prev=clock=0;benchTime=10000;measurements=[];
  },
  view(v){opts.view=v;resetLook();snap=true;moveCamera(0);},
  firstLook(yaw,pitch){
    resetLook();panLook(yaw,pitch);moveCamera(1/30,descentFrames.renderPose());
    const direction=camera.getWorldDirection(new THREE.Vector3());
    rider.group.updateMatrixWorld(true);
    const draw=[];rider.group.traverseVisible(part=>{if(part.isMesh)draw.push(part);});
    const center=new THREE.Raycaster(camera.position,direction).intersectObjects(draw,false)[0];
    return {
      pitch:Math.asin(direction.y),cameraYaw:Math.atan2(direction.x,-direction.z),selfAtCenter:center?.distance??null,
      seen:Object.fromEntries(['Shell jacket','Snow pants','Left jacket sleeve','Left trouser leg','Helmet and goggles','Detachable helmet']
        .map(name=>[name,rider.group.getObjectByName(name)?.visible]))
    };
  },
  chatScene(along=390){
    this.start('follow',along-5,'wanlong-piste-19',0);
    this.advance(3,false,'wait');
    const chat=sim.traffic.actors=[sim.traffic.make(sim.route,along-.35,.19,true,-1,'board'),
      sim.traffic.make(sim.route,along+.35,.19,true,1,'ski')];
    for(const guest of chat)guest.opacity=1;
    // Frame the pair so the rendered comparison includes both guests.
    const x=(chat[0].x+chat[1].x)/2,z=(chat[0].z+chat[1].z)/2,y=data.height(x,z);
    const heading=sim.travelHeading;
    camera.position.set(x+Math.sin(heading)*6.5,y+2.7,z-Math.cos(heading)*6.5);
    camera.lookAt(x,y+.54,z);camera.updateMatrixWorld();
    guests.draw(chat,camera.position);
    return chat.map(({gear,seated,chatting})=>({gear,seated,chatting}));
  },
  returnToPiste(along=335){
    this.start('follow',along,'wanlong-gold',19);
    const dt=1/30,pose=Object.create(sim),states=[];
    let previous=null;
    const step=(speed,onTrail)=>{
      const f=sim.route.glideFrame(along+=speed*dt),y=data.height(f.x,f.z);
      Object.assign(pose,{x:f.x,z:f.z,y,ground:y,heading:f.angle,travelHeading:f.angle,guideHeading:f.angle,along,speed,onTrail});
      clock+=dt;updateAvatar(dt,pose);moveCamera(dt,pose);
      const pos=companion.group.position;
      const delta=previous?Math.hypot(pos.x-previous[0],pos.z-previous[1]):0;
      previous=[pos.x,pos.z];
      states.push({distance:companionRun.distance,delta,drawn:companion.group.visible,shoulder:companionRun.shoulderMode});
    };
    while((!companionRun.ready||companionRun.distance<18)&&states.length<200)step(19,false);
    const transition=states.length;
    for(let i=0;i<360;i++)step(4,true);
    sim.x=pose.x;sim.z=pose.z;sim.y=pose.y;
    return {transition,pace:companion.spec.pace,dt,states};
  },
  advance(n,video=false,behavior='follow',hz=24){
    recording=video;const images=[],begin=performance.now();
    for(let i=0;i<n;i++){
      const requested=typeof behavior==='number';
      input.steer=0;const pace=requested?behavior:behavior==='repro'?7.05-4.05*Math.min(1,Math.max(0,(benchTime-12000)/4400)):behavior==='wait'?1.22:behavior==='pace20'?20.65/3.6:6.25;
      input.brake=behavior!=='cruise'&&sim.speed>pace;
      input.boost=requested&&sim.speed<pace-.19;
      if(benchGround)companionRun.fastAge=-1;
      loop(benchTime+=1000/hz);
      if(companion)measurements.push({
        speed:companionRun.speed,waiting:companionRun.waiting,gaze:companionRun.ownerGaze,
        clearance:companion.footPositions.map(p=>p[1]),clip:companion.clip,
        lane:companionRun.side,distance:companionRun.distance,
        heading:companionRun.heading,xyz:companion.group.position.toArray(),drawn:companion.group.visible,
        viewGround:camera.rotation.y,pose:sim.speed,
        shoulder:companionRun.shoulderMode,crossing:companionRun.cross?.phase??null,
        relativeY:companionRun.y-rider.group.position.y,
        ahead:(companionRun.x-sim.x)*Math.sin(sim.travelHeading)-(companionRun.z-sim.z)*Math.cos(sim.travelHeading),
        feet:companion.footfalls.length,onTrail:sim.onTrail,
        leg:companion.legMetrics(),hold:[...companion.pawErrors],supportMask:catMount.supportMask??0,mountProgress:companionRun.mountProgress,

      });
      if(video){
        capture.width=el.width;capture.height=el.height;
        cx.drawImage(el,0,0);images.push(capture.toDataURL('image/jpeg',.86).split(',')[1]);
      }
    }
    recording=false;input.boost=false;
    return {images,elapsed:performance.now()-begin};
  },
  tipsMetrics(){
    camera.updateMatrixWorld(true);rider.group.updateMatrixWorld(true);
    const meshes=[],branches=new Map();
    rider.group.traverseVisible(mesh=>{
      if(!mesh.isMesh)return;
      let node=mesh,role;
      while(node&&node!==rider.group){
        if(/trouser leg|Snow pants/.test(node.name))role='pants';
        else if(/boot/.test(node.name))role='boot';
        else if(!role&&/^(Snowboard|Left ski|Right ski)$/.test(node.name))role='deck';
        node=node.parent;
      }
      branches.set(mesh,role||'other');meshes.push(mesh);
      if(mesh.isSkinnedMesh)mesh.computeBoundingSphere();
    });
    const ray=new THREE.Raycaster(),ndc=new THREE.Vector2(),counts={pants:0,boot:0,deck:0,other:0,upper:0};
    for(let y=-.94;y<=.33;y+=.09)for(let x=-.92;x<=.94;x+=.085){
      ray.setFromCamera(ndc.set(x,y),camera);
      const hit=ray.intersectObjects(meshes,false)[0];
      if(!hit)continue;
      counts[branches.get(hit.object)]++;
      if(y>=-.22)counts.upper++;
    }
    return counts;
  },
  snapshot(){
    const p=descentFrames.renderPose();
    surface.locate?.(p.x,p.z);refreshLOD();
    renderer.render(scene,camera);
    const screenPoint=(o,h)=>new THREE.Vector3(o.position.x,o.position.y+h,o.position.z).project(camera).toArray();
    let riderTriangles=0,riderDraws=0;
    rider.group.traverse(o=>{if(o.isMesh){riderTriangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;riderDraws++;}});
    return {image:el.toDataURL('image/png').split(',')[1],data:{
      id:companion?.id,stats:companion?.stats,clip:companion?.clip,gear:sim.gear,human:!rider.dimensions.isPet,
      turtle:!!rider.group.getObjectByName('Green turtle seat cushion'),speed:sim.speed,
      petScreen:companion&&screenPoint(companion.group,companion.spec.height*.5),humanScreen:screenPoint(rider.group,.70),
      render:{triangles:renderer.info.render.triangles,draws:renderer.info.render.calls,canvas:[el.width,el.height]},
      riderTriangles,riderDraws,
      paws:pawSnow?.patches.count??0,
      measurements,
    }};
  },
};
