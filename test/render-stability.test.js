import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {prepareMountain} from '../src/mountain.js';
import {createLandmark,setResortNight} from '../src/resort.js';
import {landmarkPlacement} from '../src/resort-placement.js';

const data=prepareMountain(JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url))));
const placement=landmarkPlacement(data.landmarks.find(l=>l.id==='genting-hall'),data.height);

test('云顶饭店只绘一套立面，保留六层窗、立体窗框、栏杆和大厅玻璃',()=>{
  const hotel=createLandmark('base','genting',placement);
  const [window,room,rail,lobby,reveal,slabEdge]=['hotelWindow','hotelRoom','hotelRailing','hotelLobby','hotelWindowReveal','hotelBalconyEdge'].map(n=>hotel.getObjectByName(n));
  const fronts=mesh=>mesh.geometry.index.count/6;
  assert.equal(fronts(window)+fronts(room),6*24);
  assert.equal(fronts(reveal),6*24*4);
  assert.equal(fronts(rail),6*24);
  assert.equal(fronts(lobby),5);
  assert.equal(fronts(slabEdge),6*2);
  assert.ok(fronts(room)>0);
  for(const mesh of [window,room,rail,lobby,reveal,slabEdge]){
    assert.equal(mesh.geometry.attributes.position.count,mesh.geometry.attributes.hotelUv.count);
    assert.equal(mesh.castShadow,false);
    assert.equal(mesh.receiveShadow,true);
    assert.ok(mesh.visible&&mesh.parent===hotel);
  }
  assert.ok(hotel.children.every(m=>m.isMesh));
  assert.ok(hotel.getObjectByName('solid').castShadow);
  assert.ok(hotel.getObjectByName('lettering').visible);
  assert.equal(lobby.material.depthWrite,true);
  for(const mesh of [window,room,rail,reveal,slabEdge]){
    assert.equal(mesh.material.transparent,true);
    assert.equal(mesh.material.depthWrite,false);
  }
  assert.ok(reveal.renderOrder<window.renderOrder&&reveal.renderOrder<room.renderOrder);
  assert.ok(slabEdge.renderOrder>rail.renderOrder&&rail.renderOrder>window.renderOrder&&rail.renderOrder>room.renderOrder);
  try{
    setResortNight(1);
    assert.ok(room.material.emissiveIntensity>1);
    assert.ok(window.material.emissiveIntensity>0);
  }finally{setResortNight(0);}
});

test('滤波留边不改变窗框深度或阳台檐口的真实尺寸',()=>{
  const hotel=createLandmark('base','genting',placement);
  const approx=(a,b)=>assert.ok(Math.abs(a-b)<2e-5,`${a} != ${b}`);
  const extents=(mesh,i)=>{
    const p=mesh.geometry.attributes.position,uv=mesh.geometry.attributes.hotelUv;
    const a=new THREE.Vector3().fromBufferAttribute(p,i),b=new THREE.Vector3().fromBufferAttribute(p,i+1),c=new THREE.Vector3().fromBufferAttribute(p,i+3);
    assert.ok(uv.getX(i)<0&&uv.getY(i)<0&&uv.getX(i+2)>1&&uv.getY(i+2)>1);
    return [a.distanceTo(b)/(uv.getX(i+1)-uv.getX(i)),a.distanceTo(c)/(uv.getY(i+3)-uv.getY(i)),a.z];
  };
  const edge=hotel.getObjectByName('hotelBalconyEdge'),reveal=hotel.getObjectByName('hotelWindowReveal');
  for(const [i,expected] of [[0,[107.30,.34,.145]],[4,[107.33,.08,.20]]]){
    extents(edge,i).forEach((v,k)=>approx(v,expected[k]));
  }
  const [depth,height]=extents(reveal,0);
  approx(depth,.29);approx(height,2.72);
});

test('窗格和栏杆有可连续滤波的遮罩；窗框边界及交叉处不会叠画',()=>{
  const hotel=createLandmark('base','genting',placement);
  const mask=key=>{
    const shader={uniforms:{},vertexShader:'',fragmentShader:''};
    hotel.getObjectByName(key).material.onBeforeCompile(shader);
    const {value:map}=shader.uniforms.hotelPattern;
    assert.equal(map.generateMipmaps,true);
    assert.equal(map.minFilter,THREE.LinearMipmapLinearFilter);
    assert.equal(map.anisotropy,8);
    return map.image;
  };
  const windows=mask('hotelWindow'),rails=mask('hotelRailing'),lobby=mask('hotelLobby');
  const sample=({data,width,height},x,y)=>{
    const i=4*(Math.floor(y*height)*width+Math.floor(x*width));
    return Array.from(data.slice(i,i+3));
  };
  // Empty gap, clear glass, then the horizontal/vertical mullion crossing.
  assert.deepEqual(sample(windows,.01,.49),[0,0,0]);
  assert.deepEqual(sample(windows,.60,.49),[0,0,255]);
  assert.deepEqual(sample(windows,.394,.671),[0,255,255]);
  assert.deepEqual(sample(rails,.50,.10),[0,0,0]);
  assert.deepEqual(sample(rails,.50,.49),[0,255,255]);
  assert.deepEqual(sample(rails,.50,.78),[255,0,255]);
  assert.deepEqual(sample(rails,.50,.90),[0,0,0]);
  assert.deepEqual(sample(lobby,.50,.50),[0,0,255]);
});
