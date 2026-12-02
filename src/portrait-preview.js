import * as T from 'three';
import {createRider} from './rider.js';
import {createCompanion} from './companion-model.js';
import {clampPortraitPitch,defaultPortrait} from './portrait-controls.js';

// One small offscreen renderer serves the entire fitting rack. Each card
// keeps an ordinary 2D snapshot so inactive portraits consume no GPU work.
export function createPortraitRenderer(){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power',stencil:false});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.13;
  renderer.setClearColor(0x000000,0);
  const scene=new T.Scene(),riderCamera=new T.OrthographicCamera(-1,1,1,-1,.01,16);
  const petCamera=new T.PerspectiveCamera(28,1,.01,30);
  const key=new T.DirectionalLight(0xffe3c8,2.45),rim=new T.DirectionalLight(0xc7deff,2.15);
  scene.add(new T.HemisphereLight(0xf6f5ff,0xb1c0d1,1.8),key,rim);
  const centre=new T.Vector3();
  let loaded,version=0,closed=false,lastW=0,lastH=0;
  function clearModel(){
    if(loaded){loaded.model.dispose();loaded=null;}
    renderer.renderLists.dispose();
  }
  async function use(spec){
    if(closed)return false;
    if(loaded?.key===spec.key)return true;
    const generation=++version;
    clearModel();
    const model=spec.kind==='pet'?await createCompanion(spec.id,()=>0):createRider({gear:spec.gear,gender:spec.id,color:spec.color});
    if(closed||generation!==version){model.dispose();return false;}
    scene.add(model.group);
    // Use the atlas's neutral pose, target and framing (scripts/bake-wardrobe.py).
    // Neither a different angle nor newly visible skis/tail may trigger auto-fit.
    const pet=spec.kind==='pet';
    let distance,halfHeight;
    if(pet){
      model.update({speed:0,heading:0},0,0);
      distance=Math.max(...model.stats.size)*2.45+.08;
      centre.set(0,model.stats.size[1]*.46,.02);
    }else{
      for(let i=1;i<=6;i++)model.update({mode:'summit',speed:0,slope:0},1/60,i/60);
      const small=model.dimensions.isChild;
      distance=Math.hypot(.94,3.4-.025);
      halfHeight=(small?1.65:1.98)/2;
      centre.set(0,small?.66:.83,.025);
    }
    loaded={key:spec.key,model,pet,distance,halfHeight};
    return true;
  }
  function draw(output,view,width,height){
    if(closed||!loaded)return false;
    const scale=Math.min(1.35,window.devicePixelRatio||1,280/Math.max(width,height));
    const w=Math.max(32,Math.round(width*scale)),h=Math.max(32,Math.round(height*scale));
    if(w!==lastW||h!==lastH){renderer.setSize(w,h,false);lastW=w;lastH=h;}
    if(output.width!==w)output.width=w;
    if(output.height!==h)output.height=h;
    const {pet,distance,halfHeight}=loaded;
    const a=w/h,x=view.yaw,y=clampPortraitPitch(view.pitch);
    const camera=pet?petCamera:riderCamera;
    // Reproduce the poster's camera before rotating about its target. Use the
    // wider card for side views, but leave vertical scale and radius fixed.
    let radius,pitchOffset;
    if(pet){
      radius=Math.hypot(distance,.02,distance*.20);
      pitchOffset=Math.atan2(distance*.20,Math.hypot(distance,.02));
      camera.aspect=a;
    }else{
      radius=Math.hypot(distance,.62);
      pitchOffset=Math.atan2(.62,distance);
      camera.left=-halfHeight*a;camera.right=halfHeight*a;
      camera.top=halfHeight;camera.bottom=-halfHeight;
    }
    const home=defaultPortrait(pet?'pet':'rider');
    const yaw=x+(pet?Math.atan2(distance,-.02):Math.atan2(.94,3.4-.025))-home.yaw;
    const pitch=y+pitchOffset-home.pitch;
    const sx=Math.sin(yaw),cz=Math.cos(yaw),cp=Math.cos(pitch);
    camera.position.set(centre.x+radius*sx*cp,centre.y+radius*Math.sin(pitch),centre.z+radius*cz*cp);
    camera.lookAt(centre);
    camera.updateProjectionMatrix();
    if(pet){
      key.position.set(sx*3.4,4,cz*3.6);rim.position.set(-sx*3.4,2.4,-cz*3.3);
    }else{
      key.position.set(sx*distance*.38-2.2,3.8,cz*distance*.83+1.02);
      rim.position.set(2.7,2.3,-cz*distance*.70);
    }
    renderer.render(scene,camera);
    const ctx=output.getContext('2d');
    if(!ctx)return false;
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(renderer.domElement,0,0,w,h);
    return true;
  }
  function dispose(){
    if(closed)return;
    closed=true;++version;
    clearModel();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return {use,draw,dispose};
}
