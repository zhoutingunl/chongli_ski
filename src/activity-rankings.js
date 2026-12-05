import {activityBoards,rankScore,rankValue} from './ski-engagement.js';
import {engagementAvailable,publicRank,publicRanks,submitRankScore,read,store} from './platform.js';
import {glyph} from './icons.js';
import {button} from './settings.js';
import {t,label} from './language.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const denied=e=>[1005,10003].includes(e?.errCode);
const uncertainWrite=e=>e?.errCode===2004||e?.errCode==null;
const retryRead=e=>[2002,2008,2009,2999].includes(e?.errCode);
const retryWrite=e=>[2008,2009,2999].includes(e?.errCode);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const localValue=(tab,activity)=>tab==='distance'?activity.metres:activity.explored;
const display=(tab,value)=>tab==='distance'?(value<1000?value+' m':(value/1000).toFixed(2)+' km'):value+t(' 条',' pistes');
export const rankSubmissionKey='ridgeline.ski-log-scores.v1';
export const rankPendingKey='ridgeline.ski-log-pending.v1';

export function createRankings(redraw,visibleTab,{delay=wait}={}){
  const cache=new Map(),pending=new Map(),updates=new Map(),failed=new Set(),freshFloor=new Map();
  const ownSubmission=tab=>read(rankSubmissionKey,{})?.[tab]??0;
  const acceptedScore=(tab,mine)=>mine?.status==='EXACT'&&rankValue(tab,mine.score)!=null?mine.score:0;
  const bestScore=tab=>Math.max(ownSubmission(tab),acceptedScore(tab,cache.get(tab)?.mine));
  const queued=tab=>read(rankPendingKey,{})?.[tab]||{};
  let unavailable=false;
  const online=()=>!unavailable&&engagementAvailable('ranking');

  function savePending(tab,wanted,uncertain=0){
    const last=queued(tab);
    if((last.wanted||0)===wanted&&(last.uncertain||0)===uncertain)return;
    const next={...read(rankPendingKey,{})};
    if(wanted>0)next[tab]={wanted,uncertain};
    else delete next[tab];
    store(rankPendingKey,next,{silent:true});
  }
  async function load(tab,force=false){
    if(!online()||!activityBoards[tab]||pending.has(tab))return;
    if(!force&&Date.now()-(cache.get(tab)?.at||0)<45000)return;
    const request={};
    pending.set(tab,request);
    try{
      for(let attempt=0;pending.get(tab)===request;attempt++){
        try{
          const {rows,mine}=await publicRanks(activityBoards[tab]);
          if(pending.get(tab)!==request)return;
          if(!Array.isArray(rows)||!mine)throw Error('Invalid board');
          const floor=freshFloor.get(tab);
          const rankedRow=mine.status==='EXACT'&&rows.find(row=>row.rank===mine.rank);
          const stale=floor&&mine.status!=='OVER_LIMIT'&&
            (acceptedScore(tab,mine)<floor||rankedRow&&rankedRow.score!==mine.score);
          if(stale){
            if(attempt<3){await delay(500*2**attempt);continue;}
            // Do not cache a pre-submit snapshot as up to date for 45 seconds.
            cache.set(tab,{refreshing:true});
            break;
          }
          freshFloor.delete(tab);
          cache.set(tab,{at:Date.now(),rows,mine});
          break;
        }catch(e){
          if(!retryRead(e)||attempt>=(e?.errCode===2002?3:1))throw e;
          await delay(e?.errCode===2009?2500:500*2**attempt);
        }
      }
    }catch(e){
      if(pending.get(tab)!==request)return;
      if(denied(e))unavailable=true;
      else cache.set(tab,{error:true});
    }finally{
      if(pending.get(tab)===request)pending.delete(tab);
      redraw();
    }
  }
  function confirm(tab,score){
    if(score>ownSubmission(tab))store(rankSubmissionKey,{...read(rankSubmissionKey,{}),[tab]:score},{silent:true});
    const {wanted=0,uncertain=0}=queued(tab);
    savePending(tab,wanted>score?wanted:0,uncertain>score?uncertain:0);
    failed.delete(tab);
    freshFloor.set(tab,score);
    // A list read started before this write can no longer update the cache.
    cache.delete(tab);pending.delete(tab);
  }
  async function submit(board,score){
    for(let attempt=0;;attempt++){
      try{return await submitRankScore(board,score);}
      catch(e){
        if(attempt||!retryWrite(e))throw e;
        await delay(e.errCode===2009?2500:750);
      }
    }
  }
  async function reconcile(tab,board){
    for(let attempt=0;;attempt++){
      try{return acceptedScore(tab,await publicRank(board));}
      catch(e){
        if(!retryRead(e)||attempt>=(e?.errCode===2002?3:1))throw e;
        await delay(e.errCode===2009?2500:500*2**attempt);
      }
    }
  }
  async function push(tab,verify){
    try{
      while(online()){
        const {wanted:score=0,uncertain=0}=queued(tab),board=activityBoards[tab];
        if(!score)break;
        if(score<=bestScore(tab)){
          if(score>ownSubmission(tab))confirm(tab,bestScore(tab));
          else{savePending(tab,0);failed.delete(tab);}
          break;
        }
        try{
          if(verify&&score>uncertain){
            verify=false;
            // Reopening with a queued write must respect any platform
            // permission change. Never reattempt a write on a denied board.
            let accepted=0;
            try{accepted=await reconcile(tab,board);}
            catch(e){if(e?.errCode!==2002)throw e;}
            if(accepted>=score){confirm(tab,accepted);continue;}
          }
          if(score>uncertain){
            // A close between sending and receiving is also an unknown write.
            savePending(tab,score,score);
            try{
              const result=await submit(board,score);
              if(rankValue(tab,result?.score)==null||result.score<score)throw Error('Invalid submitted score');
              confirm(tab,result.score);
            }catch(e){
              if(!uncertainWrite(e)){
                savePending(tab,queued(tab).wanted,uncertain);
                throw e;
              }
            }
          }
          const check=queued(tab).uncertain;
          if(check){
            // Never retransmit the same uncertain score. Reconcile it, or let
            // a later, strictly higher absolute score replace it.
            const accepted=await reconcile(tab,board);
            if(accepted>=check)confirm(tab,accepted);
            else failed.add(tab);
          }
        }catch(e){
          if(denied(e))unavailable=true;
          else failed.add(tab);
        }
        if((queued(tab).wanted||0)<=score)break;
      }
    }finally{
      updates.delete(tab);
      if(visibleTab()===tab&&!cache.has(tab))void load(tab);
      redraw();
    }
  }
  function resume({verify=false}={}){
    if(!online())return;
    for(const tab of Object.keys(activityBoards)){
      if(!queued(tab).wanted||updates.has(tab))continue;
      updates.set(tab,true);void push(tab,verify);
    }
    redraw();
  }
  function sync(activity){
    if(!engagementAvailable('ranking'))return;
    for(const tab of Object.keys(activityBoards)){
      const score=rankScore(tab,localValue(tab,activity)),{wanted=0,uncertain=0}=queued(tab);
      if(score>Math.max(wanted,bestScore(tab)))savePending(tab,score,uncertain);
    }
    resume();
  }
  const title=()=>online()?t('排行榜','Leaderboard'):t('滑行记录','Ski log');
  function html(tab,activity){
    const publicMode=online(),data=cache.get(tab);
    const mine=data?.mine,val=localValue(tab,activity);
    const validMine=mine?.status==='EXACT'&&rankValue(tab,mine.score)!=null&&Number.isInteger(mine.rank);
    const outside=mine?.status==='OVER_LIMIT';
    const rank=validMine?'#'+mine.rank:outside?'500+':mine?.status==='OVER_LIMIT'||!mine&&ownSubmission(tab)>0?t('待确认','Unconfirmed'):t('未上榜','Not ranked');
    const metric=tab==='distance'?t('累计里程','Total distance'):t('探索雪道数','Unique pistes');
    const detail=tab==='distance'?t('重复滑行也累计','Repeat runs count'):
      t('每条雪道只计一次','Each named piste counts once');
    const tabs=[['distance',t('累计里程','Total distance')],['explored',t('探索雪道数','Unique pistes')]]
      .map(([key,name])=>'<button data-choice="recordTab" data-value="'+key+'" aria-pressed="'+(tab===key)+'">'+name+'</button>').join('');
    const icon='<svg viewBox="0 0 132 70" aria-hidden="true" fill="none"><path d="M1 65 36 30l14 13L81 9l50 56M12 65l24-24 14 13L81 22l39 43M25 65l11-11 14 12L81 36l26 29M60 65l21-17 17 17" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    let body='<section class="ski-board"><header class="ski-board-head"><div><h2>'+title()+'</h2></div>'+icon+
      '<button class="icon-disc" data-act="close-panel" aria-label="'+t('关闭','Close')+'">'+glyph('close',18)+'</button></header>'+
      '<div class="ski-board-tabs" role="group" aria-label="'+t('统计项目','Ranking metric')+'">'+tabs+'</div>'+
      '<div class="ski-board-caption">'+(publicMode?'<b>'+t('总榜','All time')+'</b>':'')+'<span>'+detail+'</span></div>';
    if(publicMode){
      const rows=(data?.rows||[]).filter(r=>rankValue(tab,r.score)!=null&&Number.isInteger(r.rank));
      if(rows.length)body+='<ol class="ski-board-list" aria-label="'+metric+'">'+rows.map(r=>
        '<li class="ski-board-row"><span class="ski-board-rank" data-place="'+r.rank+'">'+r.rank+'</span><span class="ski-board-name" title="'+escape(r.nickname)+'">'+
          escape(r.nickname||t('滑雪者','Skier'))+'</span><b>'+display(tab,rankValue(tab,r.score))+'</b></li>').join('')+'</ol>';
      else body+='<div class="ski-board-empty" role="status">'+(data?.error?t('暂时读不到公开榜。','Rankings are unavailable right now.'):
        data?.refreshing?t('成绩已提交，榜单待刷新。','Score submitted. The rankings are still updating.'):
        data?.rows?t('还没有玩家上榜。','No skiers ranked yet.'):t('正在读取公开榜…','Loading rankings…'))+
        (data?.error||data?.refreshing?button('rank-retry',t('重试','Retry'),'setting-pill'):'')+'</div>';
    }
    body+='<div class="ski-board-own"><span>'+t('我的成绩','My score')+(publicMode?'<small>'+rank+'</small>':'')+'</span><strong>'+display(tab,val)+'</strong></div>';
    if(publicMode){
      const status=updates.has(tab)?t('正在同步公开榜成绩…','Syncing your public score…'):
        failed.has(tab)&&queued(tab).wanted>bestScore(tab)?(queued(tab).uncertain?
          t('成绩待平台确认，本机记录已保留。','Awaiting platform confirmation. Your record is saved locally.'):
          t('暂未同步，本机成绩已保留，下次结算时会再同步。','Not synced yet. Your score is saved locally and will sync after the next run.')):
          t('雪道结算后自动同步成绩。','Scores sync automatically after a run.');
      body+='<p class="panel-foot" role="status">'+status+'</p>';
    }
    if(tab==='explored'&&activity.pistes.length)body+='<details class="ski-board-pistes"><summary>'+t('我滑过的雪道','Pistes I’ve explored')+'</summary><ul>'+
      activity.pistes.map(({key})=>'<li>'+escape(label(key.split('/')[1]))+' <small>'+label(key.startsWith('genting/')?'云顶':'万龙')+'</small></li>').join('')+'</ul></details>';
    return body+'</section>';
  }
  return {load,sync,resume,html,title};
}
