import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {prepareMountain} from '../src/mountain.js';
import {landmarkPlacement,clipHotelPlan} from '../src/resort-placement.js';
import {createLandmark,createLift,createResortDistricts} from '../src/resort.js';
import {chairCapacity,liftNumber} from '../src/lift-facility.js';
import {resortBuildingPlaces,resortBuildingSpec} from '../src/resort-buildings.js';

const data=prepareMountain(JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url))));

test('云顶大厅正面与地图长边对齐，后翼沿原始轮廓生成',()=>{
  const landmark=data.landmarks.find(l=>l.id==='genting-hall');
  const placement=landmarkPlacement(landmark,data.height),{plan,x,y,z,yaw,localGround}=placement;
  const cos=Math.cos(yaw),sin=Math.sin(yaw);
  assert.ok(Math.abs(plan[0][1]-plan[1][1])<1e-8);
  assert.ok(Math.abs(plan[1][0]-plan[0][0])>170);
  assert.ok(plan.filter(p=>p[1]>plan[0][1]+1e-8).length===0);
  plan.forEach(([u,v],i)=>{
    const [px,pz]=landmark.footprint[i];
    assert.ok(Math.hypot(x+u*cos+v*sin-px,z-u*sin+v*cos-pz)<1e-8);
    assert.ok(Math.abs(y+localGround(u,v)-data.height(px,pz))<1e-8);
  });
  const rear=clipHotelPlan(plan,1,-20,true);
  assert.ok(clipHotelPlan(rear,0,14,true).every(([u,v])=>u<=14+1e-8&&v<=-20+1e-8));
  assert.ok(clipHotelPlan(rear,0,70,false).every(([u,v])=>u>=70-1e-8&&v<=-20+1e-8));
  const old=createLandmark('base','genting'),updated=createLandmark('base','genting',placement);
  assert.ok(new THREE.Box3().setFromObject(updated).min.z < new THREE.Box3().setFromObject(old).min.z-30);
  const roof=updated.children.find(m=>m.name==='solid').geometry.attributes.normal;
  assert.ok(Array.from(roof.array).every(Number.isFinite));
});

test('两座山顶建筑的原锚点和朝向未改',()=>{
  for(const [id,yaw] of [['wanlong-lodge',-2.92],['genting-lodge',1.72]]){
    const l=data.landmarks.find(mark=>mark.id===id),p=landmarkPlacement(l,data.height);
    assert.deepEqual([p.x,p.z,p.yaw],[l.x,l.z,yaw]);
    assert.equal(p.plan,undefined);
  }
});

test('地图站号用于两端挂牌，22索六座的近远模型比四座更宽',()=>{
  for(const [name,number] of [['一索','1'],['七索（新）','7'],['5索','5'],['22索','22'],['雪上技巧索道','']])
    assert.equal(liftNumber(name),number);
  const lift=id=>{
    const l=data.lifts.find(v=>v.id===id);
    return createLift({...l,points:[new THREE.Vector3(),new THREE.Vector3(0,25,-220)]});
  };
  const four=lift('w469396094'),six=lift('w678934778');
  assert.equal(chairCapacity('w469396094'),4);
  assert.equal(chairCapacity('w678934778'),6);
  const terminals=six.group.children.filter(c=>c.name==='near terminal');
  assert.equal(terminals.length,2);
  assert.ok(terminals.every(c=>c.getObjectByName('liftNumber').geometry.index.count===12));
  const width=(system,detail)=>{
    const m=system.group.children.find(g=>g.name.startsWith('bubble '+detail+' '));
    m.geometry.computeBoundingBox();return m.geometry.boundingBox.getSize(new THREE.Vector3()).x;
  };
  for(const detail of ['high','low'])assert.ok(width(six,detail)>width(four,detail)+.9);
  assert.equal(four.speed,six.speed);
  assert.equal(four.length,six.length);
});

test('22索坐满时每车有六名乘客，玩家登车后只留出一个座位',()=>{
  const countGuests=(lift,occupied)=>{
    lift.update(0,lift.seatAt(0,1),occupied?0:null,1,0);
    return lift.group.children.filter(o=>o.name==='Seated lift guests').reduce((n,o)=>n+o.count,0);
  };
  const makeLift=id=>createLift({id,resort:'genting',kind:'chair',bubble:true,random:()=>0,
    points:[new THREE.Vector3(),new THREE.Vector3(0,25,-220)]});
  const four=makeLift('w469396094'),six=makeLift('w678934778');
  const fourGuests=countGuests(four,false),sixGuests=countGuests(six,false);
  assert.ok(fourGuests>0);
  assert.equal(sixGuests/6,fourGuests/4);
  assert.equal(countGuests(six,true),sixGuests-1);
});

test('云顶世界酒店与丽苑八栋占用原地图轮廓，不退回单层占位',()=>{
  const worlds=data.buildings.filter(b=>b.id==='w468688157'||/^w136862224[0-7]$/.test(b.id));
  assert.equal(worlds.length,9);
  const labels=resortBuildingPlaces(data.buildings);
  assert.ok(labels.some(l=>l.name==='云顶世界酒店'&&l.id==='w468688157'));
  assert.ok(labels.some(l=>l.name==='云顶丽苑'&&l.id==='w1368622243'));
  for(const b of worlds){
    const spec=resortBuildingSpec(b);
    assert.equal(spec.floors,b.id==='w468688157'?5:6);
    if(spec.style==='liyuan')assert.equal(spec.source,'published');
    const model=createResortDistricts({...data,buildings:[b]});
    assert.ok(model.modeled.has(b.id));
    const box=new THREE.Box3().setFromObject(model.groups[0]);
    assert.ok(box.max.y-data.height(b.x,b.z)>12);
    for(const [x,z] of b.footprint)assert.ok(x>=box.min.x-.01&&x<=box.max.x+.01&&z>=box.min.z-.01&&z<=box.max.z+.01);
  }
});

test('万龙已定位建筑合批绘制，新增到达区轮廓同时进入碰撞数据',()=>{
  const {groups,modeled}=createResortDistricts(data),batches=groups.flatMap(g=>g.userData.buildingIds);
  assert.equal(new Set(batches).size,modeled.size);
  assert.ok(groups.length<modeled.size/2);
  for(const id of ['w259557731','w1032077621','w1153883030','w1153883045','w1153883034','w1153883035','w1153883036']){
    const b=data.buildings.find(v=>v.id===id);
    assert.ok(modeled.has(id)&&b);
    assert.equal(data.obstacles.contact(b.x,b.z)?.kind,'building');
  }
  assert.ok(!modeled.has('w468688715')&&!modeled.has('w1153883032'));
});
