import * as T from 'three';
import {createRider} from './rider.js';
import {createCompanion} from './companion-model.js';

// One small offscreen renderer serves the entire fitting rack. Each card
// keeps an ordinary 2D snapshot so inactive portraits consume no GPU work.
export function createPortraitRenderer(){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power',stencil:false});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.13;
  renderer.setClearColor(0x000000,0);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.018,30);
  const key=new T.DirectionalLight(0xffe3c8,2.45),rim=new T.DirectionalLight(0xc7deff,1.95);
  const ambient=new T.HemisphereLight(0xf6f5ff,0xa3b3c4,1.8);
  scene.add(ambient,key,rim);
  const centre=new T.Vector3(),size=new T.Vector3();
  let loaded,version=0,closed=false,lastW=0,lastH=0,frameSize=1;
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
    if(spec.kind==='pet')model.update({speed:0,heading:0},0,0);
    else for(let i=1;i<=5;i++)model.update({mode:'summit',speed:0,slope:0},1/60,i/60);
    model.group.updateMatrixWorld(true);
    const bounds=new T.Box3().setFromObject(model.group,true);
    bounds.getCenter(centre);bounds.getSize(size);
    frameSize=Math.max(.15,size.length());
    loaded={key:spec.key,model,kind:spec.kind};
    return true;
  }
  function draw(output,view,width,height){
    if(closed||!loaded)return false;
    const scale=Math.min(1.35,window.devicePixelRatio||1,280/Math.max(width,height));
    const w=Math.max(32,Math.round(width*scale)),h=Math.max(32,Math.round(height*scale));
    if(w!==lastW||h!==lastH){renderer.setSize(w,h,false);lastW=w;lastH=h;}
    if(output.width!==w)output.width=w;
    if(output.height!==h)output.height=h;
    const a=w/h,y=view.pitch,x=view.yaw,r=Math.max(1.3,4*frameSize);
    // The frame accounts for the skis or tail when seen broadside, rather
    // than cropping them as an orbit turns into a full profile.
    const wide=Math.abs(Math.cos(x))*size.x+Math.abs(Math.sin(x))*size.z;
    const depth=Math.abs(Math.sin(x))*size.x+Math.abs(Math.cos(x))*size.z;
    const tall=Math.abs(Math.cos(y))*size.y+Math.abs(Math.sin(y))*depth;
    const span=Math.max(size.y*.63,tall*.57,wide*.58/a);
    camera.left=-span*a;camera.right=span*a;
    camera.top=span;camera.bottom=-span;camera.updateProjectionMatrix();
    camera.position.copy(centre).addScaledVector(key.position.set(Math.sin(x)*Math.cos(y),Math.sin(y),Math.cos(x)*Math.cos(y)),r);
    camera.lookAt(centre);
    key.position.set(2.0+Math.sin(x)*2.7,3.9,Math.cos(x)*3.0);
    rim.position.set(-2.2-Math.sin(x)*2.8,2.4,-Math.cos(x)*3.2);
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
