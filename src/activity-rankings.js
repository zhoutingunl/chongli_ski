import {activityBoards,rankScore,rankValue} from './ski-engagement.js';
import {isDouyin} from './edition.js';
import {engagementAvailable,publicRank,publicRanks,submitRankScore,read,store} from './platform.js';
import {glyph} from './icons.js';
import {button} from './settings.js';
import {t,label} from './language.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const denied=e=>[1005,10003,1006].includes(e?.errCode);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const localValue=(tab,activity)=>tab==='distance'?activity.metres:activity.explored;
const display=(tab,value)=>tab==='distance'?(value<1000?value+' m':(value/1000).toFixed(2)+' km'):value+t(' 条',' pistes');
export const rankSubmissionKey='ridgeline.ski-log-scores.v1';

export function createRankings(redraw,visibleTab){
  const cache=new Map(),pending=new Map(),updates=new Map(),failed=new Set(),unconfirmed=new Map();
  const ownSubmission=tab=>read(rankSubmissionKey,{})?.[tab]??0;
  const acceptedScore=(tab,mine)=>mine?.status==='EXACT'&&rankValue(tab,mine.score)!=null?mine.score:0;
  const bestScore=tab=>Math.max(ownSubmission(tab),acceptedScore(tab,cache.get(tab)?.mine));
  let unavailable=false;
  const online=()=>!unavailable&&engagementAvailable('ranking');
  async function load(tab,force=false){
    if(!online()||!activityBoards[tab]||pending.has(tab))return;
    if(!force&&Date.now()-(cache.get(tab)?.at||0)<45000)return;
    const request={};
    pending.set(tab,request);
    try{
      for(let attempt=0;pending.get(tab)===request;attempt++){
        try{
          const {rows,mine}=await publicRanks(activityBoards[tab]);
          if(!Array.isArray(rows)||!mine)throw Error('Invalid board');
          if(pending.get(tab)===request)cache.set(tab,{at:Date.now(),rows,mine});
          break;
        }catch(e){
          if(e?.errCode!==2002||attempt>=3)throw e;
          await wait(500*2**attempt);
        }
      }
    }catch(e){
      if(denied(e))unavailable=true;
      else if(pending.get(tab)===request)cache.set(tab,{at:Date.now(),error:true});
    }finally{
      if(pending.get(tab)===request)pending.delete(tab);
      redraw();
    }
  }
  function confirm(tab,score){
    if(score>ownSubmission(tab))store(rankSubmissionKey,{...read(rankSubmissionKey,{}),[tab]:score},{silent:true});
    if(score>=(unconfirmed.get(tab)||0))unconfirmed.delete(tab);
    failed.delete(tab);
    // A list read started before this write can no longer update the cache.
    cache.delete(tab);pending.delete(tab);
  }
  async function push(tab,update){
    try{
      while(online()&&update.score>bestScore(tab)){
        const score=update.score,board=activityBoards[tab];
        try{
          if(score>(unconfirmed.get(tab)||0)){
            try{
              const result=await submitRankScore(board,score);
              if(rankValue(tab,result?.score)==null||result.score<score)throw Error('Invalid submitted score');
              confirm(tab,result.score);
            }catch(e){
              if(e?.errCode!==2004)throw e;
              unconfirmed.set(tab,score);
            }
          }
          if(unconfirmed.has(tab)){
            // Unknown writes are checked against the server, not sent again.
            const accepted=acceptedScore(tab,await publicRank(board));
            if(accepted>=unconfirmed.get(tab))confirm(tab,accepted);
            else failed.add(tab);
          }
        }catch(e){
          if(denied(e))unavailable=true;
          else failed.add(tab);
        }
        if(update.score===score)break;
      }
    }finally{
      updates.delete(tab);
      if(visibleTab()===tab&&!cache.has(tab))void load(tab);
      redraw();
    }
  }
  function sync(activity){
    if(!online())return;
    for(const tab of Object.keys(activityBoards)){
      const score=rankScore(tab,localValue(tab,activity));
      if(score<=bestScore(tab))continue;
      const running=updates.get(tab);
      if(running)running.score=Math.max(running.score,score);
      else{
        const update={score};updates.set(tab,update);
        void push(tab,update);
      }
    }
    redraw();
  }
  const title=()=>online()?t('排行榜','Leaderboard'):t('滑行记录','Ski log');
  function html(tab,activity){
    const publicMode=online(),data=cache.get(tab);
    const mine=data?.mine,val=localValue(tab,activity);
    const validMine=mine?.status==='EXACT'&&rankValue(tab,mine.score)!=null&&Number.isInteger(mine.rank);
    const outside=mine?.status==='OVER_LIMIT'&&ownSubmission(tab)>0;
    const rank=validMine?'#'+mine.rank:outside?'500+':mine?.status==='OVER_LIMIT'||!mine&&ownSubmission(tab)>0?t('待确认','Unconfirmed'):t('未上榜','Not ranked');
    const metric=tab==='distance'?t('累计里程','Total distance'):t('探索雪道数','Unique pistes');
    const detail=tab==='distance'?t('所有实际滑行距离都计入，重复滑同一条雪道也累计。','All distance skied counts, including repeat runs.'):
      t('万龙与云顶的具名雪道，每条只计一次。','Each named piste across Wanlong and Genting counts once.');
    const tabs=[['distance',t('累计里程','Total distance')],['explored',t('探索雪道数','Unique pistes')]]
      .map(([key,name])=>'<button data-choice="recordTab" data-value="'+key+'" aria-pressed="'+(tab===key)+'">'+name+'</button>').join('');
    const icon='<svg viewBox="0 0 132 70" aria-hidden="true" fill="none"><path d="M1 65 36 30l14 13L81 9l50 56M12 65l24-24 14 13L81 22l39 43M25 65l11-11 14 12L81 36l26 29M60 65l21-17 17 17" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    let body='<section class="ski-board"><header class="ski-board-head"><div><h2>'+title()+'</h2><p>'+t('万龙与云顶','Wanlong & Genting')+'</p></div>'+icon+
      '<button class="icon-disc" data-act="close-panel" aria-label="'+t('关闭','Close')+'">'+glyph('close',18)+'</button></header>'+
      '<div class="ski-board-tabs" role="group" aria-label="'+t('统计项目','Ranking metric')+'">'+tabs+'</div>'+
      '<div class="ski-board-caption"><b>'+t('总榜','All time')+'</b><span>'+detail+'</span></div>';
    if(publicMode){
      const rows=(data?.rows||[]).filter(r=>rankValue(tab,r.score)!=null&&Number.isInteger(r.rank));
      if(rows.length)body+='<ol class="ski-board-list" aria-label="'+metric+'">'+rows.map(r=>
        '<li class="ski-board-row"><span class="ski-board-rank" data-place="'+r.rank+'">'+r.rank+'</span><span class="ski-board-name" title="'+escape(r.nickname)+'">'+
          escape(r.nickname||t('滑雪者','Skier'))+'</span><b>'+display(tab,rankValue(tab,r.score))+'</b></li>').join('')+'</ol>';
      else body+='<div class="ski-board-empty" role="status">'+(data?.error?t('暂时读不到公开榜。','Rankings are unavailable right now.'):
        data?.rows?t('还没有玩家上榜。','No skiers ranked yet.'):t('正在读取公开榜…','Loading rankings…'))+
        (data?.error?button('rank-retry',t('重试','Retry'),'setting-pill'):'')+'</div>';
    }else body+='<div class="ski-board-empty">'+(isDouyin?'仅显示本机记录，不上传成绩。':t('公开榜在支持排行榜的小红书小工具里查看。这里显示你的滑行记录。','Public rankings are available in supported Xiaohongshu mini-tools. Your records are shown here.'))+'</div>';
    body+='<div class="ski-board-own"><span>'+t('我的成绩','My score')+(publicMode?'<small>'+rank+'</small>':'')+'</span><strong>'+display(tab,val)+'</strong></div>';
    if(publicMode){
      const status=updates.has(tab)?t('正在同步公开榜成绩…','Syncing your public score…'):
        failed.has(tab)&&rankScore(tab,val)>bestScore(tab)?t('暂未同步，本机成绩已保留，下次结算时会再同步。','Not synced yet. Your score is saved locally and will sync after the next run.'):
          t('滑到山脚结算后，成绩会自动更新到公开榜。','Your public score updates automatically after you finish a run.');
      body+='<p class="panel-foot" role="status">'+status+'</p>';
    }
    if(tab==='explored'&&activity.pistes.length)body+='<details class="ski-board-pistes"><summary>'+t('我滑过的雪道','Pistes I’ve explored')+'</summary><ul>'+
      activity.pistes.map(({key})=>'<li>'+escape(label(key.split('/')[1]))+' <small>'+label(key.startsWith('genting/')?'云顶':'万龙')+'</small></li>').join('')+'</ul></details>';
    return body+'</section>';
  }
  return {load,sync,html,title};
}
