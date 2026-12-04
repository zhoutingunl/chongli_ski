import {clamp,resortName} from './mountain.js';
import {resortBuildingPlaces} from './resort-buildings.js';
import {mapDifficultyMatches,mapEventScope,mapLiftInk,mapLiftMarkers,mapPistes,mapResortPeaks,mapSelectionPaths,mapSkiedStyle,mapTapHandler,mapTrailColors,nearestMapPiste,placeMapLiftPins,skiedMapPiste} from './piste-map-data.js';
import {pointerPoint} from './pointer-space.js';

import {label as translated,t} from './language.js';

function pisteBounds(data) {
  const pts=data.trails.flatMap(t=>t.points);
  return {minX:Math.min(...pts.map(p=>p[0]))-320,maxX:Math.max(...pts.map(p=>p[0]))+320,
          minZ:Math.min(...pts.map(p=>p[1]))-300,maxZ:Math.max(...pts.map(p=>p[1]))+300};
}
function contours(data,box,step=56) {
  const lines = [];
  for(let z=box.minZ-400;z<=box.maxZ+400;z+=step){
    for(let x=box.minX-400;x<=box.maxX+400;x+=step){
      const corners=[[x,z],[x+step,z],[x+step,z+step],[x,z+step]];
      const h=corners.map(p=>data.height(...p));
      for(let level=Math.ceil(Math.min(...h)/40)*40;level<=Math.max(...h);level+=40){
        const hits=[];
        for(let i=0;i<4;i++){
          const k=(i+1)%4;
          if((h[i]<level)===(h[k]<level))continue;
          const f=(level-h[i])/(h[k]-h[i]);
          hits.push([corners[i][0]+f*(corners[k][0]-corners[i][0]),corners[i][1]+f*(corners[k][1]-corners[i][1])]);
        }
        if(hits.length>=2)lines.push(hits);
      }
    }
  }
  return lines;
}

export class TrailMap {
  constructor(canvas,data,mini=false,progress=null,{onPick,onOpen,onHover,onLandmarks}={}) {
    this.el=canvas; this.ctx=canvas.getContext('2d'); this.data=data; this.mini=mini;this.progress=progress;
    this.pistes=mini?[]:mapPistes(data);this.difficulty='all';
    this.taps=mapTapHandler(onPick,onOpen);this.onHover=onHover;
    this.onLandmarks=onLandmarks;this.peaks=onLandmarks?mapResortPeaks(data,this.pistes):[];
    this.liftPins=onLandmarks?mapLiftMarkers(data):[];this.liftsVisible=true;
    this.controls=mapEventScope(canvas);
    this.box=pisteBounds(data);
    this.buildingPlaces=mini?[]:resortBuildingPlaces(data.buildings);
    this.lines=data.contourLines ||= contours(data,this.box);
    this.zoom=1; this.panX=0; this.panZ=0; this.points=new Map();
    if(!mini) this.enablePan();
    this.observer=new ResizeObserver(()=>this.draw()); this.observer.observe(canvas);
  }
  enablePan(){
    const el=this.el,positions=()=>[...this.points.values()],{listen}=this.controls;
    const find=e=>{
      if(!this.projected)return null;
      return nearestMapPiste(this.projected,...pointerPoint(e,el),e.pointerType==='touch'?16:9);
    };
    const hover=route=>{el.classList.toggle('map-has-hit',!!route);this.onHover?.(route);};
    listen('pointerdown',e=>{
      if(e.button!==0)return;
      this.moved=!!this.points.size;if(this.moved)this.taps.reset();el.setPointerCapture(e.pointerId);this.points.set(e.pointerId,pointerPoint(e));
    });
    listen('pointermove',e=>{
      const old=this.points.get(e.pointerId);
      if(!old){if(!this.points.size&&e.pointerType!=='touch')hover(find(e));return;}
      const [x,y]=pointerPoint(e);
      if(!this.moved&&Math.hypot(x-old[0],y-old[1])<5)return;
      this.moved=true;this.taps.reset();el.classList.add('map-dragging');hover(null);
      const before=positions(); this.points.set(e.pointerId,[x,y]);const after=positions();
      if(before.length===2){
        const distance=ps=>Math.hypot(ps[1][0]-ps[0][0],ps[1][1]-ps[0][1]);
        this.zoom=clamp(this.zoom*distance(after)/Math.max(1,distance(before)),0.85,4.5);
      }else if(before.length===1){
        this.panX+=(x-old[0])/this.scale;this.panZ+=(y-old[1])/this.scale;
      }
      this.draw();
    });
    function release(e){this.points.delete(e.pointerId);if(!this.points.size)el.classList.remove('map-dragging');}
    listen('pointerup',e=>{
      const tap=this.points.has(e.pointerId)&&!this.moved;
      release.call(this,e);if(tap)this.taps.tap(find(e),e);
    });
    listen('lostpointercapture',release.bind(this));
    listen('pointercancel',e=>{this.taps.reset();release.call(this,e);});
    listen('pointerleave',()=>hover(null));
    listen('wheel',e=>{e.preventDefault();hover(null);this.changeZoom(e.deltaY>0?0.85:1.18);},{passive:false});
    listen('keydown',e=>{
      const moves={ArrowLeft:[-28,0],ArrowRight:[28,0],ArrowUp:[0,-28],ArrowDown:[0,28]};
      if(moves[e.key]&&this.scale){e.preventDefault();hover(null);this.panX+=moves[e.key][0]/this.scale;this.panZ+=moves[e.key][1]/this.scale;this.draw();}
      else if(e.key==='+'||e.key==='='||e.key==='-'){e.preventDefault();hover(null);this.changeZoom(e.key==='-'?.8:1.25);}
      else if(e.key==='Home'){e.preventDefault();hover(null);this.reset();}
    });
  }
  destroy(){this.observer.disconnect();this.controls.clear();}
  showLifts(on){this.liftsVisible=on;this.draw();}
  changeZoom(factor){this.taps.reset();this.zoom=clamp(this.zoom*factor,0.85,4.5);this.draw();}
  reset(){this.taps.reset();this.zoom=1;this.panX=this.panZ=0;this.draw();}
  select(route,position,grade=this.difficulty,showSkied=this.showSkied??true){
    this.showSkied=showSkied;
    if(this.difficulty!==grade){
      this.difficulty=grade;this.taps.reset();this.projected=null;
      this.el.classList.remove('map-has-hit');this.onHover?.(null);
    }
    this.route=route;this.position=position;this.draw();
  }
  drawPistes(c,line){
    const visible=this.pistes.filter(({route})=>mapDifficultyMatches(route,this.difficulty));
    const unskied=[],skied=[];
    for(const piste of visible)(this.showSkied!==false&&skiedMapPiste(this.progress,piste.route)?skied:unskied).push(piste);
    const stroke=(pistes,color,width)=>{
      if(!pistes.length)return;
      c.strokeStyle=color;c.lineWidth=width;c.beginPath();for(const {points} of pistes)line(points);c.stroke();
    };
    const ticks=pistes=>{
      c.save();c.lineCap='butt';c.setLineDash([4,4]);stroke(pistes,mapSkiedStyle.dash,1.25);c.restore();
    };
    stroke(unskied,'#f2fcff',2.25);
    for(const piste of unskied)stroke([piste],mapTrailColors[piste.route.difficulty]||'#82829c',1.4);
    stroke(skied,mapSkiedStyle.edge,3.35);stroke(skied,mapSkiedStyle.line,2.45);ticks(skied);
    const paths=mapSelectionPaths(this.route,this.difficulty);
    if(paths){
      if(paths.connection){
        c.save();c.setLineDash([4,4]);stroke([{points:paths.connection}],'#aa7753',1.45);c.restore();
      }
      const chosen=[{points:paths.main}],marked=this.showSkied!==false&&skiedMapPiste(this.progress,this.route);
      stroke(chosen,'#ed9d3f',4.65);stroke(chosen,marked?mapSkiedStyle.line:'#fff0b7',2.35);
      if(marked)ticks(chosen);
    }
    return {visible,endpoints:paths?[paths.main[0],paths.main.at(-1)]:[]};
  }
  draw(){
    const {el,ctx:c,box:b,mini}=this;
    const w=el.clientWidth,h=el.clientHeight;
    if(!w||!h)return;
    const dpr=Math.min(devicePixelRatio||1,2);
    if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr);}
    c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
    const s=Math.min(w/(b.maxX-b.minX),h/(b.maxZ-b.minZ))*this.zoom*(mini?1.28:.94);
    this.scale=s;
    const cx=(b.minX+b.maxX)/2-this.panX,cz=(b.minZ+b.maxZ)/2-this.panZ;
    const px=x=>(x-cx)*s+w/2,pz=z=>(z-cz)*s+h/2;
    function line(points){c.moveTo(px(points[0][0]),pz(points[0][1]));for(let i=1;i<points.length;i++)c.lineTo(px(points[i][0]),pz(points[i][1]));}
    c.lineJoin='round';c.lineCap='round';
    c.strokeStyle=mini?'rgba(212,232,232,.17)':'rgba(174,198,195,.22)';c.lineWidth=mini?.64:.8;c.beginPath();
    for(const seg of this.lines) line(seg);c.stroke();
    let endpoints=[];
    if(mini){
      c.globalAlpha=.38;c.strokeStyle='#d5e1e3';c.lineWidth=.83;
      for(const trail of this.data.trails){c.beginPath();line(trail.points);c.stroke();}
      c.globalAlpha=1;
      if(this.route){
        c.strokeStyle='#f3ce8a';c.lineWidth=1.75;c.beginPath();line(this.route.points);c.stroke();
        endpoints=[this.route.points[0],this.route.points.at(-1)];
      }
      if(this.progress){
        c.strokeStyle='#85e2cf';c.lineWidth=1.4;c.beginPath();
        for(const trail of this.data.trails)for(const section of this.progress.sections.get(trail.id)||[]){
          if(this.progress.completed.has(section.key))line(trail.points.slice(section.start,section.end+1));
        }
        c.stroke();
      }
    }else{
      if(this.liftsVisible){
        c.strokeStyle=mapLiftInk;c.lineWidth=1;c.setLineDash([3,4]);c.beginPath();
        for(const l of this.data.lifts)line(l.points);c.stroke();c.setLineDash([]);
      }
      const pistes=this.drawPistes(c,line);
      this.projected=pistes.visible.map(({route,points})=>({route,points:points.map(([x,z])=>({x:px(x),y:pz(z)}))}));
      endpoints=pistes.endpoints;
      if(this.liftsVisible&&this.data.liftTransfers?.length){
        c.strokeStyle='#94601d';c.lineWidth=1.6;c.setLineDash([3,2]);c.beginPath();
        for(const link of this.data.liftTransfers)line(link.points);
        c.stroke();c.setLineDash([]);
      }
    }
    for(const [x,z] of endpoints){
      c.fillStyle='#ed9d3f';c.beginPath();c.arc(px(x),pz(z),mini?2.4:3.5,0,Math.PI*2);c.fill();
    }
    const occupied=[];
    // The overlay displays elevation badges; the canvas still labels resort facilities.
    if(this.onLandmarks){
      const peaks=this.peaks.map(({id,x,z})=>{
      const a=px(x),b=pz(z),visible=a>34&&a<w-34&&b>25&&b<h-36;
      if(visible)occupied.push([a-28,b-25,a+28,b+4]);
      return {id,x:a,y:b,visible,offset:0};
      });
      const lifts=this.liftsVisible?placeMapLiftPins(this.liftPins.map(({id,x,z})=>({id,x:px(x),y:pz(z)})),peaks,w,h):
        this.liftPins.map(({id})=>({id,visible:false}));
      this.onLandmarks([...peaks,...lifts]);
    }
    const points=this.data.landmarks.filter(l=>l.kind==='hall'||(!mini&&l.kind==='lodge'));
    for(const l of points){
      const x=px(l.x),z=pz(l.z),base=l.kind==='hall';
      if(!mini&&(x<0||x>w||z<0||z>h))continue;
      if(!base){c.strokeStyle='#f2e2b8';c.strokeRect(x-2.5,z-2.5,5,5);}
      const fontSize=mini?11:base?15:12;
      c.font=(base?'500 ':'')+fontSize+'px "PingFang SC","Microsoft YaHei",sans-serif';
      c.textAlign=l.resort==='genting'?'left':'right';c.textBaseline='middle';
      const label=base?translated(resortName(l.resort))+(mini?'':t('雪场',' resort')):translated(l.name);
      const tx=clamp(x+(l.resort==='genting'?9:-9),c.textAlign==='right'?c.measureText(label).width+4:4,c.textAlign==='left'?w-c.measureText(label).width-4:w-4);
      const ty=clamp(z+(base?-5:12),9,h-10);
      c.lineWidth=3;c.strokeStyle='rgba(23,38,42,.85)';c.strokeText(label,tx,ty);c.fillStyle=base?'#f5f6ee':'#dfceb1';c.fillText(label,tx,ty);
      const tw=c.measureText(label).width,left=c.textAlign==='right'?tx-tw:tx;
      occupied.push([left-3,ty-fontSize*.55,left+tw+3,ty+fontSize*.55]);
    }
    if(!mini){
      c.font='11px "PingFang SC","Microsoft YaHei",sans-serif';c.textBaseline='middle';
      for(const l of this.buildingPlaces){
        const x=px(l.x),z=pz(l.z);
        if(x<5||x>w-5||z<5||z>h-5)continue;
        c.fillStyle='#dbc69f';c.fillRect(x-2,z-2,4,4);
        const name=t(l.name,l.en),tw=c.measureText(name).width;
        const offsets=l.resort==='genting'?[[7,0],[7,-12],[-7,12]]:[[-7,0],[-7,12],[7,-12]];
        for(const [dx,dy] of offsets){
          const left=x+dx-(dx<0?tw:0),ty=z+dy,right=left+tw;
          if(left<3||right>w-3||ty<8||ty>h-8||occupied.some(([a,b,d,e])=>left<d+3&&right>a-3&&ty+6>b&&ty-6<e))continue;
          c.textAlign='left';c.lineWidth=3;c.strokeStyle='rgba(23,38,42,.86)';c.strokeText(name,left,ty);
          c.fillStyle='#e1ceb0';c.fillText(name,left,ty);occupied.push([left,ty-6,right,ty+6]);break;
        }
      }
    }
    if(this.position&&!mini){
      const x=px(this.position.x),y=pz(this.position.z);
      c.fillStyle='#ffffff';c.strokeStyle='#377b80';c.lineWidth=3;c.beginPath();c.arc(x,y,5.5,0,2*Math.PI);c.fill();c.stroke();
    }
  }
}
