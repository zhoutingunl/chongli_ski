import * as T from 'three';
import {surfaceNormal} from './edge-contact.js';

const {smoothstep}=T.MathUtils;
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);

function printMap(){
  const size=48,map=new Uint8Array(size*size*4);
  const pads=[[0,-.09,.24,.22],[-.23,.20,.101,.14],[-.077,.29,.097,.145],[.080,.29,.097,.146],[.231,.19,.102,.137]];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size-.5,w=(y+.5)/size-.5;
    let d=10;
    for(const [cx,cy,rx,ry] of pads)d=Math.min(d,Math.hypot((u-cx)/rx,(w-cy)/ry));
    const basin=1-smoothstep(d,.73,1.04),lip=smoothstep(d,.76,.99)*(1-smoothstep(d,1.02,1.18));
    const tone=96+139*lip+14*Math.sin(u*45+w*39)*Math.sin(w*67)*basin, i=4*(y*size+x);
    map[i]=tone*.80;map[i+1]=tone*.92;map[i+2]=tone;
    map[i+3]=Math.min(255,118*basin+53*lip);
  }
  const t=new T.DataTexture(map,size,size);t.colorSpace=T.SRGBColorSpace;
  t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}

export function makePawSnow(scene,data){
  const capacity=256,points=48,normal=v(0,1),up=v(0,1),q=new T.Quaternion(),yaw=new T.Quaternion();
  const object=new T.Object3D(),pool=[],mtx=new T.Matrix4();
  const patches=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:printMap(),transparent:true,depthWrite:false,polygonOffset:true,
      polygonOffsetFactor:-1,polygonOffsetUnits:-2}),capacity);
  patches.instanceMatrix.setUsage(T.DynamicDrawUsage);patches.frustumCulled=false;
  patches.name='Companion · individual paw impressions';patches.count=0;scene.add(patches);
  const powder=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshLambertMaterial({color:'#e8edf9'}),points);
  powder.instanceMatrix.setUsage(T.DynamicDrawUsage);powder.frustumCulled=false;powder.count=0;
  powder.name='Companion · paw-kick powder';scene.add(powder);
  let cursor=0,seed=53;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  function add(paw,softness){
    const {x,y,z,heading,side,speed,size=1}=paw;
    object.position.set(x,y+.006+softness*.007,z);
    surfaceNormal(data.height,object.position,normal,.12);
    q.setFromUnitVectors(up,normal);yaw.setFromAxisAngle(up,-heading+side*.10);
    object.quaternion.copy(q).multiply(yaw);object.scale.set((.125+softness*.03)*size,1,(.148+softness*.032)*size);
    object.updateMatrix();patches.setMatrixAt(cursor,object.matrix);
    patches.count=Math.min(capacity,patches.count+1);cursor=(cursor+1)%capacity;patches.instanceMatrix.needsUpdate=true;
    if(speed<1.1)return;
    const n=Math.min(points-pool.length,2+Math.floor(softness*4+speed*.16));
    for(let i=0;i<n;i++){
      const r=.006+random()*.012, tilt=heading+side*(.21+random()*.53),
        kick=(.24+random()*.65)*(1+speed*.17),tail=.20+random()*.11;
      pool.push({x:x+(random()-.5)*.078,y:y+r+.011,z:z+(random()-.5)*.096,
        vx:-Math.sin(tilt)*kick,vz:Math.cos(tilt)*kick,vy:.30+random()*(1.13+softness),life:tail,tail,r});
    }
  }
  function update(dt,light){
    let n=0;
    for(const p of pool){
      p.life-=dt;
      if(p.life<=0)continue;
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;p.vy-=8.7*dt;
      if(p.y<data.height(p.x,p.z))continue;
      const r=p.r*(.42+.58*Math.min(1,p.life/.15));
      mtx.makeScale(r,r*.70,r*1.16).setPosition(p.x,p.y,p.z);powder.setMatrixAt(n,mtx);pool[n++]=p;
    }
    pool.length=n;powder.count=n;if(n)powder.instanceMatrix.needsUpdate=true;
    patches.material.color.setRGB(1-.31*(light?.nightAmount||0),1-.22*(light?.nightAmount||0),1);
  }
  function reset(){cursor=patches.count=powder.count=pool.length=0;}
  return {add,update,reset,patches};
}

// Directional shadows are optional on mobile. This soft contact patch drapes
// over the local snow in all graphics modes, keeping feet and decks grounded.
export function makePetContactShadow(scene, height, width, length) {
  const geo=new T.CircleGeometry(1,22).rotateX(-Math.PI/2);
  const xy=geo.attributes.position.array.slice();
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    uniforms:{opacity:{value:.23}},
    vertexShader:'varying vec2 footUV;void main(){footUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 footUV;uniform float opacity;void main(){
      vec2 v=2.*footUV-1.;float d=dot(v,v);
      float a=exp(-d*2.5)*(1.-smoothstep(.23,1.,d))*opacity;
      gl_FragColor=vec4(.07,.109,.178,a);
      #include <colorspace_fragment>
    }`
  });
  const mesh=new T.Mesh(geo,material);
  mesh.name='Animal snow contact shadow';mesh.frustumCulled=false;mesh.visible=false;scene.add(mesh);
  const parent=geo.attributes.position;parent.setUsage(T.DynamicDrawUsage);
  function update(p,visible){
    const rise=p.airHeight||0;mesh.visible=visible&&rise<.85;
    if(!mesh.visible)return;
    const dx=Math.cos(p.heading),dz=Math.sin(p.heading);
    const x=p.x,z=p.z,y=height(x,z),spread=1+.21*rise;
    mesh.position.set(x,y,z);
    material.uniforms.opacity.value=.37*(1-smoothstep(rise,0,.85));
    for(let i=0;i<parent.count;i++){
      const a=xy[3*i]*width*spread,b=xy[3*i+2]*length*spread;
      const ex=dx*a-dz*b,ez=dz*a+dx*b;
      parent.setXYZ(i,ex,height(x+ex,z+ez)-y+.005,ez);
    }
    parent.needsUpdate=true;
  }
  return {update,dispose(){mesh.removeFromParent();geo.dispose();material.dispose();}};
}
