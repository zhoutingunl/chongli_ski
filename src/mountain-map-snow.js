import * as T from 'three';
import {clamp,randomGenerator} from './mountain.js';
import {mapElevationScale,mapPistes,mapResortColors,mapRouteSide,mapTerrainPoints,sampleMapPath} from './piste-map-data.js';

const TAU=Math.PI*2, SLICES=120, RINGS=58, UNIT=.001;
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function convexHull(points){
  const sorted=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  function half(list){
    const outline=[];
    for(const p of list){
      while(outline.length>=2&&cross(outline.at(-2),outline.at(-1),p)<=0)outline.pop();
      outline.push(p);
    }
    return outline.slice(0,-1);
  }
  return half(sorted).concat(half(sorted.reverse()));
}
function distanceOutside(outline,x,z,closest){
  let nearest=Infinity,inside=true;
  for(let i=0;i<outline.length;i++){
    const [ax,az]=outline[i],[bx,bz]=outline[(i+1)%outline.length];
    const dx=bx-ax,dz=bz-az,px=x-ax,pz=z-az;
    if(dx*pz-dz*px<0)inside=false;
    const t=clamp((px*dx+pz*dz)/(dx*dx+dz*dz||1),0,1);
    const d2=(px-dx*t)**2+(pz-dz*t)**2;
    if(d2<nearest){
      nearest=d2;
      if(closest){closest.x=ax+dx*t;closest.z=az+dz*t;}
    }
  }
  return inside?0:Math.sqrt(nearest);
}
function skiFootprint(data,height){
  // Resample and deduplicate shared runouts. Lifts alone do not justify a peak
  // in the model: only slopes occupied by skiing protect the original relief.
  const byCell=new Map();
  function add(x,z){
    const key=Math.floor(x/24)+','+Math.floor(z/24);
    if(!byCell.has(key))byCell.set(key,{x,z,h:height(x,z)});
  }
  for(const {points} of data.allRoutes)for(const [x,z] of sampleMapPath(points,27))add(x,z);
  for(const {x,z,kind} of data.landmarks)if(kind==='summit'||kind==='hall')add(x,z);
  const samples=[...byCell.values()],radius2=400**2;
  return (x,z,out)=>{
    let best=Infinity,nearestHeight=0,weighted=0,weight=0;
    for(const s of samples){
      const d2=(x-s.x)**2+(z-s.z)**2;
      if(d2<best){best=d2;nearestHeight=s.h;}
      if(d2<radius2){
        const w=(1-d2/radius2)**2/(d2+42**2);
        weighted+=w*s.h;weight+=w;
      }
    }
    out.height=weight?weighted/weight:nearestHeight;
    return Math.sqrt(best);
  };
}
const vertex=(array,p)=>{array.push(p.x,p.y,p.z);};
function mesh(positions,indices,colors){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  return new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.94}));
}

function snowShadow(w,d,bottom){
  const g=new T.PlaneGeometry(w,d);g.rotateX(-Math.PI/2);
  const m=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{ink:{value:new T.Color('#436b91')}},
    vertexShader:`varying vec2 vUV;
      void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 vUV;uniform vec3 ink;
      void main(){float alpha=.23*(1.0-smoothstep(.15,.98,length(vUV*2.0-1.0)));
      gl_FragColor=vec4(ink,alpha);
      #include <colorspace_fragment>
      }`});
  const plane=new T.Mesh(g,m);plane.position.set(.1,bottom-.012,.12);return plane;
}

// Keep the shared ski mountain's DEM, not the surrounding ranges. Outside its
// route footprint, continue the flanks down to one flat ground level. The
// exaggerated relief is only used by the map, not by the ski simulation.
export function buildSnowIsland(data,pistes=mapPistes(data)){
  const paths=mapTerrainPoints(data),xCoords=paths.map(p=>p[0]),zCoords=paths.map(p=>p[1]);
  const west=Math.min(...xCoords),east=Math.max(...xCoords),north=Math.min(...zCoords),south=Math.max(...zCoords);
  const margin=680,wx=(east-west)/2+margin,wz=(south-north)/2+margin;
  const outline=convexHull(paths),cx=outline.reduce((sum,p)=>sum+p[0],0)/outline.length;
  const cz=outline.reduce((sum,p)=>sum+p[1],0)/outline.length;
  const rough=data.field?.height.bind(data.field)||data.height;
  const soft=(x,z)=>(rough(x,z)*4+rough(x-54,z)+rough(x+54,z)+rough(x,z-54)+rough(x,z+54))/8;
  // A rounded buffer around the shared network keeps the real ridge and both
  // ski faces while avoiding the flat corners of a rectangular DEM cutout.
  const rim=[];
  for(let i=0;i<SLICES;i++){
    const a=TAU*i/SLICES,x=Math.cos(a),z=Math.sin(a);
    let lo=0,hi=2*Math.hypot(wx,wz);
    const edge=margin+38*Math.sin(5*a+.4)+24*Math.cos(3*a);
    for(let scan=0;scan<16;scan++){
      const r=(lo+hi)/2;
      if(distanceOutside(outline,cx+x*r,cz+z*r)>edge)hi=r;else lo=r;
    }
    rim.push([x*lo,z*lo]);
  }
  const heights=new Float32Array(1+SLICES*RINGS);
  const id=(r,i)=>r>0?1+(r-1)*SLICES+i%SLICES:0;
  const datum=Math.min(...paths.map(([x,z])=>soft(x,z)))-8;
  const smooth=f=>{f=clamp(f,0,1);return f*f*(3-2*f);};
  const closest={x:0,z:0},foot={height:0},fromSkiFootprint=skiFootprint(data,soft);
  function relief(x,z){
    const outside=distanceOutside(outline,x,z,closest);
    if(outside>=margin-100)return 0;
    const fromSki=fromSkiFootprint(x,z,foot);
    const keep=1-smooth((fromSki-90)/390);
    if(!keep)return 0;
    const local=soft(x,z);
    const edge=outside?soft(closest.x,closest.z):local;
    const surveyed=local+(edge-local)*smooth(outside/110);
    // Between the ski corridors and the plain, cap the surface using nearby
    // piste elevations. This removes isolated DEM crests even inside the hull.
    const excess=Math.max(0,surveyed-foot.height-12);
    const trimmed=surveyed-excess*smooth((fromSki-48)/102);
    return Math.max(0,trimmed-datum)*Math.min(keep,1-smooth((outside-20)/(margin-120)));
  }
  heights[0]=relief(cx,cz);
  for(let r=1;r<=RINGS;r++)for(let i=0;i<SLICES;i++){
    const [x,z]=rim[i],s=r/RINGS;
    heights[id(r,i)]=r===RINGS?0:relief(cx+x*s,cz+z*s);
  }
  const yOf=h=>h*mapElevationScale*UNIT;
  const plain=new T.Color('#e9f2ff'),snow=new T.Color('#fcfdff'),color=new T.Color();
  const warm=new T.Color(mapResortColors.wanlong),cool=new T.Color(mapResortColors.genting),tint=new T.Color();
  // Colour the actual slopes around each resort's pistes, even where the
  // boundary bends around the ridge; the plain and the crest stay neutral.
  const zones={wanlong:[],genting:[]};
  for(const {route,points} of pistes){
    if(route.destination!==route.resort)continue;
    zones[mapRouteSide(route)]?.push(...sampleMapPath(points,90));
  }
  function distanceTo(samples,x,z){
    let best=Infinity;
    for(const [px,pz] of samples)best=Math.min(best,(x-px)**2+(z-pz)**2);
    return Math.sqrt(best);
  }
  const pos=[],colors=[],faces=[],frame=[];
  const put=(x,h,z)=>{
    const p=new T.Vector3(x*UNIT,yOf(h),z*UNIT);vertex(pos,p);
    const cover=smooth(h/100);
    color.copy(plain).lerp(snow,cover);
    if(cover&&zones.wanlong.length&&zones.genting.length){
      const a=distanceTo(zones.wanlong,x+cx,z+cz),b=distanceTo(zones.genting,x+cx,z+cz);
      const strength=(1-smooth((Math.min(a,b)-120)/260))*(.45+.55*smooth(Math.abs(a-b)/145));
      color.lerp(tint.copy(warm).lerp(cool,smooth(.5+(a-b)/220)),cover*strength*.54);
    }
    colors.push(...color.toArray());
    return p;
  };
  frame.push(put(0,heights[0],0));
  for(let r=1;r<=RINGS;r++)for(let i=0;i<SLICES;i++){
    const [x,z]=rim[i],s=r/RINGS,a=id(r-1,i),b=id(r,i),c=id(r-1,i+1),d=id(r,i+1);
    const p=put(x*s,heights[b],z*s);
    if((r%8===0||r===RINGS)&&i%4===0)frame.push(p);
    faces.push(a,d,b);if(r>1)faces.push(a,c,d);
  }
  const top=mesh(pos,faces,colors);
  const group=new T.Group();group.add(snowShadow(wx*2.65*UNIT,wz*2.65*UNIT,0),top);

  function radial(x,z){
    const a=Math.atan2(z,x),i=Math.floor((a+TAU)%TAU*SLICES/TAU)%SLICES;
    const b=rim[i],c=rim[(i+1)%SLICES],det=b[0]*c[1]-b[1]*c[0];
    const u=(x*c[1]-z*c[0])/det,v=(b[0]*z-b[1]*x)/det;
    return {i,u,v,r:u+v};
  }
  function point(x,z,lift=0){
    const p=radial(x-cx,z-cz),scale=Math.min(1,.999999/Math.max(p.r,.000001));
    // Interpolate the same triangle the GPU uses, so linework follows the snow
    // rather than popping through triangular ridges when viewed from the side.
    const r=p.r*scale*RINGS,k=Math.max(0,Math.floor(r)),t=r-k,v=Math.max(0,p.v*scale*RINGS);
    const {i}=p, a=heights[id(k,i)],b=heights[id(k+1,i)],d=heights[id(k+1,i+1)];
    const w=v/(k+1);
    const h=k===0||w<=t?a*(1-t)+b*(t-w)+d*w:
      a*(1-t-(v-(k+1)*t)/k)+heights[id(k,i+1)]*(v-(k+1)*t)/k+d*t;
    return new T.Vector3((x-cx)*UNIT,yOf(h)+lift,(z-cz)*UNIT);
  }
  return {group,terrain:[top],frame,point,cx,cz,wx,wz,inside:(x,z)=>radial(x-cx,z-cz).r<.955};
}

const colorMaterial=color=>new T.MeshStandardMaterial({color,roughness:.85});
export function addSnowToys(island,data){
  const {group,point,inside,cx,cz,wx,wz}=island;
  const random=randomGenerator(6628);
  const plants=[],groves=Array.from({length:152},()=>[cx+(random()*2-1)*wx,cz+(random()*2-1)*wz]);
  for(const [gx,gz] of groves)for(let i=0,n=2+random()*6;i<n;i++){
    const x=gx+(random()-.5)*300,z=gz+(random()-.5)*300;
    if(!inside(x,z)||data.index.near(x,z).distance<78||data.landmarks.some(p=>Math.hypot(p.x-x,p.z-z)<138))continue;
    if(plants.some(p=>Math.hypot(p.x-x,p.z-z)<45))continue;
    const p=point(x,z);if(p.y<.09)continue;
    plants.push({x,z,p,s:.061+random()*.074,angle:random()*TAU});
  }
  const dummy=new T.Object3D(),pineColors=['#77a997','#669d9b','#74b7aa','#92bdac'];
  function layer(geometry,y,mat,hues){
    const trees=new T.InstancedMesh(geometry,colorMaterial(mat),plants.length);
    for(const [i,{p,s,angle}] of plants.entries()){
      dummy.position.copy(p);dummy.position.y+=s*y;dummy.rotation.y=angle;dummy.scale.setScalar(s);dummy.updateMatrix();
      trees.setMatrixAt(i,dummy.matrix);
      if(hues)trees.setColorAt(i,new T.Color(hues[i%hues.length]));
    }
    group.add(trees);
  }
  layer(new T.CylinderGeometry(.10,.13,.35,6),.11,'#957c79');
  layer(new T.CylinderGeometry(.16,.55,.53,9),.38,'#ffffff',pineColors);
  layer(new T.CylinderGeometry(.10,.41,.52,9),.64,'#ffffff',pineColors);
  layer(new T.ConeGeometry(.33,.49,9),.86,'#edf9fb');
  layer(new T.SphereGeometry(.051,8,6),1.08,'#f4fcff');

  const houseBody=colorMaterial('#e5a288'),lodgeBody=colorMaterial('#e1ae80'),roof=colorMaterial('#8c6586'),snowRoof=colorMaterial('#f3faff');
  const glass=colorMaterial('#52798b'),wood=colorMaterial('#926e66'),box=new T.BoxGeometry(1,1,1);
  function block(g,mat,sx,sy,sz,x,y,z,rx=0){
    const m=new T.Mesh(box,mat);m.scale.set(sx,sy,sz);m.position.set(x,y,z);m.rotation.z=rx;g.add(m);
  }
  const places=data.landmarks.filter(p=>p.kind==='hall'||p.kind==='lodge');
  for(const p of places){
    const g=new T.Group(),big=p.kind==='hall',s=big?.215:.149;
    g.position.copy(point(p.x,p.z));g.rotation.y=p.resort==='genting'?-.32:.25;g.scale.setScalar(s);
    block(g,big?houseBody:lodgeBody,1.04,.66,.80,0,.27,0);
    for(const sign of [-1,1]){
      block(g,roof,.72,.12,.98,sign*.29,.69,0,-sign*.48);
      block(g,snowRoof,.72,.07,1,sign*.31,.76,0,-sign*.48);
      block(g,glass,.18,.23,.018,sign*.29,.34,.404);block(g,glass,.18,.23,.018,sign*.29,.34,-.404);
      block(g,glass,.017,.22,.22,sign*.525,.34,0);
    }
    block(g,wood,.17,.37,.025,0,.17,.41);block(g,wood,.14,.25,.17,.28,.9,-.20);
    block(g,snowRoof,.17,.06,.20,.28,1.045,-.20);
    group.add(g);
  }
  return places;
}
