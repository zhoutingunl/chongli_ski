import * as T from 'three';
import {Line2} from 'three/addons/lines/Line2.js';
import {LineGeometry} from 'three/addons/lines/LineGeometry.js';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {clamp} from './mountain.js';
import {mapDifficultyMatches,mapEventScope,mapLiftInk,mapLiftMarkers,mapPistes,mapResortPeaks,mapSelectionPaths,mapSkiedStyle,mapTapHandler,mapTrailColors,nearestMapPiste,placeMapLiftPins,sampleMapPath,skiedMapPiste} from './piste-map-data.js';
import {addSnowToys,buildSnowIsland} from './mountain-map-snow.js';
import {pointerPoint} from './pointer-space.js';

const selectedColor='#ed9d3f';
const lineHeight=.019;

function dispose(group){
  const geometries=new Set(),materials=new Set();
  group.traverse(object=>{
    if(object.geometry)geometries.add(object.geometry);
    if(object.material)materials.add(object.material);
    if(object.isInstancedMesh)object.dispose();
  });
  for(const geometry of geometries)geometry.dispose();
  for(const mat of materials)mat.dispose();
  group.removeFromParent();
}

function pathLines(worldPoints,layers){
  const g=new LineGeometry().setPositions(worldPoints.flatMap(p=>[p.x,p.y,p.z]));
  const group=new T.Group();
  for(const [color,linewidth,renderOrder] of layers){
    const m=new LineMaterial({color,linewidth,depthWrite:false});
    const line=new Line2(g,m);line.renderOrder=renderOrder;group.add(line);
  }
  return group;
}

export function createMountainMap(canvas,data,progress,options){
  const {onPick,onOpen,onHover,onBearing,onLandmarks,onFallback}=options;
  const taps=mapTapHandler(onPick,onOpen);
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power',stencil:false});
  renderer.setClearColor(0x000000,0);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.03,30);
  const key=new T.DirectionalLight('#ffffff',1.15);key.position.set(1,5,-4);
  const sky=new T.HemisphereLight('#f7fbff','#c1d6f4',2.18);
  scene.add(key,sky);
  const initialYaw=2.03,initialPitch=.92;
  // Keep the Genting stop unchanged. The Wanlong stop faces uphill from
  // Rainbow Dragon's runout, aligning the camera with its top-to-base bearing.
  const minYaw=1.07,maxYaw=3.97,minPitch=.42,maxPitch=1.26;
  const pistes=mapPistes(data),raycaster=new T.Raycaster(),ndc=new T.Vector2(),point=new T.Vector3();
  const controls=mapEventScope(canvas),{listen}=controls;
  const pointers=new Map();
  let width=0,height=0,dpr=0,raf=0,zoom=1,yaw=initialYaw,pitch=initialPitch;
  let island,pisteModels=[],visibleModels=[],landmarks=[],liftPins=[],liftLayer,projected=null,selection,position,hovered,overlay,hoverLine;
  let difficulty='all',closed=false,gestureMoved=false,observer,inkLayers,markKey,markDashes,selectedCore,selectedDash;

  function dashMaterial(){
    // dashScale converts distances along the mountain into approximate screen pixels.
    return new LineMaterial({color:mapSkiedStyle.dash,linewidth:1.25,dashed:true,dashSize:4,gapSize:4,depthWrite:false});
  }
  function lineBatch(models,color,linewidth,order,dashed=false){
    const positions=[];
    for(const {segments} of models)for(const n of segments)positions.push(n);
    const geometry=new LineSegmentsGeometry().setPositions(positions);
    const line=new LineSegments2(geometry,dashed?dashMaterial():new LineMaterial({color,linewidth,depthWrite:false}));
    if(dashed)line.computeLineDistances();
    line.renderOrder=order;return line;
  }
  function mountIsland(){
    island=buildSnowIsland(data,pistes);scene.add(island.group);
    pisteModels=pistes.map(({route,points})=>{
      const world=sampleMapPath(points,13).map(([x,z])=>island.point(x,z,lineHeight));
      const segments=world.slice(1).flatMap((p,i)=>[...world[i].toArray(),...p.toArray()]);
      return {route,world,segments};
    });
    visibleModels=pisteModels;
    landmarks=mapResortPeaks(data,pistes).map(p=>({id:p.id,world:island.point(p.x,p.z,.075)}));
    liftPins=mapLiftMarkers(data).map(p=>({id:p.id,world:island.point(p.x,p.z,.066)}));
    liftLayer=new T.Group();island.group.add(liftLayer);
    function addLift(lift){
      const ends=[lift.points[0],lift.points.at(-1)],wire=sampleMapPath(lift.points,27).map(([x,z])=>island.point(x,z,.047));
      const posts=new T.LineDashedMaterial({color:mapLiftInk,dashSize:.037,gapSize:.028,transparent:true,opacity:.80});
      const cable=new T.Line(new T.BufferGeometry().setFromPoints(wire),posts);cable.computeLineDistances();liftLayer.add(cable);
      const geometry=new T.CylinderGeometry(.019,.023,.08,8),material=new T.MeshStandardMaterial({color:'#8594b4'});
      for(const [x,z] of ends){
        const pin=new T.Mesh(geometry,material);pin.position.copy(island.point(x,z,.032));liftLayer.add(pin);
      }
    }
    for(const lift of data.lifts)addLift(lift);
    for(const link of data.liftTransfers||[]){
      const points=sampleMapPath(link.points,8).map(([x,z])=>island.point(x,z,.057));
      const path=new T.Line(new T.BufferGeometry().setFromPoints(points),
        new T.LineDashedMaterial({color:'#94601d',dashSize:.018,gapSize:.012,depthWrite:false}));
      path.computeLineDistances();path.renderOrder=2;liftLayer.add(path);
    }
    addSnowToys(island,data);
  }

  // Fit the cutout's actual silhouette, not the bounding cube, so it stays
  // fully in frame while rotating even on portrait phones.
  function placeCamera(){
    const direction=new T.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const up=new T.Vector3().crossVectors(direction,right);
    let loX=Infinity,hiX=-Infinity,loY=Infinity,hiY=-Infinity;
    for(const p of island.frame){
      const x=p.dot(right),y=p.dot(up);
      loX=Math.min(loX,x);hiX=Math.max(hiX,x);loY=Math.min(loY,y);hiY=Math.max(hiY,y);
    }
    const target=right.multiplyScalar((loX+hiX)/2).addScaledVector(up,(loY+hiY)/2);
    const aspect=width/height;
    const half=Math.max((hiY-loY)*.5/Math.max(.58,1-87/height),(hiX-loX)*.5/aspect/.91)/zoom;
    camera.left=-half*aspect;camera.right=half*aspect;camera.top=half;camera.bottom=-half;
    camera.position.copy(target).addScaledVector(direction,12);
    camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    // Project geographic north (negative Z); the badge turns with the map.
    onBearing?.(Math.atan2(Math.sin(yaw),Math.sin(pitch)*Math.cos(yaw))*180/Math.PI);
    projected=null;
  }

  let showSkied=true;
  function refreshMarks(){
    const marks=visibleModels.map(({route})=>showSkied&&skiedMapPiste(progress,route)),nextKey=marks.join(',');
    if(markKey!==nextKey){
      markKey=nextKey;
      if(inkLayers)dispose(inkLayers);
      inkLayers=new T.Group();island.group.add(inkLayers);markDashes=null;
      const batches=new Map(),skied=[];
      for(const [i,model] of visibleModels.entries()){
        if(marks[i]){skied.push(model);continue;}
        const grade=model.route.difficulty;
        if(!batches.has(grade))batches.set(grade,[]);
        batches.get(grade).push(model);
      }
      const unskied=[...batches.values()].flat();
      if(unskied.length)inkLayers.add(lineBatch(unskied,'#f2fcff',2.55,2));
      for(const [grade,models] of batches)inkLayers.add(lineBatch(models,mapTrailColors[grade]||'#82829c',1.65,3));
      if(skied.length){
        markDashes=lineBatch(skied,null,null,6,true);
        inkLayers.add(lineBatch(skied,mapSkiedStyle.edge,3.35,4),lineBatch(skied,mapSkiedStyle.line,2.45,5),markDashes);
      }
    }
    const dashScale=height/(camera.top-camera.bottom);
    if(markDashes)markDashes.material.dashScale=dashScale;
    if(selectedCore){
      const marked=showSkied&&skiedMapPiste(progress,selection);
      selectedCore.color.set(marked?mapSkiedStyle.line:'#fff0b7');
      selectedDash.visible=marked;selectedDash.material.dashScale=dashScale;
    }
  }

  function draw(){
    if(closed||raf)return;
    raf=requestAnimationFrame(()=>{raf=0;render();});
  }
  function render(){
    if(closed)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,pixelRatio=Math.min(devicePixelRatio||1,1.6);
    if(!w||!h)return;
    if(w!==width||h!==height||pixelRatio!==dpr){
      width=w;height=h;dpr=pixelRatio;renderer.setPixelRatio(dpr);renderer.setSize(w,h,false);
    }
    placeCamera();refreshMarks();renderer.render(scene,camera);
    if(onLandmarks){
      const peaks=landmarks.map(({id,world})=>{
        const {x,y,z}=projectPoint(world);
        const topClearance=x<120?88:x<147?47:x>width-54?62:24;
        const visible=x>34&&x<width-34&&y>topClearance&&y<height-36&&unobstructed(x,y,z);
        return {id,x,y,visible,offset:0};
      });
      const [a,b]=peaks;
      if(a?.visible&&b?.visible&&Math.abs(a.x-b.x)<70&&Math.abs(a.y-b.y)<23){
        (a.x<b.x?a:b).offset=-34;(a.x<b.x?b:a).offset=34;
      }
      const lifts=liftLayer.visible?placeMapLiftPins(liftPins.map(({id,world})=>({id,...projectPoint(world)})),peaks,width,height,unobstructed):
        liftPins.map(({id})=>({id,visible:false}));
      onLandmarks([...peaks,...lifts]);
    }
  }
  function projectPoint(p){
    point.copy(p).project(camera);
    return {x:(point.x+1)*width/2,y:(1-point.y)*height/2,z:point.z};
  }
  function project(x,z){
    if(!width||!height||raf)render();
    return projectPoint(island.point(x,z,lineHeight));
  }
  function unobstructed(x,y,depth){
    ndc.set(2*x/width-1,1-2*y/height);
    raycaster.setFromCamera(ndc,camera);
    const hit=raycaster.intersectObjects(island.terrain,false)[0];
    return !hit||depth<=projectPoint(hit.point).z+.004;
  }
  function hitTest(x,y,pointerType='mouse'){
    if(!width||!height||!projected&&raf)render();
    if(!width||!height)return null;
    projected ||=visibleModels.map(({route,world})=>({route,points:world.map(projectPoint)}));
    return nearestMapPiste(projected,x,y,pointerType==='touch'?16:9,({x,y,depth})=>unobstructed(x,y,depth));
  }

  function addPin(group,p,color,radius){
    const g=new T.SphereGeometry(radius,14,9),m=new T.MeshStandardMaterial({color,roughness:.53});
    const pin=new T.Mesh(g,m);pin.position.copy(p);group.add(pin);
  }
  function paintSelection(){
    if(overlay)dispose(overlay);
    overlay=new T.Group();selectedCore=selectedDash=null;island.group.add(overlay);
    const paths=mapSelectionPaths(selection,difficulty);
    if(paths){
      const points=p=>sampleMapPath(p).map(([x,z])=>island.point(x,z,lineHeight+.012));
      if(paths.connection){
        const m=new LineMaterial({color:'#aa7753',linewidth:1.45,dashed:true,dashSize:.044,gapSize:.044,depthWrite:false});
        const g=new LineGeometry().setPositions(points(paths.connection).flatMap(p=>[p.x,p.y,p.z]));
        const line=new Line2(g,m);line.computeLineDistances();line.renderOrder=1;overlay.add(line);
      }
      const main=points(paths.main);
      const stripe=pathLines(main,[[selectedColor,4.65,7],['#fff0b7',2.35,8]]);
      selectedCore=stripe.children[1].material;
      selectedDash=new Line2(stripe.children[0].geometry,dashMaterial());
      selectedDash.computeLineDistances();selectedDash.renderOrder=9;stripe.add(selectedDash);overlay.add(stripe);
      addPin(overlay,main[0],selectedColor,.038);
      addPin(overlay,main.at(-1),'#fff0b7',.028);
    }
    if(position&&island.inside(position.x,position.z)){
      addPin(overlay,island.point(position.x,position.z,.056),'#2b6585',.057);
      addPin(overlay,island.point(position.x,position.z,.111),'#f7ffff',.030);
    }
  }
  function setHover(route){
    if(route===hovered)return;
    hovered=route;
    if(hoverLine){dispose(hoverLine);hoverLine=null;}
    const model=route&&pisteModels.find(p=>p.route===route);
    if(model){hoverLine=pathLines(model.world,[['#fff0b7',4.1,1]]);island.group.add(hoverLine);}
    canvas.classList.toggle('map-has-hit',!!route);onHover?.(route);draw();
  }
  function select(route,current,grade=difficulty,marks=showSkied){
    showSkied=marks;
    if(difficulty!==grade){
      difficulty=grade;markKey=null;visibleModels=pisteModels.filter(({route})=>mapDifficultyMatches(route,grade));
      projected=null;taps.reset();
    }
    selection=route;position=current;setHover(null);
    paintSelection();draw();
  }
  function reset(){taps.reset();yaw=initialYaw;pitch=initialPitch;zoom=1;projected=null;setHover(null);draw();}
  function showLifts(on){liftLayer.visible=on;draw();}
  function changeZoom(factor){taps.reset();zoom=clamp(zoom*factor,.75,4.5);projected=null;setHover(null);draw();}
  function orbit(dx,dy){
    taps.reset();
    const nextYaw=clamp(yaw-dx*.009,minYaw,maxYaw),nextPitch=clamp(pitch+dy*.006,minPitch,maxPitch);
    if(nextYaw===yaw&&nextPitch===pitch)return;
    yaw=nextYaw;pitch=nextPitch;projected=null;draw();
  }
  function find(e){
    return hitTest(...pointerPoint(e,canvas),e.pointerType);
  }

  listen('pointerdown',e=>{
    if(e.button!==0)return;
    if(!pointers.size)gestureMoved=false;else{gestureMoved=true;taps.reset();}
    const [x,y]=pointerPoint(e);
    pointers.set(e.pointerId,{x,y,startX:x,startY:y});
    canvas.setPointerCapture(e.pointerId);
  });
  listen('pointermove',e=>{
    if(!pointers.size){if(e.pointerType!=='touch')setHover(find(e));return;}
    const p=pointers.get(e.pointerId);if(!p)return;
    const [x,y]=pointerPoint(e);
    if(!gestureMoved&&Math.hypot(x-p.startX,y-p.startY)<5)return;
    gestureMoved=true;canvas.classList.add('map-dragging');setHover(null);
    if(pointers.size===2){
      const other=[...pointers.values()].find(q=>q!==p);
      changeZoom(Math.hypot(x-other.x,y-other.y)/Math.max(1,Math.hypot(p.x-other.x,p.y-other.y)));
    }else if(pointers.size===1)orbit(x-p.x,y-p.y);
    p.x=x;p.y=y;
  });
  const release=e=>{
    if(!pointers.delete(e.pointerId))return;
    if(!pointers.size)canvas.classList.remove('map-dragging');
  };
  listen('pointerup',e=>{
    const tap=pointers.has(e.pointerId)&&!gestureMoved;
    release(e);if(tap)taps.tap(find(e),e);
  });
  listen('pointercancel',e=>{taps.reset();release(e);});
  listen('lostpointercapture',release);
  listen('pointerleave',()=>setHover(null));
  listen('wheel',e=>{e.preventDefault();changeZoom(Math.exp(clamp(-e.deltaY*.0018,-.5,.5)));},{passive:false});
  listen('keydown',e=>{
    const turns={ArrowLeft:[-28,0],ArrowRight:[28,0],ArrowUp:[0,25],ArrowDown:[0,-25]};
    if(turns[e.key]){e.preventDefault();setHover(null);orbit(...turns[e.key]);}
    else if(e.key==='+'||e.key==='='||e.key==='-'){e.preventDefault();changeZoom(e.key==='-'?.8:1.25);}
    else if(e.key==='Home'){e.preventDefault();reset();}
  });
  listen('webglcontextlost',e=>{e.preventDefault();if(!closed)onFallback?.();});
  function destroy(){
    if(closed)return;
    closed=true;controls.clear();observer?.disconnect();cancelAnimationFrame(raf);pointers.clear();
    if(island)dispose(island.group);
    renderer.dispose();renderer.forceContextLoss();
  }
  try{
    mountIsland();observer=new ResizeObserver(draw);observer.observe(canvas);render();
  }catch(error){destroy();throw error;}
  return {draw,select,showLifts,changeZoom,reset,destroy,project,hitTest};
}
