import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {prepareMountain} from '../src/mountain.js';
import {CompanionRun} from '../src/pet-companion.js';
import {companionFor} from '../src/pet-config.js';
import {Descent,physicsStep} from '../src/simulation.js';

test('长龙道和金龙道自动巡航时猫与狗跟得上，在滑手旁以自己的节奏跑',()=>{
  const mountain=prepareMountain(JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url),'utf8')));
  for(const routeId of ['wanlong-long','wanlong-gold']){
    const route=mountain.allRoutes.find(r=>r.id===routeId);
    for(const id of ['bengal','husky','collie']){
      const spec=companionFor(id);
      const run=new Descent(mountain,{assist:true,gear:'board',variedMoves:false},null,()=>.5);
      run.start(route);run.setCompanion(id);
      const friend=new CompanionRun(mountain);
      friend.configure(spec);
      const gaps=[];
      for(let i=0;i<90*55&&run.mode==='run';i++){
        run.tick(physicsStep);
        friend.update(run,physicsStep);
        if(i>450&&i%9===0&&run.speed>2.7)gaps.push(friend.distance);
      }
      gaps.sort((a,b)=>a-b);
      assert.ok(gaps.length>=100,{routeId,id,samples:gaps.length});
      const p95=gaps[Math.floor(gaps.length*.95)];
      assert.ok(p95<(id==='husky'?10.0:3.35),{routeId,id,p95});
      assert.ok(Math.abs(run.maxSpeed*3.6-spec.autoKph)<.1,{routeId,id,speed:run.maxSpeed*3.6});
    }
  }
});

test('猫站稳上肩后自动巡航达到最快狗的限速，落地和重新出发恢复地面上限',()=>{
  const mountain=prepareMountain(JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url),'utf8')));
  const route=mountain.allRoutes.find(r=>r.id==='wanlong-gold');
  for(const gear of ['ski','board']){
    const run=new Descent(mountain,{assist:true,gear,variedMoves:false},null,()=>.5);
    const cat=new CompanionRun(mountain,()=>.3);cat.configure(companionFor('bengal'));
    run.start(route);run.setCompanion('bengal');
    let mounted=false,maxOnGround=0,maxOnShoulder=0;
    const dt=physicsStep;
    const step=(input,limited=true)=>{
      run.tick(dt,input);cat.update(run,dt);
      cat.rideShoulder(run,{x:run.x+.22,y:run.y+1.1,z:run.z},dt);
      run.setCompanionShouldered(cat.onShoulder);
      assert.ok(Math.abs(run.companionPace*3.6-(cat.onShoulder?32:22))<.001);
      if(limited){
        if(!cat.onShoulder)maxOnGround=Math.max(maxOnGround,run.speed*3.6);
        else maxOnShoulder=Math.max(maxOnShoulder,run.speed*3.6);
      }
      mounted||=cat.onShoulder;
    };
    for(let i=0;i<90*27;i++)step({});
    assert.ok(mounted&&cat.onShoulder);
    assert.ok(maxOnGround<=22.01&&maxOnShoulder>31.9&&maxOnShoulder<32.01);
    for(let i=0;i<90*6;i++)step({brake:true},false);
    assert.equal(cat.shoulderMode,'ground');assert.equal(run.companionPace,22/3.6);
    run.setCompanionShouldered(true);
    run.start(route);assert.equal(run.companionPace,22/3.6);
    run.setCompanion('husky');run.setCompanionShouldered(true);assert.equal(run.companionPace,25/3.6);
  }
});
