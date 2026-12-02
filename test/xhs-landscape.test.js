import {test} from 'node:test';
import assert from 'node:assert/strict';
import {landscapeMedia,landscapeStyles} from '../scripts/xhs-landscape-css.mjs';
import {pointerPoint} from '../src/pointer-space.js';

test('小工具为横版布局编译直立与横转两套媒体条件',()=>{
  assert.equal(landscapeMedia('(orientation: landscape) and (max-height: 560px) and (max-width: 1040px), (orientation:landscape) and (pointer:coarse)'),
    '(orientation: landscape) and (max-height: 560px) and (max-width: 1040px), (orientation: portrait) and (max-width: 560px) and (max-height: 1040px), (orientation:landscape) and (pointer:coarse), (orientation: portrait) and (pointer:coarse)');
  assert.equal(landscapeMedia('(max-width:540px), (orientation:portrait), (prefers-reduced-motion:reduce)'),
    '(orientation: landscape) and (max-width:540px), (orientation: portrait) and (max-height:540px), (prefers-reduced-motion:reduce)');
  assert.equal(landscapeStyles('.a{width:48vw;height:100dvh}@media(orientation:portrait){.a{height:3px}}'),
    '.a{width:calc(48 * var(--tool-vw));height:calc(100 * var(--tool-vh))}');
});

test('画布点击和拖动在顺时针旋转后仍使用横版坐标，网页坐标不变',()=>{
  const bounds={left:9,top:74,right:389};
  const canvas={getBoundingClientRect:()=>bounds};
  const e={clientX:339,clientY:194};
  assert.deepEqual(pointerPoint(e,canvas,true),[120,50]);
  assert.deepEqual(pointerPoint(e,null,true),[194,-339]);
  assert.deepEqual(pointerPoint(e,canvas),[330,120]);
  assert.deepEqual(pointerPoint(e),[339,194]);
});
