import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Vector3} from 'three';
import {createRider} from '../src/rider.js';
import {powderGlide,renderedSnowSink} from '../src/snow-terrain.js';

const grade=Math.tan(11*Math.PI/180), cross=.02;
const hill={height:(x,z)=>cross*x+grade*z};
const normal=new Vector3(-cross,1,-grade).normalize();

function deckExposure(rider, plank) {
  const v=new Vector3();
  let highest=-Infinity,lowest=Infinity,shovel=-Infinity,onTop=0,total=0;
  for(const mesh of plank.children.filter(o=>o.isMesh)){
    const count=mesh.geometry.attributes.position.count;
    for(let i=0;i<count;i++){
      mesh.getVertexPosition(i,v);
      const atNose=v.z<-.43;
      mesh.localToWorld(v);
      const clear=v.y-hill.height(v.x,v.z);
      highest=Math.max(highest,clear);lowest=Math.min(lowest,clear);
      if(atNose)shovel=Math.max(shovel,clear);
      onTop+=Number(clear>.012);total++;
    }
  }
  return {highest,lowest,shovel,coverage:onTop/total};
}

test('22 km/h 在中坡粉雪里滑，儿童和成人的单板与双板露出板头、仍吃雪',t=>{
  for(const [gender,gear] of [['boy','board'],['female','board'],['girl','ski'],['male','ski']]){
    const rider=createRider({gender,gear});t.after(()=>rider.dispose());
    const state={mode:'run',data:hill,gear,x:0,z:0,ground:0,heading:0,travelHeading:0,onTrail:false,
      speed:22/3.6,slope:11,edge:.10,curve:.01,pressure:.35,snowSoftness:.92,snowSink:.196,
      snowTerrain:{kind:'powder',depth:.45,relief:.04,strength:1}};
    rider.group.quaternion.setFromUnitVectors(new Vector3(0,1,0),normal);
    const decks=(gear==='board'?['Snowboard']:['Left ski','Right ski']).map(n=>rider.group.getObjectByName(n));
    for(const [edge,pressure] of [[.12,.32],[.42,.68],[-.49,.90]]){
      state.edge=edge;state.pressure=pressure;
      rider.group.position.set(0,.004-renderedSnowSink(state,rider.dimensions),0);
      for(let i=0;i<35;i++)rider.update(state,1/60,undefined);
      for(const deck of decks){
        const light=deckExposure(rider,deck);
        assert.ok(light.shovel>.016 && light.coverage>.030,{gender,gear,edge,light});
        assert.ok(light.lowest<-.017&&light.coverage<.83,{gender,gear,edge,light});
      }
    }
    assert.equal(state.snowSink,.196,'the ride pose does not alter snow physics');
  }
});

test('板的粉雪浮托连续随速度建立，停车和机压雪保持原状，起跳时衰减残余下沉不会先掉一帧',()=>{
  const dims={scale:.684};
  const run={mode:'run',gear:'board',snowSink:.196,snowTerrain:{kind:'powder',depth:.45},speed:0};
  let last=run.snowSink;
  for(let k=0;k<=120;k++){
    run.speed=k*.05;
    const current=renderedSnowSink(run,dims);
    assert.ok(current<=last+1e-9&&last-current<.005);
    last=current;
  }
  assert.ok(last<.05);
  for(const patch of [{mode:'summit'},{speed:.8},
    {snowTerrain:{kind:'groomed'}},{snowTerrain:{kind:'moguls'}},{snowTerrain:{kind:'pipe'}}]){
    assert.equal(powderGlide({...run,...patch}),0);
    assert.equal(renderedSnowSink({...run,...patch},dims),run.snowSink);
  }
  let takeoff=renderedSnowSink(run,dims);
  for(const compressed of [.16,.12,.09,.05,.02,.006,0]){
    const sink=renderedSnowSink({...run,airborne:true,snowSink:compressed},dims);
    assert.ok(sink<=takeoff+1e-9);
    takeoff=sink;
  }
  assert.equal(takeoff,0);
});
