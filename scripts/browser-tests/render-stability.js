import * as THREE from 'three';
import {pistePoleMaterial} from '../../src/piste-pole-material.js';
import {createLandmark} from '../../src/resort.js';
import {landmarkPlacement} from '../../src/resort-placement.js';
import {prepareMountain} from '../../src/mountain.js';

export async function measureRenderStability(){
  const renderer=new THREE.WebGLRenderer({antialias:false,stencil:false});
  renderer.setPixelRatio(1);renderer.setSize(600,320);
  const gl=renderer.getContext(),size=new THREE.Vector2();
  if(gl.getContextAttributes().antialias||gl.getParameter(gl.SAMPLES))throw Error('Expected no canvas MSAA');
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(64,600/320,.09,55000);
  scene.add(new THREE.HemisphereLight(0xf7f4ed,0xccc4b5,1.7));
  const sun=new THREE.DirectionalLight(0xfff4e6,2.1);sun.position.set(60,100,50);scene.add(sun);
  const probeTarget=new THREE.WebGLRenderTarget(300,160);
  function pixels(x,y,w,h){
    const data=new Uint8Array(w*h*4),target=renderer.getRenderTarget();
    if(target)renderer.readRenderTargetPixels(target,x,y,w,h,data);
    else gl.readPixels(x,y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL readback failed');
    return data;
  }
  const focal=()=>renderer.getDrawingBufferSize(size).y*camera.projectionMatrix.elements[5]*.5;
  const poles={};
  const widths=(geometry,height,scale,minDiameter,maxDiameter,cases)=>{
    const baseline=new THREE.MeshLambertMaterial({color:0xb85430});
    const filter=pistePoleMaterial(0xb85430,minDiameter,maxDiameter);
    const pole=new THREE.InstancedMesh(geometry,baseline,1);
    pole.setMatrixAt(0,new THREE.Matrix4().makeScale(scale,height,scale));scene.add(pole);
    // Keep the same material while changing distance and switching to an
    // offscreen target, as happens after a change in rendering resolution.
    for(const [name,depth,target=null] of cases){
      renderer.setRenderTarget(target);
      const width=target?target.width:renderer.domElement.width;
      const h=target?target.height:renderer.domElement.height;
      const fr=h*camera.projectionMatrix.elements[5]*.5;
      poles[name]=[baseline,filter].map(material=>{
        pole.material=material;
        let min=Infinity,max=0;
        // One complete lateral pixel period (sample all alignments with the grid).
        for(let i=0;i<16;i++){
          camera.position.set(depth/fr*i/16,0,depth);
          renderer.render(scene,camera);
          const row=pixels(width/2-8,h/2,16,1);
          let covered=0;
          for(let p=0;p<row.length;p+=4)if(row[p]>10)covered++;
          min=Math.min(min,covered);max=Math.max(max,covered);
        }
        return [min,max];
      });
    }
    scene.remove(pole);pole.dispose();baseline.dispose();filter.dispose();
  };
  const pin=new THREE.CylinderGeometry(.5,.55,1,6),mast=new THREE.CylinderGeometry(.073,.107,1,5);
  widths(pin,1.74,.066,Math.cos(Math.PI/6),.58,[['close',3],['pin',54],['offscreen',38,probeTarget],['distanceCap',260]]);
  widths(mast,8.1,1,.073*(1+Math.cos(Math.PI/5)),.95,[['mast',90]]);
  pin.dispose();mast.dispose();probeTarget.dispose();renderer.setRenderTarget(null);

  // Use the real hotel geometry and materials. Test close windows, railings
  // and lobby from the front and side, as well as the distant ski-facing view.
  const data=prepareMountain(await (await fetch('/assets/geo/mountain.json')).json());
  const placement=landmarkPlacement(data.landmarks.find(l=>l.id==='genting-hall'),data.height);
  const manager=THREE.DefaultLoadingManager;
  const mapsLoaded=new Promise((resolve,reject)=>{
    manager.onLoad=resolve;
    manager.onError=url=>reject(Error(`Missing hotel texture: ${url}`));
  });
  const hotel=createLandmark('base','genting',placement);scene.add(hotel);
  await mapsLoaded;
  manager.onLoad=manager.onError=undefined;
  function facadeMotion(x,y,z,yaw,depth,w=116,h=18,pitch=0,vertical=false){
    const {x:width,y:height}=renderer.getDrawingBufferSize(size);
    // Translate by one pixel at the facade, without rotating the camera. The
    // midpoint of a smoothly filtered translation should stay between the
    // two end samples; high errors pick out flashing gaps and frame edges.
    const anchor=new THREE.Vector3(x,y,z),direction=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    camera.position.copy(anchor).addScaledVector(direction,depth);
    camera.lookAt(anchor);
    const origin=camera.position.clone(),motion=new THREE.Vector3(vertical?0:1,vertical?1:0,0).applyQuaternion(camera.quaternion),samples=[];
    for(const phase of [0,.5,1]){
      camera.position.copy(origin).addScaledVector(motion,phase*depth/focal());
      renderer.render(scene,camera);
      samples.push(pixels((width-w)/2,(height-h)/2,w,h));
    }
    let error=0,flash=0,min=255,max=0;
    for(let i=0;i<samples[0].length;i+=4){
      const diff=Math.abs(samples[1][i]-(samples[0][i]+samples[2][i])*.5);
      error+=diff;
      if(diff>36)flash++;
      min=Math.min(min,samples[1][i]);max=Math.max(max,samples[1][i]);
    }
    return {aliasError:error/(w*h),flash,contrast:max-min,triangles:renderer.info.render.triangles};
  }
  const facade={
    windows:facadeMotion(25,13,-1.21,0,42),
    railings:facadeMotion(25,11.76,.1,.17,42),
    lobby:facadeMotion(25,8.49,6.328,0,42),
    oblique:facadeMotion(25,13,-1.21,1.08,25),
    far:facadeMotion(25,20,0,0,190,106,24),
  };
  // A skier approaching from below also moves the nearly horizontal balcony
  // edges vertically on screen. The old horizontal-only check missed this.
  const balconyMotion={
    nearDeck:facadeMotion(25,14.39,.1,0,15,200,58,-.60,true),
    approach:facadeMotion(25,14.5,0,.22,32,350,120,-.36,true),
    grazing:facadeMotion(25,14.5,0,1.14,40,160,100,-.10,true),
    distance:facadeMotion(25,16,0,.15,130,120,44,-.06,true),
  };
  const motionLimits={nearDeck:[5.2,490],approach:[5,870],grazing:[5.8,640],distance:[12.5,500]};
  renderer.dispose();
  for(const [name,{aliasError,flash,contrast,triangles}] of Object.entries(balconyMotion)){
    const [errorLimit,flashLimit]=motionLimits[name];
    if(aliasError>=errorLimit||flash>=flashLimit||contrast<70||triangles!==facade.windows.triangles){
      throw Error(`Genting balcony motion ${name}: ${JSON.stringify(balconyMotion[name])}`);
    }
  }
  return {poles,hotel:facade,balconyMotion};
}
