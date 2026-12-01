import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {rankScore} from '../src/ski-engagement.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const {outputFiles:[bundle]}=await build({absWorkingDir:root,bundle:true,format:'esm',platform:'node',write:false,
  stdin:{resolveDir:root,contents:`export * from './src/activity-rankings.js'; export {initializePlatform} from './src/xhs/platform.js';`},
  plugins:[{name:'native-platform',setup(b){
    b.onResolve({filter:/^\.\/platform\.js$/},()=>({path:fileURLToPath(new URL('../src/xhs/platform.js',import.meta.url))}));
  }}]});
const url='data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64');
let session=0;
const distance=metres=>[1,rankScore('distance',metres)];
const exploration=explored=>[2,rankScore('explored',explored)];

async function fixture(t,{onSubmit=async (_board,score)=>({score}),onMyRank=async()=>({status:'NOT_PARTICIPATING'})}={}){
  const {initializePlatform,createRankings,rankSubmissionKey}=await import(`${url}#${++session}`);
  const submits=[],reads=[],storage=new Map();
  globalThis.window={xhs:{launchOptions:{miniToolEnv:{buildVersion:9553000,userDataPath:'minitool://test/usr'}},miniTool:{
    getStorage:async ({key})=>({data:storage.get(key)??''}),
    setStorage:async ({key,data})=>{storage.set(key,data);return {errMsg:'setStorage:ok'};},
    getRankList:async ()=>({data:[]}),
    getMyRank:async ({board})=>{reads.push(board);return onMyRank(board);},
    submitScore:async ({board,score})=>{submits.push([board,score]);return onSubmit(board,score);}
  }}};
  t.after(()=>{delete globalThis.window;});
  await initializePlatform([rankSubmissionKey],()=>{});
  const rankings=createRankings(()=>{},()=>null);
  const settle=(metres,explored)=>rankings.sync({metres,explored,pistes:[]});
  const saved=()=>JSON.parse(storage.get(rankSubmissionKey)||'{}');
  return {rankings,settle,submits,reads,saved};
}

test('读榜不提交；两张榜自动入榜，结算无变化时不重复写',async t=>{
  const {rankings,settle,submits,saved}=await fixture(t);
  await rankings.load('distance');
  assert.deepEqual(submits,[]);
  settle(0,0);
  assert.deepEqual(submits,[]);
  settle(650,3);
  await setImmediate();
  assert.deepEqual(saved(),{distance:distance(650)[1],explored:exploration(3)[1]});
  settle(650,3);
  settle(1300,3);
  await setImmediate();
  assert.deepEqual(submits,[distance(650),exploration(3),distance(1300)]);
});

test('一张榜提交失败不影响另一张，下次结算只补尚未同步的榜',async t=>{
  let offline=true;
  const {settle,submits,saved}=await fixture(t,{onSubmit:async (board,score)=>{
    if(board===2&&offline)throw {errCode:2001};
    return {score};
  }});
  settle(650,3);
  await setImmediate();
  assert.deepEqual(saved(),{distance:distance(650)[1]});
  offline=false;
  settle(650,3);
  await setImmediate();
  assert.deepEqual(submits,[distance(650),exploration(3),exploration(3)]);
  assert.deepEqual(saved(),{distance:distance(650)[1],explored:exploration(3)[1]});
});

test('前一次仍在提交时，仅保留下一次最高分；写入未知时查服务器结果',async t=>{
  let finish;
  const {settle,submits,reads,saved}=await fixture(t,{onSubmit:async (board,score)=>{
    if(board===1&&score===distance(650)[1])return new Promise(resolve=>{finish=()=>resolve({score});});
    if(board===2)throw {errCode:2004};
    return {score};
  },onMyRank:async ()=>({status:'EXACT',score:exploration(3)[1],rank:2})});
  settle(650,3);
  settle(1300,3);
  settle(1950,3);
  await setImmediate();
  assert.deepEqual(submits,[distance(650),exploration(3)]);
  assert.deepEqual(reads,[2]);
  finish();
  await setImmediate();
  assert.deepEqual(submits,[distance(650),exploration(3),distance(1950)]);
  assert.deepEqual(saved(),{distance:distance(1950)[1],explored:exploration(3)[1]});
});
