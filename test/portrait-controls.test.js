import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orbitPortrait,fallbackPortraitAngle} from '../src/portrait-controls.js';

test('试穿和伴滑支持连续水平环绕、垂直俯仰，手指不需切换预设角度',()=>{
  const initial={yaw:.270,pitch:.18};
  const turn=orbitPortrait(initial,3,0,120),tilt=orbitPortrait(initial,0,8,120);
  assert.ok(turn.yaw<initial.yaw&&turn.yaw>.15);
  assert.equal(turn.pitch,initial.pitch);
  assert.ok(Math.abs(tilt.yaw-initial.yaw)<1e-12);
  assert.ok(tilt.pitch>initial.pitch);
  for(const dx of [-Infinity,Infinity,1900,-1700,60000])if(Number.isFinite(dx)){
    const pose=orbitPortrait(initial,dx,912,132);
    assert.ok(pose.yaw>=0&&pose.yaw<2*Math.PI);
    assert.equal(pose.pitch,1.35);
  }
  assert.equal(orbitPortrait(initial,0,-500,120).pitch,-1.35);
  assert.deepEqual(initial,{yaw:.270,pitch:.18});
});
test('禁用 WebGL 时，同一拖动手势仍然能在离线图集里转到相应一侧',()=>{
  assert.equal(fallbackPortraitAngle(.27,'rider'),0);
  assert.equal(fallbackPortraitAngle(Math.PI+.27,'rider'),1);
  assert.equal(fallbackPortraitAngle(Math.PI/2,'pet'),2);
  assert.equal(fallbackPortraitAngle(2*Math.PI+.52,'pet'),0);
});
