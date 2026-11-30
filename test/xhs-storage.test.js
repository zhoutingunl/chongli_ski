import {test} from 'node:test';
import assert from 'node:assert/strict';

let fixture=0;
const appKey='ridgeline.preferences.v1';
const fresh=()=>import('../src/xhs/platform.js?fixture='+ ++fixture);
function native(bridge,localStorage,preview=false){
  globalThis.window={ridgelineLocalPreview:preview,localStorage,xhs:{
    launchOptions:{miniToolEnv:{buildVersion:9553000,userDataPath:'minitool://fixture/usr'}},miniTool:bridge}};
}

test('小红书 iOS 首次读取空字符串或 null 都允许保存，重开可读回',async()=>{
  for(const empty of ['',null]){
    const backing=new Map(),issues=[];
    native({getStorage:async ({key})=>({errMsg:'getStorage:ok',data:backing.get(key)??empty}),
      setStorage:async ({key,data})=>{backing.set(key,data);return {errMsg:'setStorage:ok'};}});
    const before=await fresh();
    await before.initializePlatform([appKey],issue=>issues.push(issue));
    assert.equal(before.read(appKey,null),null);
    assert.ok(await before.store(appKey,{artEnabled:true,artScene:'auto'}));
    const after=await fresh();
    await after.initializePlatform([appKey],issue=>issues.push(issue));
    assert.deepEqual(after.read(appKey,null),{artEnabled:true,artScene:'auto'});
    assert.deepEqual(issues,[]);
  }
});

test('真正的原生读取失败保护历史文件，不写默认值，也不回退到浏览器存储',async()=>{
  for(const response of [{errMsg:'getStorage:fail',data:''},{errMsg:'getStorage:ok',data:'{bad'}]){
    const touches=[],issues=[];
    native({getStorage:async()=>response,setStorage:async()=>touches.push('native write')},
      {getItem:()=>touches.push('browser read'),setItem:()=>touches.push('browser write')},true);
    const api=await fresh();
    await api.initializePlatform([appKey],issue=>issues.push(issue));
    assert.equal(await api.store(appKey,{artEnabled:false},{silent:true}),false);
    assert.equal(await api.store(appKey,{artEnabled:true}),false);
    assert.deepEqual(touches,[]);
    assert.deepEqual(issues,['read','write']);
  }
});

test('写入未确认仍通知，独立网页预览保存到自己的浏览器存储',async()=>{
  const issues=[];
  native({getStorage:async()=>({data:''}),setStorage:async()=>({errMsg:'setStorage:fail'})});
  const app=await fresh();
  await app.initializePlatform([appKey],issue=>issues.push(issue));
  assert.equal(await app.store(appKey,{artEnabled:true},{silent:true}),false);
  assert.equal(await app.store(appKey,{artEnabled:true}),false);
  assert.deepEqual(issues,['write']);
  const data=new Map(),previewIssues=[];
  globalThis.window={ridgelineLocalPreview:true,localStorage:{
    getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}};
  const h=await fresh();
  await h.initializePlatform([appKey],issue=>previewIssues.push(issue));
  assert.equal(await h.store(appKey,{artEnabled:true,artScene:'ink'}),true);
  const reopen=await fresh();
  await reopen.initializePlatform([appKey],issue=>previewIssues.push(issue));
  assert.deepEqual(reopen.read(appKey,null),{artEnabled:true,artScene:'ink'});
  assert.deepEqual(previewIssues,[]);
});
