import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bodyStride,gaitCadence,sampleGait,strideStyle} from '../src/companion-gait.js';

test('柴犬和孟加拉猫的每只脚都连续起落，不会在环回时跳帧',()=>{
  for(const [id,h] of [['bengal',.4],['shiba',.61]])for(const speed of [.4,3,20/3.6,8]){
    const pace=gaitCadence(speed);
    assert.ok(pace>=1.28&&pace<3);
    for(let leg=0;leg<4;leg++){
      const a={},b={};
      sampleGait(-1e-5,speed,h,1,a,leg,id);sampleGait(1e-5,speed,h,1,b,leg,id);
      assert.ok(Math.hypot(a.z-b.z,a.y-b.y)<.00012);
      for(let i=1;i<=240;i++){
        sampleGait(i*pace/30,speed,h,1,b,leg,id);
        assert.ok(Math.abs(b.z)<=h*.72+.012&&b.y<=h*.33);
        assert.ok(Math.abs(b.y-a.y)<.076,JSON.stringify({id,leg,speed,y:b.y,previous:a.y}));
        a.y=b.y;a.z=b.z;
      }
    }
  }
});

test('20 km/h 是有推地、收腿和腾空的跑步，不是加速播放原地小跑',()=>{
  for(const [id,h] of [['bengal',.4],['shiba',.61]]){
    const pace=20/3.6,sample={},body={};
    assert.equal(strideStyle(pace,id),1);
    assert.equal(strideStyle(1.6,id),0);
    let aerial=0,frontOnly=0,rearOnly=0,swing=0,bend=0;
    for(let i=0;i<280;i++){
      const phase=i/280;
      const feet=[0,1,2,3].map(leg=>{
        sampleGait(phase,pace,h,1,sample,leg,id);swing=Math.max(swing,sample.y);
        return sample.planted;
      });
      const fore=+feet[0]+ +feet[1],rear=+feet[2]+ +feet[3];
      if(!fore&&!rear)aerial++;
      if(fore&&!rear)frontOnly++;
      if(rear&&!fore)rearOnly++;
      bodyStride(phase,pace,h,1,id,body);bend=Math.max(bend,Math.abs(body.back));
    }
    assert.ok(aerial>=12&&frontOnly>47&&rearOnly>47,JSON.stringify({id,aerial,frontOnly,rearOnly}));
    assert.ok(swing>h*.21&&bend>.095);
  }
});
