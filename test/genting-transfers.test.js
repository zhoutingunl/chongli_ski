import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {prepareMountain} from '../src/mountain.js';
import {createSkiNavigation} from '../src/navigation.js';
import {Descent} from '../src/simulation.js';
import {nearbyLiftStation} from '../src/lift-access.js';

const raw=JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url)));
const data=prepareMountain(raw),nav=createSkiNavigation(data);
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

test('云顶 3→5→6 接驳从真正的卸客侧出发，沿雪面连到下一条索道下站',()=>{
  for(const gear of ['ski','board'])for(const assist of [true,false]){
    const skier=new Descent(data,{gear,assist,variedMoves:false});
    let lift=data.lifts.find(l=>l.name==='3索');
    for(const next of ['5索','6索']){
      const place=nav.upperStation(lift),transfer=place.transfer;
      assert.equal(transfer.name,'滑向'+next);
      assert.ok(place.guide.options.some(o=>!o.transfer));
      assert.ok(gap(place.position,lift.points.at(-1))<35);
      const route=nav.departure('genting',...place.position,place.heading,transfer.choiceId,place.guide);
      assert.equal(route,transfer.plan);
      const terminal=data.lifts.find(l=>l.name===next);
      assert.ok(gap(route.points.at(-1),terminal.points[0])<28);
      let previous=Infinity;
      for(let d=0;d<=route.length;d+=1){
        const {x,z}=route.at(d),y=data.height(x,z);
        assert.ok(y<previous,'a continuous downhill');
        assert.equal(data.snowTerrain.sample(x,z).kind,'groomed');
        assert.equal(data.obstacles.contact(x,z,2),null);
        previous=y;
      }
      skier.start(route);skier.speed=2.15;
      for(let i=0;i<2400&&skier.mode==='run';i++)skier.tick(1/90);
      assert.equal(skier.mode,'finished',gear+' '+next);
      assert.ok(skier.travel>=route.length-19);
      const boarding=nearbyLiftStation(data,skier);
      assert.equal(boarding.end,'bottom');
      assert.equal(boarding.lift,terminal);
      lift=boarding.lift;
    }
  }
  assert.deepEqual(data.lifts,raw.lifts,'the transfers do not relocate cable stations');
  assert.ok(!data.trailCatalog.some(piste=>piste.id.startsWith('genting-transfer-')));
});
