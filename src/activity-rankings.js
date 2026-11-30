import {activityBoards,rankScore,rankValue} from './ski-engagement.js';
import {engagementAvailable,publicRanks,submitRankScore,read,store} from './platform.js';
import {glyph} from './icons.js';
import {button} from './settings.js';
import {t,label} from './language.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const denied=e=>[1005,10003,1006].includes(e?.errCode);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const localValue=(tab,activity)=>tab==='distance'?activity.metres:activity.explored;
const display=(tab,value)=>tab==='distance'?(value<1000?value+' m':(value/1000).toFixed(2)+' km'):value+t(' 条',' pistes');
export const rankSubmissionKey='ridgeline.ski-log-scores.v1';

export function createRankings(redraw){
  const cache=new Map(),pending=new Set(),submitted=new Map();
  const ownSubmission=tab=>submitted.get(tab)??read(rankSubmissionKey,{})?.[tab]??0;
  let unavailable=false,submitting=false;
  const online=()=>!unavailable&&engagementAvailable('ranking');
  async function load(tab,force=false){
    if(!online()||!activityBoards[tab]||pending.has(tab))return;
    if(!force&&Date.now()-(cache.get(tab)?.at||0)<45000)return;
    pending.add(tab);
    try{
      for(let attempt=0;;attempt++){
        try{
          const {rows,mine}=await publicRanks(activityBoards[tab]);
          if(!Array.isArray(rows)||!mine)throw Error('Invalid board');
          cache.set(tab,{at:Date.now(),rows,mine});break;
        }catch(e){
          if(e?.errCode!==2002||attempt>=3)throw e;
          await wait(500*2**attempt);
        }
      }
    }catch(e){
      if(denied(e))unavailable=true;
      else cache.set(tab,{at:Date.now(),error:true});
    }finally{pending.delete(tab);redraw();}
  }
  async function submit(tab,activity){
    if(submitting||pending.has(tab)||!online()||!activityBoards[tab])return;
    const score=rankScore(tab,localValue(tab,activity));
    if(!score)return;
    submitting=true;redraw();
    try{
      await submitRankScore(activityBoards[tab],score);
      submitted.set(tab,Math.max(score,ownSubmission(tab)));
      store(rankSubmissionKey,{...read(rankSubmissionKey,{}),[tab]:submitted.get(tab)},{silent:true});
      cache.delete(tab);await load(tab,true);
    }catch(e){
      if(denied(e))unavailable=true;
      else cache.set(tab,{...cache.get(tab),at:Date.now(),submitError:true});
    }finally{submitting=false;redraw();}
  }
  const title=()=>online()?t('排行榜','Leaderboard'):t('滑行记录','Ski log');
  function html(tab,activity){
    const publicMode=online(),data=cache.get(tab);
    const mine=data?.mine,val=localValue(tab,activity);
    const validMine=mine?.status==='EXACT'&&rankValue(tab,mine.score)!=null&&Number.isInteger(mine.rank);
    const outside=mine?.status==='OVER_LIMIT'&&ownSubmission(tab)>0;
    const rank=validMine?'#'+mine.rank:outside?'500+':mine?.status==='OVER_LIMIT'?t('待确认','Unconfirmed'):t('未上榜','Not ranked');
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
    }else body+='<div class="ski-board-empty">'+t('公开榜在支持排行榜的小红书小工具里查看。这里显示你的滑行记录。','Public rankings are available in supported Xiaohongshu mini-tools. Your records are shown here.')+'</div>';
    body+='<div class="ski-board-own"><span>'+t('我的成绩','My score')+(publicMode?'<small>'+rank+'</small>':'')+'</span><strong>'+display(tab,val)+'</strong>';
    if(publicMode&&val>0&&rankScore(tab,val)>(validMine?mine.score:outside?ownSubmission(tab):0))
      body+='<button class="setting-pill" data-act="rank-submit"'+(submitting||!data?.rows?' disabled':'')+'>'+t(validMine||outside?'更新成绩':'用我的成绩上榜',validMine||outside?'Update score':'Submit my score')+'</button>';
    body+='</div>';
    if(data?.submitError)body+='<p class="panel-foot" role="status">'+t('提交未完成，可再次尝试。','Could not submit. Please try again.')+'</p>';
    if(tab==='explored'&&activity.pistes.length)body+='<details class="ski-board-pistes"><summary>'+t('我滑过的雪道','Pistes I’ve explored')+'</summary><ul>'+
      activity.pistes.map(({key})=>'<li>'+escape(label(key.split('/')[1]))+' <small>'+label(key.startsWith('genting/')?'云顶':'万龙')+'</small></li>').join('')+'</ul></details>';
    return body+'</section>';
  }
  return {load,submit,html,title};
}
