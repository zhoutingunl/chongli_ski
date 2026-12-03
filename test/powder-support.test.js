import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Vector3} from 'three';
import {createRider} from '../src/rider.js';
import {powderGlide,renderedSnowSink} from '../src/snow-terrain.js';

const grade=Math.tan(11*Math.PI/180), cross=.02;
const hill={height:(x,z)=>cross*x+grade*z};
const normal=new Vector3(-cross,1,-grade).normalize();

function deckExposure(plank,height=hill.height) {
  const v=new Vector3();
  let highest=-Infinity,lowest=Infinity,shovel=-Infinity,heel=-Infinity,waist=Infinity,onTop=0,total=0;
  for(const mesh of plank.children.filter(o=>o.isMesh)){
    const count=mesh.geometry.attributes.position.count;
    for(let i=0;i<count;i++){
      mesh.getVertexPosition(i,v);
      const z=v.z;
      mesh.localToWorld(v);
      const clear=v.y-height(v.x,v.z);
      highest=Math.max(highest,clear);lowest=Math.min(lowest,clear);
      if(z<-.62)shovel=Math.max(shovel,clear);
      if(z>.62)heel=Math.max(heel,clear);
      if(Math.abs(z)<.20&&Math.abs(mesh.geometry.attributes.position.getX(i))<.014)waist=Math.min(waist,clear);
      onTop+=Number(clear>.012);total++;
    }
  }
  return {highest,lowest,shovel,heel,waist,coverage:onTop/total};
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
        const light=deckExposure(deck);
        assert.ok(light.shovel>.016 && light.coverage>.030,{gender,gear,edge,light});
        assert.ok(light.lowest<-.017&&light.coverage<.83,{gender,gear,edge,light});
      }
    }
    assert.equal(state.snowSink,.196,'the ride pose does not alter snow physics');
  }
});

test('低速深雪回归：单板与两只雪板都至少露一端，脚下仍埋在雪里',t=>{
  for(const gender of ['male','boy'])for(const gear of ['ski','board']){
    const rider=createRider({gender,gear});t.after(()=>rider.dispose());
    const decks=(gear==='board'?['Snowboard']:['Left ski','Right ski']).map(n=>rider.group.getObjectByName(n));
    for(const [speed,slope,edge,pressure,extra] of [
      [0,1,0,.24,0],[1.5,5,.12,.42,0],[3.1,7,-.43,.68,.04],
      [22/3.6,11,.57,.85,.04],[45/3.6,23,-.6,1,.06]
    ]){
      const grade=Math.tan(slope*Math.PI/180);
      const model=(x,z)=>.04*x+grade*z;
      const rendered=(x,z)=>model(x,z)+extra+.025*z*z;
      const state={mode:'run',data:{height:model},gear,x:0,z:0,ground:0,heading:0,travelHeading:0,onTrail:false,
        speed,slope,edge,curve:.012,pressure,snowSoftness:.92,snowSink:.35,
        snowTerrain:{kind:'powder',depth:.53,relief:.09,strength:1}};
      rider.update({mode:'summit'},1/60);
      rider.group.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.04,1,-grade).normalize());
      rider.group.position.set(0,.004-renderedSnowSink(state,rider.dimensions),0);
      rider.update(state,1/60,undefined,0,rendered);
      for(const deck of decks){
        const exposure=deckExposure(deck,rendered);
        const info=JSON.stringify({gender,gear,speed,edge,exposure});
        assert.ok(Math.max(exposure.shovel,exposure.heel)>.025&&exposure.coverage>.018,info);
        assert.ok(exposure.lowest<-.022&&exposure.waist<-.008,info);
        if(speed<2&&gear==='ski')assert.ok(exposure.shovel>.02&&exposure.heel>.02,info);
        if(speed===0){
          const mesh=deck.children[0],vertices=mesh.geometry.attributes.position;
          const bend=mesh.geometry.morphAttributes.position[3];
          let rise=0,samples=0;
          for(let i=0;i<vertices.count;i++)if(vertices.getZ(i)>.31&&vertices.getZ(i)<.38){
            rise=Math.max(rise,bend.getY(i)*mesh.morphTargetInfluences[3]);samples++;
          }
          // This length is beyond the ski's boot but still part of the
          // snowboard's stiff middle, so only the ski should bend here.
          assert.ok(samples>0&&(gear==='board'?rise===0:rise>.001),{gear,gender,samples,rise});
        }
      }
      assert.equal(state.snowSink,.35);
    }
  }
});

test('停车时也有粉雪浮托，速度起来后连续抬高，起跳和非粉雪保持原有行为',()=>{
  const dims={scale:.684};
  const run={mode:'run',gear:'board',snowSink:.196,snowTerrain:{kind:'powder',depth:.45},speed:0};
  let last=renderedSnowSink(run,dims);
  assert.ok(last<run.snowSink&&last>.04);
  for(let k=0;k<=120;k++){
    run.speed=k*.05;
    const current=renderedSnowSink(run,dims);
    assert.ok(current<=last+1e-9&&last-current<.005);
    last=current;
  }
  assert.ok(last<.05);
  assert.equal(powderGlide({...run,speed:.8}),0);
  assert.equal(renderedSnowSink({...run,speed:.8},dims),renderedSnowSink({...run,speed:0},dims));
  for(const patch of [{mode:'summit'},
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
