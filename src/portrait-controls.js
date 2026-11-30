// Pointer input, portrait state and artwork fallback. No WebGL or model is
// loaded until someone interacts with a portrait.
const tau=2*Math.PI,limit=1.35;
const range=(value,min,max)=>Math.max(min,Math.min(max,value));
const wrap=value=>(value%tau+tau)%tau;

export function orbitPortrait(view,dx,dy,span){
  const turn=3.45/Math.max(72,span);
  return {yaw:wrap(view.yaw-dx*turn),pitch:range(view.pitch+dy*turn,-limit,limit)};
}
export function fallbackPortraitAngle(yaw,kind){
  const angles=kind==='rider'?[.27,Math.PI+.27,Math.PI/2]:[.535,Math.PI-.44,Math.PI/2];
  const distance=x=>Math.abs(Math.atan2(Math.sin(x-yaw),Math.cos(x-yaw)));
  return angles.reduce((best,x,i)=>distance(x)<distance(angles[best])?i:best,0);
}

export function portraitControls(panel,{factory,specFor,fallback,error}){
  const views=new Map();
  let engine,gesture,requested,jobs=0,frame=0,pending=false,badGraphics=false;
  const get=spec=>{
    if(!views.has(spec.id))views.set(spec.id,{yaw:spec.kind==='rider'?.27:Math.PI/2,pitch:.18,key:null,canvas:null,moved:false});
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
      const box=card.querySelector('.portrait-render')?.getBoundingClientRect();
      if(!box?.width||!box.height)return;
      const canvas=view.key===spec.key&&view.canvas?view.canvas:document.createElement('canvas');
      if(!engine.draw(canvas,view,box.width,box.height))return;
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
    gesture={card,spec,view,id:e.pointerId,x:e.clientX,y:e.clientY,span:card.clientWidth};
    try{card.setPointerCapture(e.pointerId);}catch{}
    queue(card,spec,view);
  });
  panel.addEventListener('pointermove',e=>{
    if(gesture?.id!==e.pointerId)return;
    const {card,spec,view,x,y,span}=gesture;
    const dx=e.clientX-x,dy=e.clientY-y;
    if(!dx&&!dy)return;
    gesture.x=e.clientX;gesture.y=e.clientY;
    drag(view,dx,dy,span);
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
  function activate(card){
    const spec=specFor(card);
    queue(card,spec,get(spec));
  }
  function hide(){
    ++jobs;requested=null;
    if(frame)cancelAnimationFrame(frame);frame=0;
    if(gesture){gesture.card.classList.remove('portrait-dragging');gesture=null;}
    engine?.dispose();engine=null;
  }
  return {activate,hydrate,hide};
}
