// Injected by powder-field.py only. Drive the same simulation and measure
// against the terrain detail triangles that were drawn into the WebGL view.
function powderField(){
  window.powderProbe=true;
  if(frame)cancelAnimationFrame(frame);
  frame=0;
  const route=data.allRoutes.find(r=>r.id==='wanlong-gold');
  let opening=null;
  for(let along=90;along<=720;along+=15){
    const f=route.glideFrame(along),sin=Math.sin(f.angle),cos=Math.cos(f.angle);
    for(const offset of [-96,-72,-54,-40,40,54,72,96]){
      const x=f.x+cos*offset,z=f.z+sin*offset,near=data.index.near(x,z);
      if(near.distance<Math.max(24,(near.trail?.width||36)*.68)||data.obstacles.contact(x,z))continue;
      const snow=data.snowTerrain.sample(x,z,near),y=data.height(x,z);
      if(snow.kind!=='powder'||snow.depth<.28)continue;
      const slope=Math.atan2(data.height(x-sin*2,z+cos*2)-data.height(x+sin*2,z-cos*2),4)*180/Math.PI;
      const cross=Math.atan2(data.height(x-cos,z-sin)-data.height(x+cos,z+sin),2)*180/Math.PI;
      const score=Math.abs(slope-3)+.18*Math.abs(cross)+.002*Math.abs(along-180);
      if(!opening||score<opening.score)opening={x,z,y,angle:f.angle,depth:snow.depth,slope,along,score};
    }
  }
  if(!opening)throw Error('No low-speed powder opening found');
  const surfaceY=surface.detail.heightAt,point=new THREE.Vector3(),measurements=[];
  opts.quality='lite';opts.time='night';opts.assist=false;
  for(const [pace,edge] of [[0,0],[2.4,.10],[3.6,-.34]]){
    start(route);
    sim.traffic.populate=()=>{};sim.traffic.actors=[];
    sim.freeSnowfront=true;
    Object.assign(sim,{x:opening.x,z:opening.z,heading:opening.angle,travelHeading:opening.angle,
      guideHeading:opening.angle,along:opening.along,ground:opening.y,y:opening.y,speed:pace,edge,snowSink:0});
    sim.surface();
    for(let i=0;i<42;i++)sim.tick(1/90,{brake:!pace,steer:edge});
    snap=true;clock+=1;updateAvatar(1/60,sim);moveCamera(0,sim);refreshLOD();
    const decks=(opts.gear==='board'?['Snowboard']:['Left ski','Right ski']).map(name=>rider.group.getObjectByName(name));
    const byDeck=decks.map(deck=>{
      let shovel=-Infinity,tail=-Infinity,waist=Infinity;
      const parts=deck.children.filter(node=>node.isMesh);
      for(const mesh of parts){
        for(let i=0;i<mesh.geometry.attributes.position.count;i++){
          mesh.getVertexPosition(i,point);
          const z=point.z,x=point.x;
          mesh.localToWorld(point);
          const gap=point.y-surfaceY(point.x,point.z);
          if(z<-.62)shovel=Math.max(shovel,gap);
          if(z>.62)tail=Math.max(tail,gap);
          if(Math.abs(z)<.21&&Math.abs(x)<.018)waist=Math.min(waist,gap);
        }
      }
      return {shovel,tail,waist,frontBend:parts[0].morphTargetInfluences[2],rearBend:parts[0].morphTargetInfluences[3]};
    });
    measurements.push({speed:sim.speed*3.6,depth:sim.snowTerrain.depth,onTrail:sim.onTrail,sink:sim.snowSink,byDeck});
  }
  const cam=camera.clone(),a=sim.travelHeading,frontX=Math.sin(a),frontZ=-Math.cos(a);
  cam.position.set(sim.x-1.65*frontX+1.66*Math.cos(a),sim.y+1.10,
    sim.z-1.65*frontZ+1.66*Math.sin(a));
  cam.fov=46;cam.lookAt(sim.x,sim.y+.43,sim.z);cam.updateProjectionMatrix();
  const parts=decksForReadback().flatMap(deck=>deck.children.filter(node=>node.isMesh));
  const copy=document.createElement('canvas');
  copy.width=el.width;copy.height=el.height;
  const ctx=copy.getContext('2d',{willReadFrequently:true});
  const render=()=>{renderer.render(scene,cam);ctx.drawImage(el,0,0);return ctx.getImageData(0,0,copy.width,copy.height).data;};
  const visible=render(),snapshot=copy.toDataURL('image/png');
  for(const mesh of parts)mesh.visible=false;
  const hidden=render();
  for(const mesh of parts)mesh.visible=true;
  let changed=0;
  for(let i=0;i<visible.length;i+=4){
    if(Math.max(Math.abs(visible[i]-hidden[i]),Math.abs(visible[i+1]-hidden[i+1]),
      Math.abs(visible[i+2]-hidden[i+2]))>4)changed++;
  }
  return {measurements,opening,changed,snapshot};

  function decksForReadback(){
    return (opts.gear==='board'?['Snowboard']:['Left ski','Right ski']).map(name=>rider.group.getObjectByName(name));
  }
}
