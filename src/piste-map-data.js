import {clamp} from './mountain.js';

export const mapElevationScale=4;
export const mapRouteSide=route=>route.catalogResort||route.resort;
export const mapResortColors={wanlong:'#e8a796',genting:'#7fc5ce'};
export const mapTrailColors={easy:'#489e61',intermediate:'#478bc9',advanced:'#cb6959',expert:'#9065a3'};
export const mapSkiedStyle={edge:'#f4fcff',line:'#004c48',dash:'#d9fff0'};
export const mapLiftInk='#456080';
export const mapDifficultyMatches=(route,grade)=>grade instanceof Set?!grade.has(route.difficulty):grade==='all'||route.difficulty===grade;
export function skiedMapPiste(progress,route){
  const {ridden,total}=progress?.forRoute(route)||{};
  return total>0&&ridden===total;
}

function ownPiste(route){
  const start=route.primaryStartIndex??0,end=route.primaryEndIndex;
  return Number.isInteger(end)&&end>start?route.points.slice(start,end+1):null;
}

// Draw and pick each catalogue piste's own alignment. Shared runouts and
// multi-piste itineraries remain available from the directory without adding
// duplicate skiable lines to the model.
export function mapPistes(data){
  const pistes=[];
  for(const route of data.allRoutes){
    const points=ownPiste(route);
    if(points)pistes.push({route,points});
  }
  return pistes;
}

export function mapSelectionPaths(route,grade){
  if(!route||!mapDifficultyMatches(route,grade))return null;
  const own=ownPiste(route);
  // A connecting route may use pistes of other grades. Don't draw it when
  // the legend is filtering out those pistes.
  if(grade instanceof Set?grade.size>0:grade!=='all')return own?{main:own}:null;
  return {main:own||route.points,connection:own?.length<route.points.length?route.points:null};
}

// The displayed maximum is the highest mapped ski terrain for each resort,
// not a valley landmark or a height from the exaggerated display mesh.
export function mapResortPeaks(data,pistes=mapPistes(data)){
  const peaks=new Map();
  function compare(side,x,z){
    const elevation=data.height(x,z);
    if(elevation>(peaks.get(side)?.elevation??-Infinity))peaks.set(side,{id:side+'-peak',side,x,z,elevation});
  }
  for(const {route,points} of pistes){
    const side=mapRouteSide(route);
    for(const [x,z] of sampleMapPath(points,8))compare(side,x,z);
  }
  for(const {resort,x,z,kind} of data.landmarks)if(kind==='summit')compare(resort,x,z);
  return [...peaks.values()];
}

export function mapLiftMarkers(data){
  return data.lifts.flatMap(lift=>{
    const points=lift.points;
    if(points.length<2)return [];
    const lengths=points.slice(1).map((b,i)=>Math.hypot(b[0]-points[i][0],b[1]-points[i][1]));
    const length=lengths.reduce((a,b)=>a+b,0);
    if(!length)return [];
    let left=length*.5,i=0;
    while(left>lengths[i])left-=lengths[i++];
    const [a,b]=[points[i],points[i+1]],p=left/lengths[i];
    return [{id:'lift-'+lift.id,name:lift.name,x:a[0]+(b[0]-a[0])*p,z:a[1]+(b[1]-a[1])*p,length}];
  }).sort((a,b)=>b.length-a.length);
}

// Keep symbols apart at the initial fit. More lifts appear as the map zooms.
export function placeMapLiftPins(markers,peaks,width,height,isVisible=()=>true){
  const shown=[];
  return markers.map(mark=>{
    const {x,y,z}=mark;
    const top=x<140?73:x>width-55?49:19;
    const visible=x>=14&&x<=width-14&&y>=top&&y<=height-46&&
      !peaks.some(p=>p.visible&&Math.abs(x-p.x-p.offset)<32&&y>p.y-35&&y<p.y+13)&&
      !shown.some(p=>Math.hypot(x-p.x,y-p.y)<25)&&isVisible(x,y,z);
    if(visible)shown.push(mark);
    return {...mark,visible,offset:0};
  });
}

// Shared by both renderers. Dragging, pinching, a missed tap, or tapping a
// different line breaks the pair. Touch and mouse use the same affordance.
export function mapTapHandler(onPick,onOpen){
  let previous;
  function reset(){previous=null;}
  function tap(route,{clientX:x,clientY:y,pointerType:type,timeStamp:time}){
    if(!route){reset();return;}
    if(onOpen&&previous?.id===route.id&&previous.type===type&&time>=previous.time&&time-previous.time<=420&&
      Math.hypot(x-previous.x,y-previous.y)<=(type==='touch'?24:12)){
      reset();onOpen(route);return;
    }
    previous={id:route.id,x,y,type,time};onPick?.(route);
  }
  return {reset,tap};
}

// Older WebViews do not support AbortController or the listener signal option.
export function mapEventScope(target){
  const listeners=[];
  return {
    listen(type,handler,options){
      target.addEventListener(type,handler,options);
      listeners.push([type,handler,options]);
    },
    clear(){
      for(const [type,handler,options] of listeners)target.removeEventListener(type,handler,options);
      listeners.length=0;
    }
  };
}

export function mapTerrainPoints(data){
  return [...data.allRoutes.flatMap(route=>route.points),...data.lifts.flatMap(lift=>lift.points),
    ...data.landmarks.map(({x,z})=>[x,z])];
}

export function sampleMapPath(points,step=20){
  const sampled=[points[0]];
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[nx,nz]=points[i];
    const steps=Math.ceil(Math.hypot(nx-x,nz-z)/step);
    for(let j=1;j<steps;j++)sampled.push([x+(nx-x)*j/steps,z+(nz-z)*j/steps]);
    if(steps)sampled.push(points[i]);
  }
  return sampled;
}

// Find the closest projected segment of each piste. Callers can veto the
// hit if the rendered terrain occludes it. Iterate segments in screen space
// so narrow pistes remain tappable regardless of zoom and viewing angle.
export function nearestMapPiste(pistes,x,y,radius,visible=()=>true){
  const candidates=[];
  for(const {route,points} of pistes){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y;
      if(x<Math.min(a.x,b.x)-radius||x>Math.max(a.x,b.x)+radius||y<Math.min(a.y,b.y)-radius||y>Math.max(a.y,b.y)+radius)continue;
      const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
      const px=a.x+t*dx,py=a.y+t*dy,distance=(x-px)**2+(y-py)**2;
      if(distance>radius**2)continue;
      const depth=(a.z||0)+t*((b.z||0)-(a.z||0));
      candidates.push({route,x:px,y:py,distance,depth});
    }
  }
  candidates.sort((a,b)=>a.distance-b.distance||a.depth-b.depth);
  return candidates.find(visible)?.route||null;
}
