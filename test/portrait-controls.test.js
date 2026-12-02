import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultPortrait,orbitPortrait,fallbackPortraitAngle,portraitPitch} from '../src/portrait-controls.js';

test('试穿和伴滑支持水平环绕，俯仰只在水平线上方的小角度内移动',()=>{
  const initial=defaultPortrait('rider');
  const turn=orbitPortrait(initial,3,0,120),tilt=orbitPortrait(initial,0,8,120);
  assert.ok(turn.yaw<initial.yaw&&turn.yaw>.15);
  assert.equal(turn.pitch,initial.pitch);
  assert.ok(Math.abs(tilt.yaw-initial.yaw)<1e-12);
  assert.ok(tilt.pitch>initial.pitch);
  for(const dx of [1900,-1700,60000]){
    const pose=orbitPortrait(initial,dx,912,132);
    assert.ok(pose.yaw>=0&&pose.yaw<2*Math.PI);
    assert.equal(pose.pitch,portraitPitch.max);
  }
  assert.equal(orbitPortrait(initial,0,-500,120).pitch,portraitPitch.min);
  assert.ok(portraitPitch.max<=Math.PI/9&&portraitPitch.min>=0);
  assert.deepEqual(initial,{yaw:.27,pitch:portraitPitch.initial});
  assert.equal(defaultPortrait('pet').yaw,Math.PI/2);
});
test('禁用 WebGL 时，同一拖动手势仍然能在离线图集里转到相应一侧',()=>{
  assert.equal(fallbackPortraitAngle(.27,'rider'),0);
  assert.equal(fallbackPortraitAngle(Math.PI+.27,'rider'),1);
  assert.equal(fallbackPortraitAngle(Math.PI/2,'pet'),2);
  assert.equal(fallbackPortraitAngle(2*Math.PI+.52,'pet'),0);
});
