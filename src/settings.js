import {glyph} from './icons.js';
import {timeOptions,weatherOptions} from './environment.js';
import {artScenes} from './scenery.js';
import {tracks} from './music.js';
import {t,label} from './language.js';
import {isMiniTool,motionSupported} from './platform.js';
import {version} from '../package.json';

export const button=(action,content,cls='')=>'<button class="'+cls+'" data-act="'+action+'">'+content+'</button>';
export const choice=(kind,id,txt,selected,icon='')=>'<button data-choice="'+kind+'" data-value="'+id+'" aria-pressed="'+(id===selected)+'">'+(icon?glyph(icon,17):'')+txt+'</button>';
export const seg=(kind,list,selected)=>'<div class="segments">'+list.map(([key,name,ic])=>choice(kind,key,label(name),selected,ic)).join('')+'</div>';
export const row=(name,control,desc='')=>'<div class="settings-row"><div><b>'+name+'</b>'+(desc?'<small>'+desc+'</small>':'')+'</div>'+control+'</div>';
export function heading(en,cn,title=''){
  const text=t(en+' · '+cn,en);
  return '<div class="panel-head"><div><span class="panel-kicker">'+text+'</span>'+(title?'<h2 class="panel-title">'+title+'</h2>':'')+'</div><button class="icon-disc" data-act="close-panel" aria-label="'+t('关闭','Close')+'">'+glyph('close',18)+'</button></div>';
}
const icons={auto:'auto',day:'sun',noon:'noon',evening:'evening',sunset:'dusk',twilight:'twilight',night:'night',aurora:'aurora',dawn:'dawn',clear:'sun',light:'snow',heavy:'heavy'};
function optionTiles(kind,list,value){
  return '<div class="climate-grid climate-'+kind+'">'+list.map(o=>'<button class="climate-tile" data-choice="'+kind+'" data-value="'+o.id+'" aria-pressed="'+(value===o.id)+'">'+glyph(icons[o.id],27)+'<span>'+label(o.label)+'</span></button>').join('')+'</div>';
}
export function environmentPanel(prefs,in3d=true,sceneId=null){
  const current=artScenes.find(s=>s.id===sceneId);
  const options=[['auto',t('自动','Auto')],...artScenes.map(s=>[s.id,t(s.name,s.en)])];
  const styles=in3d?'<section class="art-environment" aria-label="'+t('艺术画境','Art styles')+'">'+
    row(t('艺术画境','Art styles'),seg('artEnabled',[['off','关闭'],['on','开启']],prefs.artEnabled?'on':'off'),
      t('自动会立即选景，每滑行约 22–32 秒换一幕。','Auto picks a style immediately and changes it every 22–32 seconds of skiing.'))+
    (prefs.artEnabled?'<div class="art-options" role="group" aria-label="'+t('选择画境','Choose art style')+'">'+
      options.map(([id,name])=>choice('artScene',id,name,prefs.artScene)).join('')+'</div>'+
      (current?'<p class="panel-foot art-current">'+t('当前画境 · ','Current style · ')+t(current.name,current.en)+'</p>':''):'')+'</section>':'';
  return heading('ENVIRONMENT','环境',label('环境'))+
    '<h3 class="panel-kicker">'+t('时段','Time')+'</h3>'+optionTiles('time',timeOptions,prefs.time)+
    '<h3 class="panel-kicker weather-title">'+t('天气','Weather')+'</h3>'+optionTiles('weather',weatherOptions,prefs.weather)+
    '<p class="panel-foot">'+t('时段或天气设为自动时，可能遇到符合当下光雪的云海、霞光、日晕等自然景象。','With time or weather on Auto, cloud seas, alpenglow, halos and other phenomena may appear in matching conditions.')+'</p>'+styles;
}
function pill(action,txt,active=false){
  return '<button class="setting-pill" data-act="'+action+'" aria-pressed="'+active+'">'+txt+'</button>';
}
export function settingsPanel(prefs,song,sources){
  const musicGrid=tracks.map(track=>{
    const playing=song.id===track.id;
    return '<button class="track" data-choice="track" data-value="'+track.id+'" aria-pressed="'+(playing&&!prefs.followMusic)+'" data-playing="'+(playing&&prefs.music)+'"><b>'+t(track.name,track.en)+'</b><small>'+t(track.desc,track.sub)+'</small></button>';
  }).join('');
  return heading('SETTINGS','设置')+'<div class="settings-tools">'+
    pill('sound',t('声音 '+(prefs.sound?'开':'关'),'Sound '+(prefs.sound?'on':'off')),prefs.sound)+
    button('language',t('English','中文'),'setting-pill')+button('quality',t('画质 ','Quality · ')+label({auto:'自动',lite:'流畅',high:'精细'}[prefs.quality]),'setting-pill')+button('environment',label('环境'),'setting-pill')+button('companion',label('伴滑'),'setting-pill')+'</div>'+
    '<div class="music-head"><span>'+t('背景音乐','Background music')+'</span><div>'+pill('follow-music',t('随环境切换','Follow environment'),prefs.followMusic)+pill('music',t('音乐 '+(prefs.music?'开':'关'),'Music '+(prefs.music?'on':'off')),prefs.music)+'</div></div><div class="track-grid">'+musicGrid+'</div>'+
    '<div class="music-mix"><div><p id="now-playing">'+(prefs.music?t('正在播放 · ','Playing · '):t('已静音 · ','Muted · '))+t(song.name,song.en)+' / '+song.bpm+' BPM</p><small>'+t('点选曲目固定播放，或随环境切换。','Pick a track to keep it, or follow the environment.')+'</small></div><label for="music-volume">'+t('音乐音量','Music volume')+' <input id="music-volume" type="range" min="0" max="100" value="'+prefs.volume+'"> <output id="volume-readout">'+prefs.volume+'%</output></label></div>'+
    '<details class="settings-detail"><summary>'+t('滑行设置','Riding options')+'</summary>'+row(t('循线辅助','Trail assist'),seg('assist',[['on','开启'],['off','关闭']],prefs.assist?'on':'off'),t('松手约 3 秒后沿雪道自动回转，手动操作可随时接管。','Release the controls for about 3 seconds to link turns along the piste. Steer any time to take over.'))+
    row(t('滑行动作变化','Varied turns'),seg('variedMoves',[['on','开启'],['off','关闭']],prefs.variedMoves?'on':'off'),t('循线时随坡形变换动作。手动蓄力跳也可以在空中收板。','Link different turns with trail assist, or hold Jump to tuck in the air.'))+
    (isMiniTool?'':row(t('屏幕按键','Touch controls'),seg('controls',[['on','显示'],['off','隐藏']],prefs.controls?'on':'off')))+'</details>'+
    (motionSupported?'<div class="tilt-setting">'+pill('tilt',t('倾斜转弯 '+(prefs.tilt?'开':'关'),'Tilt steering '+(prefs.tilt?'on':'off')),prefs.tilt)+(prefs.tilt?button('calibrate',t('校准','Calibrate'),'setting-pill'):'')+'</div>':'')+
    '<details class="source-detail"><summary>'+t('数据来源','Data sources')+'</summary>'+sources+'</details><small class="version">'+t('版本','Version')+' '+version+'</small>';
}
export function controlsPanel(){
  const controls=[
    [t('原地起滑','Push off'),t('朝想去的方向按方向键或点左下箭头，从脚下起滑。','Press a direction or tap the direction pad to push off from where you stand.'),'↑ ← ↓ →'],
    [t('雪道指向','Trail directions'),t('转动视野看雪面上的道名和箭头，向道口滑去即可换道。上坡时按住加速蹬行。也可在地图中选择起点。','Look around for names and arrows on the snow. Ski into an entrance to change trails. Hold accelerate to push uphill or use the map to visit a trailhead.'),''],
    [t('山脚停留','At the base'),t('本趟成绩自动显示在左上角。左右拖动可原地转身，上下拖动可抬头或低头。用左下方向键沿雪面标线继续滑，或点方向键上方的缆车按钮。右侧箭头可展开拍照与录像。','Run stats appear at the upper left. Drag sideways to turn in place or vertically to look up and down. Use the direction pad to follow the snow markings, or take the lift above it. The arrow on the right opens photo and video tools.'),''],
    [t('环顾四周','Look around'),t('右手拖动环顾时，左手仍可转弯。同侧双指或鼠标也可环顾。松手保留视线，点指南针回正。','Drag on the right to look while steering on the left. Two fingers on one side or a mouse drag also work. Tap the compass to face forward.'),'J / L · U / O · R'],
    [t('倾斜手机','Tilt phone'),t('在设置里打开倾斜转弯。出发或继续滑行时的握姿为正中。','Enable tilt steering in Settings. Your grip at departure or resume sets the centre.'),''],
    [t('按住拖动','Drag sideways'),t('在左侧雪面左右拖动转弯，越过刻度以板刃切雪。','Drag the left side to steer. Cross the mark to set the edge.'),'A / D · ← →'],
    [t('上下拖动','Drag vertically'),t('在左侧往上拖压板头，往下拖压板尾。','Drag up or down on the left side for nose or tail pressure.'),'I / K'],
    [t('跳','Jump'),t('按住蓄力，松开起跳。','Hold to load your legs. Release to jump.'),t('空格','Space')],
    [t('加速','Tuck'),t('按住压低身体，双板在低速时会撑杖。','Hold to tuck. Skiers plant their poles at low speed.'),'W / ↑'],
    [t('刹车','Brake'),t('按住横板刹车，松开恢复滑行。','Hold to skid and brake. Release to glide.'),'S / ↓'],
    [t('返回最近雪道','Return to nearest piste'),t('道外停满 5 秒，或连续撞树减速到停下时，可点按钮回到附近雪道。','After five seconds stopped off-piste or repeated tree impacts bring you to a stop, tap to return to a nearby piste.'),''],
    [t('雪场地图','Trail map'),t('地图可以手选雪道。经过索道站时点「上车」。','Choose a specific run on the map. Tap Board lift near a station.'),'M'],
    [t('机位','Camera'),t('右上角切换第一人称和外部机位，眼形图标轮换九种视角。','Use the top switch for first or third person, or the eye to cycle all nine views.'),'V / C'],
    [t('拍照 / 录像','Photo / video'),t('展开机位工具拍照或录制 15 秒视频，山脚也能使用。拍完继续滑行，在「分享雪场」合成实景照片或分享录像。','Open the camera tools for a photo or a 15-second clip, including at the base. Keep skiing after capture. Open Share the mountain to pair photos or share a clip.'),'P / B']
  ];
  if(!motionSupported)controls.splice(4,1);
  return heading('CONTROLS','操作说明')+'<div class="controls-guide">'+controls.map(([title,body,key])=>'<div class="ctrl-row"><strong>'+title+'</strong><span>'+body+'</span><span>'+key+'</span></div>').join('')+'</div>';
}
