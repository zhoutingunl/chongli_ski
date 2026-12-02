// No WebGL or model is needed for a still portrait or a simple tap.
export const portraitPitch={initial:.16,min:0,max:.32};
const portraitYaws={rider:[.27,Math.PI+.27,Math.PI/2],pet:[.535,Math.PI-.44,Math.PI/2]};
const homeAngle={rider:0,pet:2};
const tau=2*Math.PI,slop=5;
const wrap=value=>(value%tau+tau)%tau;

export function defaultPortrait(kind){return {yaw:portraitYaws[kind][homeAngle[kind]],pitch:portraitPitch.initial};}
export function clampPortraitPitch(pitch){return Math.max(portraitPitch.min,Math.min(portraitPitch.max,pitch));}
export function orbitPortrait(view,dx,dy,span){
  const turn=3.45/Math.max(72,span);
  return {yaw:wrap(view.yaw-dx*turn),pitch:clampPortraitPitch(view.pitch+dy*turn*.32)};
}
export function fallbackPortraitAngle(yaw,kind){
  const angles=portraitYaws[kind];
  const distance=x=>Math.abs(Math.atan2(Math.sin(x-yaw),Math.cos(x-yaw)));
  return angles.reduce((best,x,i)=>distance(x)<distance(angles[best])?i:best,0);
}

const screenMotion=(dx,dy)=>[dx,dy];
function portraitMotion(card){
  const slot=card.querySelector('.portrait-render');
  if(!slot?.clientWidth||!slot.clientHeight)return screenMotion;
  // Sample the card's local axes in viewport space once per gesture. This
  // includes transforms on the surrounding sheet/container, not just the card.
  const step=16;
  const probes=[[0,0],[step,0],[0,step]].map(([x,y])=>{
    const el=document.createElement('span');
    el.style.cssText=`position:absolute;left:${x}px;top:${y}px;width:0;height:0;visibility:hidden;pointer-events:none`;
    return el;
  });
  slot.append(...probes);
  const [origin,x,y]=probes.map(el=>el.getBoundingClientRect());
  for(const el of probes)el.remove();
  const a=x.left-origin.left,b=x.top-origin.top,c=y.left-origin.left,d=y.top-origin.top;
  const det=a*d-b*c;
  if(!Number.isFinite(det)||Math.abs(det)<1e-6)return screenMotion;
  const scale=step/det;
  return (dx,dy)=>[(d*dx-c*dy)*scale,(a*dy-b*dx)*scale];
}

export function portraitControls(panel,{factory,specFor,fallback,error}){
  const views=new Map();
  let engine,gesture,requested,jobs=0,frame=0,pending=false,badGraphics=false;
  const get=spec=>{
    if(!views.has(spec.id))views.set(spec.id,{...defaultPortrait(spec.kind),key:null,canvas:null,moved:false});
    return views.get(spec.id);
  };
  function connect(card,view){
    const slot=card.querySelector('.portrait-render');
    if(slot&&!slot.contains(view.canvas)){slot.textContent='';slot.appendChild(view.canvas);}
    card.dataset.portraitState='live';
  }
  function hydrate(){
    for(const card of panel.querySelectorAll('[data-preview]')){
      const spec=specFor(card),view=get(spec);
      if(view.key===spec.key&&view.canvas)connect(card,view);
      else if(badGraphics&&view.moved)fallback(card,fallbackPortraitAngle(view.yaw,spec.kind));
    }
  }
  function queue(card,spec,view){
    if(badGraphics){fallback(card,fallbackPortraitAngle(view.yaw,spec.kind));return;}
    requested={card,spec,view,job:jobs};
    if(!pending&&!frame)frame=requestAnimationFrame(flush);
  }
  async function flush(){
    frame=0;pending=true;
    const item=requested;requested=null;
    if(!item){pending=false;return;}
    const {card,spec,view,job}=item;
    const active=()=>job===jobs&&card.isConnected;
    try{
      if(!active())return;
      if(!engine){
        card.setAttribute('aria-busy','true');
        const fresh=await factory();
        if(!active()){fresh.dispose();return;}
        engine=fresh;
      }
      if(!view.canvas||view.key!==spec.key)card.setAttribute('aria-busy','true');
      if(!await engine.use(spec)||!active()||requested&&requested.view!==view)return;
      // CSS scales the snapshot inside the untransformed slot, so the
      // projection must use layout dimensions rather than its viewport AABB.
      const slot=card.querySelector('.portrait-render');
      if(!slot?.clientWidth||!slot.clientHeight)return;
      let canvas=view.canvas;
      if(view.key!==spec.key||!canvas){
        canvas=document.createElement('canvas');
        // A cached snapshot can outlive a responsive layout/rotation change.
        canvas.style.objectFit='contain';
      }
      if(!engine.draw(canvas,view,slot.clientWidth,slot.clientHeight))return;
      view.canvas=canvas;view.key=spec.key;
      connect(card,view);
    }catch(e){
      if(!active())return;
      const unavailable=!engine;
      if(unavailable)badGraphics=true;
      fallback(card,fallbackPortraitAngle(view.yaw,spec.kind));
      error?.(unavailable);
    }finally{
      card.removeAttribute('aria-busy');
      pending=false;
      if(requested&&!frame)frame=requestAnimationFrame(flush);
    }
  }
  function drag(view,dx,dy,span){
    Object.assign(view,orbitPortrait(view,dx,dy,span));view.moved=true;
  }
  panel.addEventListener('pointerdown',e=>{
    const card=e.target.closest('[data-preview]');
    if(!card||gesture||e.pointerType==='mouse'&&e.button!==0)return;
    const spec=specFor(card),view=get(spec);
    const span=card.querySelector('.portrait-render')?.clientWidth||card.clientWidth;
    gesture={card,spec,view,id:e.pointerId,x:e.clientX,y:e.clientY,span,motion:portraitMotion(card),dragging:false};
    try{card.setPointerCapture(e.pointerId);}catch{}
  });
  panel.addEventListener('pointermove',e=>{
    if(gesture?.id!==e.pointerId)return;
    const {card,spec,view,x,y,span,motion}=gesture;
    const [dx,dy]=motion(e.clientX-x,e.clientY-y);
    const distance=Math.hypot(dx,dy);
    if(!distance||!gesture.dragging&&distance<=slop)return;
    // Drop jitter and the first few pixels of travel, so a tap leaves the
    // artwork alone and a real drag starts rotating from the same pose.
    const fraction=gesture.dragging?1:1-slop/distance;
    gesture.x=e.clientX;gesture.y=e.clientY;gesture.dragging=true;
    drag(view,dx*fraction,dy*fraction,span);
    card.classList.add('portrait-dragging');
    queue(card,spec,view);
  });
  function end(e){
    if(gesture?.id!==e.pointerId)return;
    gesture.card.classList.remove('portrait-dragging');
    gesture=null;
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])panel.addEventListener(type,end);
  panel.addEventListener('keydown',e=>{
    const card=e.target.closest('[data-preview]');
    const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(!card||!dirs[e.key])return;
    e.preventDefault();e.stopPropagation();
    const spec=specFor(card),view=get(spec),[x,y]=dirs[e.key];
    drag(view,x*12,y*12,card.clientWidth);
    queue(card,spec,view);
  });
  function hide(){
    ++jobs;requested=null;
    if(frame)cancelAnimationFrame(frame);frame=0;
    if(gesture){gesture.card.classList.remove('portrait-dragging');gesture=null;}
    engine?.dispose();engine=null;
  }
  return {hydrate,hide};
}
