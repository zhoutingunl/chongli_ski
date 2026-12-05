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

async function fixture(t,{onSubmit=async (_board,score)=>({score}),onMyRank=async()=>({status:'NOT_PARTICIPATING'}),
  onList=async()=>({data:[]}),visible=()=>null,storage=new Map()}={}){
  const {initializePlatform,createRankings,rankPendingKey,rankSubmissionKey}=await import(`${url}#${++session}`);
  const submits=[],reads=[],delays=[];
  globalThis.window={xhs:{launchOptions:{miniToolEnv:{buildVersion:9553000,userDataPath:'minitool://test/usr'}},miniTool:{
    getStorage:async ({key})=>({data:storage.get(key)??''}),
    setStorage:async ({key,data})=>{storage.set(key,data);return {errMsg:'setStorage:ok'};},
    getRankList:async ({board})=>onList(board),
    getMyRank:async ({board})=>{reads.push(board);return onMyRank(board);},
    submitScore:async ({board,score})=>{submits.push([board,score]);return onSubmit(board,score);}
  }}};
  t.after(()=>{delete globalThis.window;});
  await initializePlatform([rankSubmissionKey,rankPendingKey],()=>{});
  const rankings=createRankings(()=>{},visible,{delay:async ms=>{delays.push(ms);}});
  const settle=(metres,explored)=>rankings.sync({metres,explored,pistes:[]});
  const saved=()=>JSON.parse(storage.get(rankSubmissionKey)||'{}');
  const queued=()=>JSON.parse(storage.get(rankPendingKey)||'{}');
  return {rankings,settle,submits,reads,saved,queued,storage,delays};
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

test('已结算但明确写入失败的成绩在重开后自动补交，读榜不会提交未结算里程',async t=>{
  const first=await fixture(t,{onSubmit:async()=>{throw {errCode:2001};}});
  first.settle(1250,0);
  await setImmediate();
  assert.deepEqual(first.queued(),{distance:{wanted:distance(1250)[1],uncertain:0}});
  const reopened=await fixture(t,{storage:first.storage});
  await reopened.rankings.load('distance');
  assert.deepEqual(reopened.submits,[]);
  reopened.rankings.resume();
  await setImmediate();
  assert.deepEqual(reopened.submits,[distance(1250)]);
  assert.deepEqual(reopened.saved(),{distance:distance(1250)[1]});
  assert.deepEqual(reopened.queued(),{});
});

test('平台写入结果未知会跨重开保留，只查本人排名，不重复提交同一分数',async t=>{
  const first=await fixture(t,{onSubmit:async()=>{throw {errCode:2004};}});
  first.settle(1500,0);
  await setImmediate();
  assert.deepEqual(first.queued(),{distance:{wanted:distance(1500)[1],uncertain:distance(1500)[1]}});
  const reopened=await fixture(t,{storage:first.storage,
    onMyRank:async()=>({status:'EXACT',score:distance(1500)[1],rank:3})});
  reopened.rankings.resume();
  await setImmediate();
  assert.deepEqual(reopened.submits,[]);
  assert.deepEqual(reopened.reads,[1]);
  assert.deepEqual(reopened.saved(),{distance:distance(1500)[1]});
  assert.deepEqual(reopened.queued(),{});
});

test('写入已确认后，旧的本人成绩或旧榜单排名不会被缓存成更新后的榜单',async t=>{
  let view=null,reads=0;
  const first=await fixture(t,{visible:()=>view,
    onMyRank:async()=>{const n=++reads;
      if(n===1)return {status:'NO_SCORE'};
      return {status:'EXACT',score:distance(7300)[1],rank:1};
    },onList:async()=>({data:[{rank:1,nickname:'滑手',score:distance(reads<2?7200:7300)[1]}]})});
  view='distance';
  first.settle(7300,0);
  await setImmediate();
  assert.deepEqual(first.submits,[distance(7300)]);
  assert.deepEqual(first.delays,[500,1000]);
  const html=first.rankings.html('distance',{metres:7300,pistes:[]});
  assert.match(html,/#1/);
  assert.match(html,/7\.30 km/);
});

test('短暂授权服务故障明确拒绝写入时有限重试，不丢掉已结算里程',async t=>{
  let attempts=0;
  const first=await fixture(t,{onSubmit:async (_board,score)=>{
    if(++attempts===1)throw {errCode:2008};
    return {score};
  }});
  first.settle(8700,0);
  await setImmediate();
  assert.deepEqual(first.delays,[750]);
  assert.deepEqual(first.submits,[distance(8700),distance(8700)]);
  assert.deepEqual(first.queued(),{});
});

test('平台不授权时保留本机记录和待办，后续不向该会话密集调用',async t=>{
  const first=await fixture(t,{onSubmit:async()=>{throw {errCode:1005};}});
  first.settle(1100,0);
  await setImmediate();
  first.rankings.resume();
  first.settle(1200,0);
  await setImmediate();
  assert.deepEqual(first.submits,[distance(1100)]);
  assert.deepEqual(first.queued(),{distance:{wanted:distance(1200)[1],uncertain:0}});
  const reopened=await fixture(t,{storage:first.storage,onMyRank:async()=>{throw {errCode:1005};}});
  reopened.rankings.resume({verify:true});
  await setImmediate();
  assert.deepEqual(reopened.reads,[1]);
  assert.deepEqual(reopened.submits,[]);
  const html=first.rankings.html('distance',{metres:1200,pistes:[]});
  assert.match(html,/滑行记录/);
  assert.match(html,/1\.20 km/);
  assert.doesNotMatch(html,/ski-board-empty/);
});
