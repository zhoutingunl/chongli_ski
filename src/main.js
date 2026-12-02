import {colourKeys, riderRoles, outfitFor, fittingColour} from './wardrobe.js';
import {avatarGear,companionFor,companionIds} from './pet-config.js';
import {portraitControls} from './portrait-controls.js';
import {pointerPoint,sidewaysTool} from './pointer-space.js';
import './style.css';
import './lobby.css';
import './trail-map.css';
import {artScenes} from './scenery.js';
import {glyph,emblem,viewNames,viewPicture} from './icons.js';
import {loadMountain,clamp,resortName,formatTime,difficultyName,namedTrailhead} from './mountain.js';
import {TrailMap} from './map.js';
import {mapDifficultyMatches,mapElevationScale,mapResortColors,mapResortPeaks,mapRouteSide,mapTrailColors} from './piste-map-data.js';
import {changeMapSort,defaultMapSort,mapSortFields,mapTravelActions,sortedMapRoutes} from './map-routes.js';
import {canRecordGame,recordGame,captureGameAudio,GAME_CLIP_SECONDS} from './game-recording.js';
import {appleMobile,canShareVideo,shareVideoFile} from './web-video-export.js';
import {ActivityMeter,activityTotals,mergeSkiProgress} from './ski-engagement.js';
import {createRankings,rankSubmissionKey} from './activity-rankings.js';
import {capturePhoto,createPhotoEditor} from './field-photo.js';
import {descentTotals} from './piste-splits.js';
import {baseDirections} from './base-guide.js';
import {createPisteProgress,readPisteMarks} from './piste-progress.js';
import {MountainSound} from './sound.js';
import {MountainMusic,tracks,musicFor} from './music.js';
import {TiltSteering,isMiniTool,motionSupported,initializePlatform,read,store,fullscreen,canPublishVideo,publishVideo,photoActions,savePhoto,videoSaveAvailable,saveGameVideo,engagementAvailable,cloudRead,cloudWrite,gameVibration,authorHintAvailable} from './platform.js';
import {createMountainClimate,timeOptions,weatherOptions} from './environment.js';
import {setLanguage,t,label} from './language.js';
import {heading,button,choice,seg,row,settingsPanel,environmentPanel,controlsPanel} from './settings.js';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const prefKey='ridgeline.preferences.v1',recordKey='ridgeline.descents.v1',pisteKey='ridgeline.pistes.v1',videoKey='ridgeline.videos.v1';
const activityKey='ridgeline.activity.v1',deviceKey='ridgeline.cloud-device.v1';
const setupOptions={
  resort:[['wanlong','万龙'],['genting','云顶']],
  gear:[['ski','双板','ski'],['board','单板','board']],
  gender:[['male','男士'],['female','女士'],['boy','男孩'],['girl','女孩']],
  color:colourKeys.map(id=>[id])
};
const prefs={view:'first',outsideView:'follow',quality:'auto',assist:true,variedMoves:true,sound:false,controls:true,
  time:'auto',weather:'auto',language:'zh',music:true,followMusic:true,track:'ridge',volume:75,tilt:false,companionId:null,artEnabled:false,artScene:'auto'};
const chosenSetup={};
function applySavedPreferences(){
  const previous=read(prefKey,{});
  Object.assign(prefs,previous);
  prefs.companionId=companionFor(previous.companionId)?previous.companionId:null;
  delete prefs.petId;delete prefs.companion;
  prefs.artEnabled=previous.artEnabled===true;
  prefs.artScene=artScenes.some(s=>s.id===previous.artScene)?previous.artScene:'auto';
  delete prefs.headwear;delete prefs.headwearColour;
  prefs.outfits=Object.fromEntries(riderRoles.filter(role=>colourKeys.includes(previous.outfits?.[role]))
    .map(role=>[role,previous.outfits[role]]));
  if(!motionSupported)prefs.tilt=false;
  if(isMiniTool)prefs.controls=true;
  for(const [kind,options] of Object.entries(setupOptions)){
    const saved=options.find(([id])=>id===previous[kind]);
    if(saved)chosenSetup[kind]=saved[0];
    prefs[kind]=saved?saved[0]:options[Math.floor(Math.random()*options.length)][0];
  }
  if(!previous.time&&previous.env){
    prefs.time=({morning:'day',noon:'noon',snow:'day',dusk:'sunset'})[previous.env]||'auto';
    prefs.weather=previous.env==='snow'?'light':'clear';delete prefs.env;
  }
  if(!timeOptions.some(o=>o.id===prefs.time))prefs.time='auto';
  if(!weatherOptions.some(o=>o.id===prefs.weather))prefs.weather='auto';
  if(!viewNames[prefs.view])prefs.view='first';
  if(!viewNames[prefs.outsideView]||prefs.outsideView==='first')prefs.outsideView='follow';
  if(avatarGear(prefs)==='run'){
    if(prefs.view==='tips')prefs.view='follow';
    if(prefs.outsideView==='tips')prefs.outsideView='follow';
  }
  prefs.volume=clamp(Number.isFinite(+prefs.volume)?+prefs.volume:75,0,100);
}
const sound=new MountainSound(),music=new MountainMusic(sound),climate=createMountainClimate();
let mapRegion='all',mapDifficulty='all',mapPicked=false,clearedMarks;
let data,world,large,pisteProgress,routeId=prefs.resort+'-classic',mapId=routeId,summitChoice='';
let sharedRouteId=new URLSearchParams(location.search).get('run');
let lastArrival=null;
let screen='home',page='',recordTab='distance',busy=false,toastTimer,focusBack,restoreRequested=false,recorded=false,tray=false;
const keys=new Set(),holds=new Set(),touches=new Map(),drivePointers=new Map();
let drag=0,trim=0,multi=null,backDepart=false;
let activity,device;
const meter=new ActivityMeter();
const rankings=createRankings(()=>{if(page==='records')renderPanel(true);},()=>page==='records'?recordTab:null);
let cloudTimer,cloudBusy,cloudUnavailable=false,cloudStatus,cloudPending=false;
let feedback,feedbackTime=-Infinity;
let booting=isMiniTool, recording,clip,clipFocus,viewedClip,clockTimer,recordStart;
const keyDirection={ArrowUp:'up',KeyW:'up',ArrowLeft:'left',KeyA:'left',ArrowDown:'down',KeyS:'down',ArrowRight:'right',KeyD:'right'};
const departureTurn={up:0,left:-.70,right:.70,down:Math.PI};
const touchDevice=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
document.documentElement.classList.toggle('touch',touchDevice);
function save(){
  // A sound, camera or route change must not turn today's random outfit into a saved choice.
  const settings={...prefs};
  for(const kind of Object.keys(setupOptions))delete settings[kind];
  store(prefKey,{...settings,...chosenSetup});
}
const selectedRoute=()=>data?.allRoutes.find(r=>r.id===routeId)||data?.routes[0];
const panelRoute=()=>data?.allRoutes.find(r=>r.id===mapId)||selectedRoute();
const inWorld=()=>['summit','station','trailhead','run','base','lift'].includes(screen);
const watching=()=>screen==='summit'||screen==='station'||screen==='trailhead';
const meters=n=>Math.round(n).toLocaleString('en-US'),km=n=>(n/1000).toFixed(2)+' km';
const skiDistance=n=>Math.round(n)<1000?Math.round(n)+' m':km(n);
const resort=id=>label(resortName(id));
const tick='<span class="tick">'+glyph('check',14)+'</span>';
const tilt=new TiltSteering(updateInputs,reason=>announce(reason==='denied'?t('体感权限未开启，可拖动雪面转弯。','Motion access was declined. Drag the snow to steer.'):t('当前未收到倾斜信号，可拖动雪面转弯。','No tilt signal yet. Drag the snow to steer.')));
function announce(message,ms=2700){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),ms);}
function authorHint(){
  if(authorHintAvailable())announce(t('可以先关注作者。点右上角「···」，再点作者旁的「关注」。','You can follow the creator from the top-right menu.'),4600);
}
function refreshMusic(){
  const mode=screen;
  music.configure(prefs.music, prefs.volume,prefs.followMusic?musicFor(mode,world?.conditions,world?.sim):prefs.track);
}
function activateAudio(){
  try{if(prefs.music)music.unlock();sound.set(prefs.sound);refreshMusic();}catch{}
}
function refreshSound(){
  $$('[data-act="sound"]').filter(b=>b.classList.contains('icon-disc')||b.closest('.hud-tools')).forEach(b=>{
    b.innerHTML=glyph(prefs.sound?'sound':'mute',19);b.setAttribute('aria-label',prefs.sound?t('关闭环境音','Mute environmental sound'):t('开启环境音','Enable environmental sound'));b.setAttribute('aria-pressed',String(prefs.sound));
  });
}
function showCameraMode(){
  const first=prefs.view==='first',control=$('[data-act="pov"]');
  $('#pov-icon').innerHTML=glyph(first?'eye':'ski',16);$('#pov-label').textContent=label(viewNames[prefs.view]);
  const to=label(viewNames[first?prefs.outsideView:'first']);
  control.title=control.ariaLabel=t('切换至'+to+'视角','Switch to '+to+' camera');
  control.setAttribute('aria-pressed',String(first));control.hidden=screen==='lift'||!!world?.flat;
  $('#tray-tools [data-act="view"]').hidden=!!world?.flat;
}
const availableViews=()=>Object.entries(viewNames).filter(([id])=>id!=='tips'||avatarGear(prefs)!=='run');
function switchCamera(view){
  if(!availableViews().some(([id])=>id===view))return;
  prefs.view=view;if(view!=='first')prefs.outsideView=view;
  world?.cameraChanged();showCameraMode();save();if(watching())hudVisible(true);
}
const fittingAtlas=gear=>import.meta.env.BASE_URL+'assets/art/fitting-'+gear+'.webp';
function outfitName(look){return t(look.name,look.english);}
function swatches(){
  return colourKeys.map(id=>{
    const look=outfitFor(prefs.gender,id),name=outfitName(look);
    return '<button class="swatch outfit-chip" aria-label="'+name+'" title="'+name+'" data-choice="color" data-value="'+id+'" aria-pressed="'+(prefs.color===id)+'" style="--coat:'+look.coat+';--accent:'+look.accent+';--trousers:'+look.pants+'"><span>'+name+'</span></button>';
  }).join('');
}
const riderColour=role=>role===prefs.gender?prefs.color:fittingColour(role,prefs.outfits);
function modelStyle(role,angle=0){
  const x=colourKeys.indexOf(riderColour(role)),y=riderRoles.indexOf(role)*3+angle;
  return 'background-image:url('+fittingAtlas(prefs.gear)+');background-position:'+(100*x/(colourKeys.length-1))+'% '+(y*100/11)+'%';
}
const petAtlas=import.meta.env.BASE_URL+'assets/art/fitting-pets.webp';
function petStyle(id,angle=2){
  return 'background-image:url('+petAtlas+');background-position:'+(100*companionIds.indexOf(id)/(companionIds.length-1))+'% '+(angle*50)+'%';
}
const gearName=()=>label(avatarGear(prefs)==='board'?'单板':'双板');
const companionName=id=>{const c=companionFor(id);return c?t(c.name,c.english):t('无伴跑','No companion');};
function showHomeRider(){
  const home=$('#home-rider'),look=outfitFor(prefs.gender,prefs.color);
  const role=label(setupOptions.gender.find(([id])=>id===prefs.gender)[1]),gear=gearName(),detail=outfitName(look);
  home.querySelector('.fitting-model').setAttribute('style',modelStyle(prefs.gender));
  $('#kit-rider').textContent=role+' · '+gear;
  $('#kit-colour').textContent=detail;
  home.style.setProperty('--coat',look.coat);home.style.setProperty('--accent',look.accent);
  home.setAttribute('aria-label',t('换装，','Change outfit, ')+role+' · '+gear+' · '+detail);
}
function showHomeCompanion(){
  const id=prefs.companionId;
  $('#kit-companion').textContent=companionName(id);
  $('#companion-portrait').innerHTML=id?'<span class="pet-model" style="'+petStyle(id)+'"></span>':glyph('paw',22);
  $('#home-companion').setAttribute('aria-label',t('更换伴滑，','Change companion, ')+companionName(id));
}
function fittingCard(id,kind,name,selected){
  const label=name+' · '+t('拖动观察，或用方向键旋转','Drag or use arrow keys to look around');
  const poster=kind==='rider'?'<span class="fitting-model" style="'+modelStyle(id)+'"></span>':
    '<span class="pet-model" style="'+petStyle(id)+'"></span>';
  return '<div class="fitting-role" data-selected="'+selected+'"><button class="portrait-button" data-preview="'+id+'" data-kind="'+kind+'" aria-label="'+label+'">'+
    poster+'<span class="portrait-render" aria-hidden="true"></span><span class="portrait-angle" aria-hidden="true">'+glyph('auto',13)+t('拖动','Drag')+
    '</span></button><button class="fitting-tag" data-choice="'+(kind==='rider'?'gender':'companionId')+
    '" data-value="'+id+'" aria-pressed="'+selected+'">'+name+'</button></div>';
}
let portraitNotice=false;
const portraits=portraitControls($('#panel'),{
  factory:async()=>{const module=await import('./world.js');return module.createPortraitRenderer();},
  specFor:card=>{
    const {preview:id,kind}=card.dataset;
    const gear=avatarGear(prefs),color=kind==='rider'?riderColour(id):null;
    return {id,kind,gear,color,key:kind==='rider'?[id,gear,color].join('|'):id};
  },
  fallback:(card,angle)=>{
    const {preview:id,kind}=card.dataset;
    card.dataset.portraitState='fallback';
    card.querySelector('.fitting-model,.pet-model')?.setAttribute('style',kind==='rider'?modelStyle(id,angle):petStyle(id,angle));
  },
  error:(unavailable)=>{
    if(portraitNotice)return;
    portraitNotice=true;
    announce(unavailable?t('此设备无法开启 3D 预览，仍可拖动查看静态视图。','Live 3D is unavailable here. Drag for the static views.'):
      t('模型暂未载入。可继续拖动静态视图，或再试一次。','The model has not loaded. Drag for the static views or try again.'));
  }
});
function fittingRoom(){
  const garment='<fieldset class="fitting-colours"><legend>'+t('雪服配色','Outfit colours')+'</legend><div>'+swatches()+'</div></fieldset>';
  const equipment='<fieldset><legend>'+t('滑行装备','Equipment')+'</legend>'+seg('gear',setupOptions.gear,prefs.gear)+'</fieldset>';
  const roles=setupOptions.gender.map(([id,name])=>fittingCard(id,'rider',label(name),prefs.gender===id)).join('');
  return heading('RIDER','角色',t('雪服试穿','Fitting room'))+
    '<div class="fitting-bar">'+equipment+'</div>'+
    '<p class="fitting-hint">'+t('直接拖动图片观察，点名字选用。','Drag a portrait to look around. Tap the name to select.')+'</p>'+
    '<div class="fitting-rack" role="group" aria-label="'+label('角色')+'">'+roles+'</div>'+garment;
}
function companionRoom(){
  const cards=companionIds.map(id=>fittingCard(id,'pet',companionName(id),prefs.companionId===id)).join('');
  return heading('COMPANION','伴滑',t('雪地伴跑','Snow companions'))+
    '<div class="fitting-bar companion-bar"><p class="fitting-hint">'+t('直接拖动图片观察，点名字选它一起滑。','Drag a portrait to look around. Tap the name to ski together.')+'</p>'+
    '<div class="segments">'+choice('companionId','off',companionName(null),prefs.companionId??'off','mountain')+'</div></div>'+
    '<div class="fitting-rack pet-rack" role="group" aria-label="'+label('伴滑')+'">'+cards+'</div>'+
    (world?.flat?'<p class="panel-foot">'+t('伴跑模型仅在 3D 模式显示。','Companions appear in 3D mode only.')+'</p>':'');
}
function homeChoices(){
  for(const b of $$('#resort-choices button')){
    b.textContent=resort(b.dataset.value);
    b.setAttribute('aria-pressed',String(b.dataset.value===prefs.resort));
  }
  showHomeRider();showHomeCompanion();
}
function setupText(){
  setLanguage(prefs.language);
  document.title=t('山脊之间 · 万龙与云顶滑雪','Ridgeline · Wanlong & Genting');
  $('#logo').innerHTML=$('.loading-crest').innerHTML=emblem;
  $('#lobby-name').innerHTML=t('山脊之间<small>RIDGELINE</small>','Ridgeline<small>CHONGLI</small>');
  $('#lobby-place').textContent=t('河北 · 崇礼','Chongli · Hebei');
  $('#lobby-title').innerHTML=t('万龙<span>·</span>云顶','Wanlong<span>·</span>Genting');$('.lobby-english').hidden=prefs.language==='en';
  $('#lobby-intro').textContent=t('从红花梁出发，滑向同一座山的两面。','Two ski resorts on opposite faces of Honghualiang.');
  $('#resort-label').textContent=t('出发雪场','Starting resort');
  $('#kit-label').textContent=t('我的装扮','My outfit');$('#kit-change').textContent=t('换装','Change');
  $('#home [data-act="records"]').textContent=rankings.title();
  function face(sel,icon,txt){for(const el of $$(sel))el.innerHTML=glyph(icon,18)+txt;}
  face('#home [data-act="start"]','lift',t('进入山顶','Enter summit'));
  face('#home [data-act="help"]','controls',t('操作指南','Controls'));
  face('#home [data-act="environment"]','cloud',label('环境'));
  face('#home [data-act="map"]','map',label('雪场地图'));
  $('#companion-label').textContent=t('雪地伴跑','Snow companion');
  $('#companion-change').textContent=t('更换','Change');
  $('#lobby-elevation').innerHTML=glyph('mountain',17)+label('红花梁')+' <i>2,110 m</i>';
  $('.loading-copy p').textContent=t('进入红花梁','Entering Honghualiang');
  $('#gl').setAttribute('aria-label',t('崇礼三维滑雪场','3D Chongli ski area'));$('#hud').setAttribute('aria-label',t('滑行仪表','Skiing instruments'));
  $('#drop-label').textContent=t('落差','Drop');
  $('#distance-label').textContent=t('滑程','Distance');
  $('#split-caption').textContent=t('刚滑过','Last piste');
  $('#lift-summary-title').textContent=t('本趟合计','Descent total');
  $('#lift-distance-label').textContent=t('总滑程','Distance');
  $('#lift-time-label').textContent=t('总用时','Time');
  $('#lift-average-label').textContent=t('均速','Average');
  $('#lift-peak-label').textContent=t('最高时速','Top speed');
  paintRecordButton();
  for(const [a,ic,txt] of [['fullscreen','expand',t('全屏显示','Fullscreen')],['pause','menu',t('暂停菜单','Pause menu')],['view','eye',label('切换视角')],['tray','back',t('机位、拍照和录像','Camera, photo and video')],['map','map',label('雪场地图')]]){
    const item=a==='fullscreen'?$('.top-tools [data-act="fullscreen"]'):a==='map'?$('.hud-tools [data-act="map"]'):$('#hud [data-act="'+a+'"]');
    item.innerHTML=glyph(ic,20);item.setAttribute('aria-label',txt);item.title=txt;
  }
  $$('.control').forEach(b=>b.textContent=label({boost:'加速',brake:'刹车',jump:'跳'}[b.dataset.hold]));
  $('[data-hold="jump"]').setAttribute('aria-label',t('按住蓄力，松开起跳','Hold to charge, release to jump'));
  $('#station-card [data-act="map"]').textContent=t('地图选道','Trail map');
  $('#direction-pad').setAttribute('aria-label',t('滑行方向','Riding directions'));
  paintDirectionPad();
  $('#look-reset-text').textContent=t('回正视线','Face forward');showCameraMode();
  $('#station-card [data-act="launch-trail"]').textContent=t('从这里出发','Start here');
  $('#base-actions').setAttribute('aria-label',t('累计滑行统计','Lifetime ski stats'));
  $('#base-summary-title').textContent=t('本趟成绩','Run stats');
  $('#base-distance-label').textContent=t('滑程','Distance');
  $('#base-time-label').textContent=t('用时','Time');
  $('#base-peak-label').textContent=t('最高时速','Top speed');
  $('#career-distance-label').textContent=t('累计滑行里程','Lifetime distance');
  $('#career-visits-label').textContent=t('雪道滑行次数','Piste visits');
  $('#tray-photo-label').textContent=t('拍照','Photo');
  $('#base-explored-label').textContent=t('双雪场已探索','Pistes explored');
  if(screen==='base')paintBaseSummary(world.sim);
  $('#recover-piste').textContent=t('返回最近雪道','Return to nearest piste');
  $('#steering>span').textContent=t('左侧转弯 · 右侧环顾','Steer left · look right');
  $('#steering').setAttribute('aria-label',t('左右拖动转弯','Drag to steer'));
  $('#keyboard-hint').innerHTML=t('方向键滑行 <i></i> 鼠标拖动环顾 <i></i> R 回正 <i></i> 空格蓄力跳','Arrows to ski <i></i> Drag to look <i></i> R to face forward <i></i> Hold Space to jump');
  $('#overlay').setAttribute('aria-label',label('设置'));$('.top-tools [data-act="sound"]').title=t('环境音','Environmental sound');
  $$('[data-glyph]').forEach(el=>el.innerHTML=glyph(el.dataset.glyph));
  homeChoices();refreshSound();if(world?.sim.route)paintHUD();
}
async function ensureData(){
  const loaded=data||await loadMountain();
  if(!data){data=loaded;pisteProgress=createPisteProgress(data,read(pisteKey,[]));}
  return data;
}
function clearInputs(){
  keys.clear();holds.clear();touches.clear();drivePointers.clear();backDepart=false;multi=null;drag=trim=0;
  world?.sim.cancelJump?.();updateInputs();
}
function updateInputs(){
  const active=screen==='run'&&!page&&!busy,viewActive=inWorld()&&!page&&!busy;
  const physical=new Set(drivePointers.values());
  for(const key of keys){if(keyDirection[key])physical.add(keyDirection[key]);}
  const keyboard=Number(physical.has('right'))-Number(physical.has('left'));
  const hasTouchSteer=!multi&&[...touches.values()].some(p=>p.role==='steer');
  const lateral=clamp(keyboard*(keys.has('ShiftLeft')||keys.has('ShiftRight')?1:.68)+(hasTouchSteer?drag:keyboard?0:tilt.value),-1,1);
  if(!physical.has('down'))backDepart=false;
  if(world){
    const look=Number(keys.has('KeyL'))-Number(keys.has('KeyJ'))+(screen==='base'?keyboard:0);
    world.input.lookX=viewActive?clamp(look,-1,1):0;
    world.input.lookY=viewActive?Number(keys.has('KeyU'))-Number(keys.has('KeyO')):0;
    world.input.steer=active?lateral:0;
    world.input.trim=active?clamp(trim+Number(keys.has('KeyI'))-Number(keys.has('KeyK')),-1,1):0;
    world.input.brake=active&&(holds.has('brake')||(physical.has('down')&&!backDepart));
    world.input.boost=active&&(holds.has('boost')||physical.has('up'));
    if(active&&(physical.size||holds.size||keys.has('Space')||Math.abs(world.input.steer)>.15||Math.abs(world.input.trim)>.15)){
      world.sim.dismissRecovery();$('#recover-piste').hidden=true;
    }
  }
  for(const b of $$('.dir-key'))b.classList.toggle('active',physical.has(b.dataset.drive));
  for(const b of $$('[data-hold]'))b.classList.toggle('active',active&&(b.dataset.hold==='jump'?(holds.has('jump')||keys.has('Space')):!!world?.input[b.dataset.hold]));
  $('#steering').style.setProperty('--drag',(lateral*22)+'px');$('#steering').classList.toggle('edge-set',active&&Math.abs(lateral)>.72);
}
function hudVisible(show){
  $('#home').hidden=screen!=='home';$('#hud').hidden=!show||!!page;paintRecordButton();
  const snowRun=avatarGear(prefs)==='run';
  $('[data-hold="jump"]').hidden=snowRun;
  $('[data-hold="boost"]').textContent=snowRun?t('加速跑','Sprint'):label('加速');
  document.documentElement.classList.toggle('hud-minimal',!prefs.controls||screen!=='run');
  const atFoot=screen==='base',onLift=screen==='lift';
  $('#direction-pad').hidden=!atFoot&&!watching()&&(screen!=='run'||!prefs.controls);
  $('#look-reset').hidden=!world?.looking||!!page;
  if(screen!=='home')showCameraMode();
  $('#hud').classList.toggle('watching',watching()||atFoot);$('#lift-strip').hidden=!onLift;$('#station-card').hidden=!watching();
  $('#hud').classList.toggle('on-lift',onLift);
  $('#hud').classList.toggle('at-base',atFoot);
  $('#base-actions').hidden=!onLift;
  $('#base-lift').hidden=$('#base-summary').hidden=!atFoot;
  if(onLift){
    const career=activityTotals(activity,pisteProgress.publicPistes);
    const {ridden,total}=pisteProgress.totals();
    $('#career-distance').textContent=km(career.metres);
    $('#career-visits').textContent=career.count+t(' 次','');
    $('#base-explored').textContent=(total?Math.round(ridden*100/total):0)+'%';
    $('#base-count').textContent='('+ridden+'/'+total+')';
  }
  if(screen!=='lift')$('#lift-summary').hidden=true;
  $('#hud').classList.toggle('has-lift-summary',screen==='lift'&&!$('#lift-summary').hidden);
  if(atFoot)paintBaseSummary(world.sim);
  paintDirectionPad();paintCameraTray();$('#near-lift').hidden=true;
  if(watching()){
    const side=world.station.side,lodge=label(side==='wanlong'?'山顶木屋':'金花阁');
    const look=$('#look-choices');look.hidden=screen!=='summit';
    $('#station-card [data-act="launch-trail"]').hidden=screen!=='trailhead';
    $('#station-card [data-act="lift"]').hidden=screen==='trailhead';
    look.innerHTML=[['wide',label('全景')],['lodge',lodge],['lift',label('索道站')],['valley',t('望群山','Ridgeline')]].map(([key,txt])=>choice('look',key,txt,world.station.view)).join('');
  }
}
function discardMap(){large?.destroy();large=null;}
function highlightedMapRoute(){
  if(screen==='home'&&!mapPicked||screen==='summit'&&!summitChoice)return null;
  const route=panelRoute();
  return mapDifficultyMatches(route,mapDifficulty)?route:null;
}
function syncMapSelection(map=large){
  map?.select(highlightedMapRoute(),inWorld()?world.sim:null,mapDifficulty);
}
function mountMap(stage){
  const active=()=>stage.isConnected&&page==='map';
  const compass=stage.querySelector('.map-compass-needle'),hint=stage.querySelector('.map-stage-kicker');
  const tooltip=stage.querySelector('.map-hover');
  const landmarks=new Map([...stage.querySelectorAll('[data-map-landmark]')].map(el=>[el.dataset.mapLandmark,el]));
  function placeLandmarks(projected){
    for(const {id,x,y,visible,offset} of projected){
      const el=landmarks.get(id);if(!el)continue;
      el.hidden=!visible;if(visible){el.style.left=x+'px';el.style.top=y+'px';el.style.setProperty('--peak-offset',offset+'px');}
    }
  }
  const onPick=route=>{if(active()&&!busy)setChoice('route',route.id,true);};
  const onOpen=route=>{if(active()&&!busy)goToMapTrailhead(route);};
  const onHover=route=>{
    tooltip.hidden=!route;
    tooltip.textContent=route?label(route.name):'';
  };
  function ready(mode,map){
    large=map;stage.dataset.mapMode=mode;
    hint.textContent=mode==='3d'?t('高差放大 ×','RELIEF ×')+mapElevationScale:t('平面雪道图','FLAT TRAIL MAP');
    stage.querySelector('.map-loading').hidden=true;
    const help=$('#map-help');
    help.textContent=(mode==='3d'?t('拖动旋转','Drag to orbit'):t('拖动平移','Drag to pan'))+
      t(' · 滚轮或双指缩放 · 单点选道，连续点两次直达起点',' · Scroll or pinch to zoom · Tap to select, double-tap to go to the trailhead');
    syncMapSelection(map);
  }
  function fallback(){
    if(!active()||stage.dataset.mapMode==='2d')return;
    discardMap();onHover(null);compass.style.transform='';
    for(const el of landmarks.values())el.hidden=true;
    const old=stage.querySelector('canvas'),canvas=old.cloneNode(false),focused=old===document.activeElement;
    old.replaceWith(canvas);if(focused)canvas.focus({preventScroll:true});
    canvas.setAttribute('aria-label',t('平面雪道图，方向键平移，正负号缩放；键盘选道请使用雪道目录。','Flat trail map. Arrow keys pan, plus and minus zoom. Use the trail list to select a trail with the keyboard.'));
    stage.querySelector('.map-resort-key').hidden=true;
    ready('2d',new TrailMap(canvas,data,false,pisteProgress,{onPick,onOpen,onHover,onLandmarks:placeLandmarks}));
  }
  import('./mountain-map.js').then(({createMountainMap})=>{
    if(!active())return;
    ready('3d',createMountainMap(stage.querySelector('canvas'),data,pisteProgress,{onPick,onOpen,onHover,onLandmarks:placeLandmarks,
      onBearing:angle=>{compass.style.transform='rotate('+angle+'deg)';},onFallback:fallback}));
  }).catch(fallback);
}
async function begin(id,flat=false,atHead=false){
  // At a named map trailhead, use the actual painted piste rather than an approach.
  portraits.hide();
  if(busy)return;checkpoint();busy=true;restoreRequested=false;activateAudio();
  if(prefs.tilt&&!tilt.enabled)enableTilt();
  $('#loading').hidden=false;$('#load-text').textContent=label('读取红花梁地形');
  try{
    await ensureData();const route=data.allRoutes.find(r=>r.id===(id||routeId))||selectedRoute();
    if(screen==='home'){climate.startVisit();world?.environment();}
    if(!world||flat){
      if(!flat){
        try{
          if(isMiniTool&&typeof WeakRef!=='function')throw new Error('旧版图形内核');
          const {createWorld}=await import('./world.js');
          world=await createWorld($('#gl'),data,prefs,worldEvent,s=>$('#load-text').textContent=label(s),climate,pisteProgress);
        }catch(error){if(!isMiniTool)throw error;flat=true;}
      }
      if(isMiniTool&&flat){
        world?.stop();
        const {createFlatWorld}=await import('./xhs/flat-world.js');
        world=createFlatWorld($('#flat-view'),data,prefs,worldEvent,climate,pisteProgress);
        announce(t('已切换到轻量雪道视图','Switched to the lightweight trail view.'));
      }
    }
    discardMap();page='';$('#overlay').hidden=true;routeId=route.id;
    recorded=false;screen=atHead?'trailhead':'summit';summitChoice='';tray=false;clearInputs();
    if(atHead)world.trailhead(namedTrailhead(route,data));else world.stage(route);
    hudVisible(true);paintHUD();world.graphics();refreshMusic();
    if(restoreRequested||document.hidden)openPanel('view');
  }catch(e){console.error(e);openPanel('error');}
  finally{busy=false;$('#loading').hidden=true;}
}
function goToMapTrailhead(route){
  if(screen==='home'){
    sharedRouteId=null;chosenSetup.resort=prefs.resort=route.resort;save();
    return begin(route.id,false,true);
  }
  if(!world)return;
  closePanel();routeId=route.id;screen='trailhead';summitChoice='';tray=false;recorded=false;
  clearInputs();world.trailhead(namedTrailhead(route,data));hudVisible(true);paintHUD();refreshMusic();
}
function launch(route){
  discardMap();page='';$('#overlay').hidden=true;routeId=route.id;
  recorded=false;screen='run';tray=false;clearInputs();tilt.calibrate();world.start(route);hudVisible(true);paintHUD();refreshMusic();
}
function pushOff(direction,preferred=screen==='summit'?summitChoice||undefined:undefined,heading){
  if(!watching()||page||busy||!world)return false;
  if(world.beforeDeparture(()=>pushOff(direction,preferred,heading)))return false;
  const acrossGenting=screen==='summit'&&world.station?.side==='genting'&&(direction==='left'||direction==='right');
  const turn=acrossGenting?(direction==='left'?-Math.PI/2:Math.PI/2):(departureTurn[direction]??0);
  const route=world.pushOff(turn,preferred,heading);
  if(!route)return false;
  recorded=false;screen='run';tray=false;routeId=route.id;
  tilt.calibrate();hudVisible(true);paintHUD();refreshMusic();return true;
}
function continueDescent(line,heading,backward){
  if(screen!=='base'||page||!world||world.beforeDeparture(()=>continueDescent(line,heading,backward))||!world.continueAtBase(line,heading))return false;
  screen='run';tray=recorded=false;routeId=world.sim.route.id;
  // Calibration updates the input state before this press has been registered.
  clearInputs();tilt.calibrate();backDepart=backward;
  hudVisible(true);paintHUD();refreshMusic();return true;
}
function beginDirection(direction){
  if(screen==='base'){
    const option=basePadChoices()[direction];
    if(option||direction==='up'||direction==='down'){
      const backwards=direction==='down';
      return continueDescent(option?.plan??null,world.facing+(backwards?Math.PI:0),backwards);
    }
    return true; // No exit in that direction: hold left/right to look around.
  }
  const departing=watching();
  if(departing){
    const started=screen==='trailhead'?pushOff('up',world.sim.route.id,world.sim.heading):pushOff(direction);
    if(!started)return false;
  }
  if(screen!=='run')return false;
  if(!departing&&direction==='up'&&world.sim.speed<1&&world.looking)world.pushTowardsView();
  // Backward on the stationary pad chooses the outlet behind the rider.
  // Subsequent down presses operate the brake normally.
  if(departing&&direction==='down')backDepart=true;
  return true;
}
function home(){
  checkpoint();
  recording?.stop();clearInputs();world?.stop();screen='home';page='';discardMap();$('#overlay').hidden=true;
  if(!data?.allRoutes.some(r=>r.id===routeId&&r.resort===prefs.resort))routeId=prefs.resort+'-classic';
  homeChoices();hudVisible(false);sound.update(0,0);refreshMusic();
}
function saveActivity(sim,force=false){
  if(activity&&meter.sample(activity,device,sim,force)){
    store(activityKey,activity);scheduleCloud();
  }
}
function checkpoint(){
  if(screen==='run'&&world)saveActivity(world.sim,true);
}
function saveDescent(sim){
  const records=read(recordKey,[]);
  const when=lastArrival?.visits===sim.pisteVisits?lastArrival.when:new Date().toISOString();
  lastArrival={visits:sim.pisteVisits,when};
  const first=sim.continuedFrom,route=sim.route,continued=first&&first.id!==route.id;
  const record={activityTracked:true,sessionId:when,when,routeId:continued?first.id+'+'+route.id:route.id,
    name:continued?first.name+' → '+route.name:route.name,resort:route.destination,gear:avatarGear(prefs),
    time:Math.round(sim.elapsed),max:sim.maxSpeed*3.6,dist:sim.travel,drop:Math.round(sim.startY-sim.ground)};
  const previous=records.findIndex(r=>r.sessionId===when);
  if(previous<0)records.push(record);else records[previous]=record;
  store(recordKey,records.slice(-100));
}
function worldEvent(type,arg){
  if(type==='companion-error'){announce(t('伙伴未载入，可在换装中重选','Could not load the companion. Select it again in Outfit.'));return;}
  if(type==='grove')return;
  if(screen==='run'&&(type==='hud'||type==='finish'))saveActivity(arg,type==='finish');

  if(type==='hud'&&screen==='run'){
    if(arg.feedback&&(!feedback||feedback.source!==arg.feedback))feedback={source:arg.feedback,landing:0,tree:0,skier:0};
    if(feedback&&arg.feedback===feedback.source){
      const tree=arg.feedback.tree>feedback.tree,landing=arg.feedback.landing>feedback.landing;
      const skier=arg.feedback.skier>feedback.skier;
      if((tree||landing||skier)&&performance.now()-feedbackTime>240){
        gameVibration(tree||skier?'medium':'light');feedbackTime=performance.now();
      }
      feedback.tree=arg.feedback.tree;feedback.landing=arg.feedback.landing;feedback.skier=arg.feedback.skier;
    }
  }
  if((type==='hud'||type==='finish')&&screen==='run')reportDiscoveries(arg);
  if(type==='hud'&&inWorld()&&!page){
    if(screen==='run'&&arg.route?.id!==routeId)routeId=arg.route.id;
    paintHUD();sound.update(screen==='lift'?3:arg.speed,(arg.skid||0)*.65+(arg.brake||0)*.6,document.hidden);refreshMusic();}
  if(type==='finish'&&!recorded){
    recorded=true;screen='base';tray=false;saveDescent(arg);
    rankings.sync(activityTotals(activity,pisteProgress.publicPistes));
    gameVibration('heavy');scheduleCloud(3000);clearInputs();hudVisible(true);paintHUD();refreshMusic();
  }
  if(type==='disembark'){routeId=arg.route.id;screen=arg.mode;recorded=false;summitChoice='';
    hudVisible(true);paintHUD();refreshMusic();announce(arg.mode==='summit'?t('已到山顶，可环顾或选道','At the summit. Look around or choose a trail.'):t('已到站，可环顾或乘回程索道','At the station. Look around or take the return lift.'));}
  if(type==='lost')openPanel('lost');
}
const discoveryQueue=[];
let discoveryTimer;
function reportDiscoveries(sim){
  const keys=pisteProgress.finishDiscoveries(sim.splits);
  if(!keys.length)return;
  store(pisteKey,pisteProgress.snapshot());scheduleCloud();
  const {ridden,total}=pisteProgress.totals();
  let count=ridden-keys.filter(k=>pisteProgress.publicPistes.has(k)).length;
  for(const key of keys){
    if(pisteProgress.publicPistes.has(key))count++;
    discoveryQueue.push({name:key.split('/').at(-1),ridden:count,total});
  }
  if(!discoveryTimer)showDiscovery();
}
function showDiscovery(){
  const panel=$('#piste-discovery'),item=discoveryQueue.shift();
  if(!item){panel.hidden=true;discoveryTimer=undefined;return;}
  panel.textContent=label(item.name)+' · '+t('雪场已探索 ','Resort explored ')+Math.round(100*item.ridden/item.total)+'% ('+item.ridden+'/'+item.total+')';
  panel.hidden=false;panel.getAnimations?.().forEach(a=>a.cancel());
  panel.animate?.([{opacity:0},{opacity:1,offset:.08},{opacity:1,offset:.84},{opacity:0}],4300);
  discoveryTimer=setTimeout(showDiscovery,4300);
}
let shownSplit,splitLanguage,splitExpires=0;
function paintSplit(splits){
  const split=splits?.completed.at(-1),panel=$('#piste-split'),now=performance.now();
  const fresh=split!==shownSplit;
  if(fresh){shownSplit=split;splitExpires=now+4000;}
  panel.hidden=!split||screen!=='run'||now>=splitExpires;
  if(panel.hidden)return;
  panel.classList.toggle('fading',now>=splitExpires-550);
  if(!fresh&&prefs.language===splitLanguage)return;
  splitLanguage=prefs.language;
  $('#split-name').textContent=label(split.name);
  $('#split-stats').textContent=skiDistance(split.distance)+' · '+formatTime(split.seconds)+' · '+
    t('均速 ','Avg ')+split.average.toFixed(1)+' km/h';
}

function showLiftSummary(sim){
  const panel=$('#lift-summary');
  const totals=descentTotals(sim);
  panel.hidden=totals.distance<=0;
  if(panel.hidden)return;
  $('#lift-distance').textContent=skiDistance(totals.distance);
  $('#lift-time').textContent=formatTime(totals.seconds);
  $('#lift-average').textContent=totals.average.toFixed(1)+' km/h';
  $('#lift-peak').textContent=totals.peak.toFixed(1)+' km/h';
}
function paintBaseSummary(sim){
  const totals=descentTotals(sim),lift=world.nearbyStation;
  $('#base-distance').textContent=skiDistance(totals.distance);
  $('#base-time').textContent=formatTime(totals.seconds);
  $('#base-peak').textContent=totals.peak.toFixed(1)+' km/h';
  $('#base-lift-text').textContent=sim.route.finishKind==='lift-link'?t('乘一索上山','Ride Gondola 1 up'):
    sim.route.finishKind==='training-runout'?t('前往最近索道','Go to nearest lift'):
    lift?t('乘'+lift.name+'上山','Ride '+label(lift.name,'en')+' up'):t('乘缆车上山','Ride lift up');
}
function basePadChoices(){
  const sim=world.sim;
  return baseDirections(sim.navigation?.nearbyChoices(sim)?.options||[],world.facing);
}
function paintDirectionPad(){
  const atBase=screen==='base',choices=atBase?basePadChoices():{};
  const directions=atBase?{
    up:t('向前起滑','Push off forward'),left:t('向左环顾','Look left'),
    right:t('向右环顾','Look right'),down:t('转身起滑','Push off behind')
  }:{
    up:t('向前起滑或加速','Push off forward or tuck'),left:t('向左起滑或转弯','Push off or turn left'),
    right:t('向右起滑或转弯','Push off or turn right'),down:t('向后起滑或刹车','Push off behind or brake')
  };
  for(const key of $$('.dir-key')){
    const direction=key.dataset.drive,option=choices[direction];
    const text=option?t('滑往'+option.name,'Ski to '+option.en):directions[direction];
    if(key.title!==text){key.title=text;key.setAttribute('aria-label',text);}
    key.classList.toggle('has-exit',!!option);
  }
}
function paintHUD(){
  if(!world?.sim.route)return;
  const s=world.sim,lift=world.liftInfo,r=s.route,info=world.conditions,station=watching()?world.station:null;
  const speed=lift?lift.speed:s.speed;
  $('#speed').textContent=Math.round(speed*3.6);$('#speed-bar').style.width=clamp(speed/28*100,0,100)+'%';
  $('#drop').textContent=station?0:Math.max(0,Math.round(s.startY-(lift?s.ground:s.y)));
  $('#run-distance').textContent=skiDistance(s.travel);
  if(screen==='base')paintDirectionPad();
  paintSplit(s.splits);
  const bare=s.trail?.name?.replace(/[（(].*$/,'');let grade=label(difficultyName[s.trail?.difficulty]||'道外');
  const approach=screen==='run'?s.approach:null;
  if(approach)grade=t('连接道','Connector');
  if(screen==='base')grade=r.finishKind==='training-runout'?t('训练场终点','Training runout'):t('山脚停留','Base area');
  if(station)grade=station.trailhead?t('雪道起点','Trailhead'):station.summit?t('山顶观景','Summit lookout'):t('索道站','Lift station');
  if(lift)grade=t('索道','Lift');
  $('#elevation').textContent=t('海拔 ','Elevation ')+meters(s.y)+' m  ·  '+grade;
  const liftStationName=station?.lift?.meta?.name||station?.lift?.name;
  const trail=station?(station.trailhead?label(r.name):station.guide?label(liftStationName)+t('上站',' upper station'):station.summit?(station.side==='wanlong'?label('红花梁'):t('云顶山顶','Genting summit')):label(liftStationName)):lift?resort(lift.resort)+' · '+label(lift.name):label(bare||'道外');
  $('#trail-name').textContent=screen==='base'?(r.finishKind==='training-runout'?label(r.name)+t('终点',' finish'):resort(r.destination)+t('山脚',' base')):approach?t(approach.name,approach.en):trail;
  $('#look-reset').hidden=!world.looking||!!page;
  $('#station-card').classList.toggle('turned',!!station&&world.looking);
  const d=Math.abs(Math.round(s.slope)),uphill=s.slope<-1.1,dir=lift?(lift.dir>0?t('上行','Ascent'):t('下行','Descent')):'';
  const climbText=s.gear==='run'?(uphill?t('上坡 · 按住加速跑','Uphill · hold to sprint'):null):
    s.autoSkating?t('自动蹬行','Skating'):uphill?t('上坡 · 按住加速蹬行','Uphill · hold accelerate to push'):null;
  $('#gradient').textContent=station?(station.summit?t('山顶停留','At the summit'):t('站台停留','At the station')):lift?dir:t('坡度 ','Grade ')+d+'° · '+(climbText|| (d<9?t('缓坡','Gentle'):d<20?t('中坡','Moderate'):t('陡坡','Steep')));
  $('#progress').textContent=station?'':lift?Math.round(lift.progress*100)+'%':resort(r.destination)+t('方向 · ',' · ')+Math.round(100*s.along/r.length)+'% · '+formatTime(s.elapsed);
  if(approach)$('#progress').textContent=t('通往','Towards ')+t(approach.target,approach.targetEn)+' · '+formatTime(s.elapsed);
  if(screen==='run'&&s.freeSnowfront)$('#progress').textContent=t('山脚自由滑行','Free skiing at the base')+' · '+formatTime(s.elapsed);
  $('#world-clock').textContent=info.clock;$('#weather-name').textContent=$('#weather-compact').textContent=label(info.weatherName)+' · '+label(info.timeName);
  const icon=info.resolvedWeather==='heavy'?'heavy':info.resolvedWeather==='light'?'snow':({day:'sun',noon:'noon',evening:'evening',sunset:'dusk',twilight:'twilight',night:'night',aurora:'aurora',dawn:'dawn'}[info.resolvedTime]||'sun');
  if($('#weather-icon').dataset.icon!==icon){$('#weather-icon').innerHTML=glyph(icon);$('#weather-icon').dataset.icon=icon;}
  const flag=screen==='run'?world.nextFlag:null;
  $('#next-flag').hidden=flag==null;
  if(flag!=null)$('#next-flag').textContent=t('下一面旗 · ','Next flag · ')+Math.round(flag)+' m';
  const near=screen==='run'?world.nearbyStation:null;
  $('#near-lift').hidden=!near;
  $('#recover-piste').hidden=screen!=='run'||!s.recoveryReady;
  if(near)$('#near-lift-label').textContent=label(near.name)+' · '+label('上车');
  if(lift){$('#lift-text').textContent=resort(lift.resort)+' · '+label(lift.name)+' · '+dir+' '+Math.round(lift.progress*100)+'%';$('[data-act="skip-lift"] span').textContent=lift.dir>0?t('直达上站','Skip to upper station'):t('直达下站','Skip to lower station');}
  if(station){
    $('#station-title').textContent=station.trailhead?label(r.name):station.guide?label(liftStationName)+t('上站',' upper station'):station.summit?(station.side==='wanlong'?t('万龙山顶木屋 · 七索上站','Wanlong summit lodge · Lift 7'):t('云顶山脊 · 芍药花道口','Genting ridge · Peony entrance')):resort(station.side)+' · '+label(liftStationName);
    $('#station-note').textContent=station.summit&&!world.looking?
      t('点 ↑ 顺坡起滑 · 拖动环顾','Tap ↑ to ski downhill · drag to look'):
      t('按方向键起滑 · 拖动环顾','Press a direction to ski · drag to look');
    $('#station-ride').textContent=station.end==='top'?t('乘索道下山','Ride lift down'):t('乘索道上行','Ride lift up');
  }
}
function nav(k,txt,cls=''){return '<button data-act="'+k+'" class="'+cls+'" aria-current="'+(page===k)+'">'+txt+'</button>';}
function navMarkup(){
  const item=(k,name,c)=>nav(k,label(name),c);
  if(screen==='home')return '<span class="nav-label">'+t('红花梁 · 山顶','HONGHUALIANG')+'</span>'+button('close-panel',t('回到出发界面','Back to start'),'resume')+'<hr>'+item('rider','角色')+item('companion','伴滑')+item('map','雪场地图')+item('help','操作说明')+item('settings','设置')+nav('records',rankings.title())+(lastPhoto||clip||read(videoKey,[]).length?button('share',t('分享雪场','Share the mountain'),'nav-small'):'')+nav('sources',t('地形资料','Terrain data'),'nav-small');
  const resume=screen==='base'?t('回到山脚','Back to the base'):screen==='trailhead'?t('回到起点','Back to trailhead'):screen==='summit'?t('回到山顶','Back to summit'):screen==='station'?t('回到站台','Back to station'):screen==='lift'?t('继续乘坐','Continue ride'):t('继续滑','Resume descent');
  const results=screen==='base'?nav('finish',t('本趟成绩','Run stats')):'';
  return '<span class="nav-label">'+t('PAUSED · 暂停','PAUSED')+'</span>'+button('close-panel',resume,'resume')+results+item('map','雪场地图')+'<hr>'+item('environment','环境')+(world?.flat?'':item('view','视角'))+item('rider','角色')+item('companion','伴滑')+nav('records',rankings.title())+button('share',t('分享雪场','Share the mountain'),'nav-small')+'<hr>'+item('help','操作说明','nav-small')+item('settings','设置','nav-small')+button('restart',t('回到雪道起点','Return to trailhead'),'nav-small')+button('home',t('回到主界面','Main menu'),'nav-small');
}
function openPanel(k){
  checkpoint();
  recording?.stop();
  if(k==='view'&&world?.flat)k='help';
  if(['map','records'].includes(k)&&!data){ensureData().then(()=>openPanel(k)).catch(()=>openPanel('error'));return;}
  const previousPage=page;if(!previousPage)focusBack=document.activeElement;discardMap();
  page=k;clearInputs();world?.pause(true);sound.update(0,0,document.hidden);
  if(k==='map'&&previousPage!=='map')mapId=(screen==='summit'&&summitChoice)||world?.sim.route?.id||routeId;
  if(k==='map'&&screen==='home')mapId=routeId;
  if(k==='map'&&previousPage!=='map'){
    mapRegion=mapDifficulty='all';mapPicked=false;clearedMarks=null;
  }
  $('#overlay').classList.toggle('lobby-fitting',screen==='home'&&['rider','companion','environment'].includes(k));
  $('#overlay').classList.toggle('scoreboard-page',k==='records');
  $('#overlay').classList.toggle('map-page',k==='map');
  $('#overlay').hidden=false;$('#overlay').setAttribute('role','dialog');$('#overlay').setAttribute('aria-modal','true');
  $('#overlay').setAttribute('aria-label',k==='rider'?t('滑雪装扮','Ski outfit'):k==='companion'?label('伴滑'):k==='environment'?label('环境'):k==='map'?label('雪场地图'):label('设置'));
  $('#hud').hidden=true;$('#pause-nav').innerHTML=navMarkup();renderPanel();
  if(k==='records')rankings.load(recordTab);
  if(!previousPage)$('#panel button')?.focus({preventScroll:true});
}
function closePanel(){
  portraits.hide();
  if(page==='lost'){if(isMiniTool)begin(world?.sim.route?.id,true);else location.reload();return;}
  discardMap();page='';$('#overlay').hidden=true;world?.pause(false);if(screen==='run')tilt.calibrate();hudVisible(inWorld());paintHUD();focusBack?.focus?.({preventScroll:true});
}
function sourceText(){
  if(isMiniTool)return '<p class="credit-text">'+t('部分雪道按雪场图估绘。其余雪道、索道及建筑轮廓 © OpenStreetMap 贡献者（ODbL）。高程来源 Mapzen / AWS Terrain Tiles / USGS。冬季影像来自 Copernicus Sentinel-2，林地参考 ESA WorldCover。建筑材质采用 Poly Haven（CC0）。角色、地标与开场全景为游戏重建。','Some runs are traced from resort maps. Other pistes, lifts and building outlines © OpenStreetMap contributors (ODbL). Elevation: Mapzen / AWS Terrain Tiles / USGS. Winter imagery: Copernicus Sentinel-2. Forest cover: ESA WorldCover. Building materials: Poly Haven (CC0). Riders, landmarks and the opening panorama are game reconstructions.')+'</p>';
  return '<p class="credit-text">'+t('红花梁近区采用 32 米高程网格，外围约 49 公里山地采用 240 米网格。雪道、索道和建筑轮廓来自公开测绘。山丹丹与翠菊花连接两侧雪场。','The local 32 m elevation grid is surrounded by 49 km of mountains sampled at 240 m. Surveyed pistes, lifts and buildings anchor both resorts. Lily and Aster connect the two sides.')+'</p><p class="credit-text">'+t('雪面底色来自 2025 年 1 月 21 日 Sentinel-2 影像，树群分布参考 2021 年土地覆盖。部分线路依据雪场图在地形上估绘，道宽也有估算。人物、地标外观和开场全景为游戏重建。','Snow colour comes from Sentinel-2 imagery of 21 January 2025. Tree placement follows 2021 land cover. Some trails are traced from resort maps and some widths are estimated. The rider, landmark façades and opening panorama are reconstructions.')+'</p><p class="credit-text"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors / ODbL</a> · <a href="./assets/geo/mountain.json" download>'+t('下载雪道数据','Download trail data')+'</a> · <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen / USGS</a> · <a href="https://dataspace.copernicus.eu/" target="_blank" rel="noopener">Copernicus Sentinel-2</a> · <a href="https://esa-worldcover.org/en" target="_blank" rel="noopener">ESA WorldCover</a> · <a href="https://polyhaven.com/license" target="_blank" rel="noopener">Poly Haven / CC0</a> · <a href="./assets/art/credits.txt" target="_blank" rel="noopener">'+t('美术记录','Art credits')+'</a></p>';
}
function companionCredit(){
  return '<p class="credit-text">'+t('猫狗伙伴使用本地模型和蒙皮。柴犬与孟加拉猫的跑姿由游戏驱动骨骼补做。','Companions use imported skinned meshes. The Shiba and Bengal running poses are driven by the game.')+'</p>';
}
function renderPanel(keep=false){
  if(page!=='rider'&&page!=='companion')portraits.hide();
  const p=$('#panel'),scroll=keep?p.scrollTop:0,openDetails=keep&&p.querySelector('.settings-detail')?.open;
  if(page==='view'){
    p.innerHTML=heading('VIEW','视角')+'<div class="view-grid">'+availableViews().map(([id,txt])=>'<button class="view-tile" aria-pressed="'+(prefs.view===id)+'" data-choice="view" data-value="'+id+'">'+viewPicture(id)+'<b>'+label(txt)+'</b>'+(id===prefs.view?tick:'')+'</button>').join('')+'</div><p class="panel-foot">'+t('右上角一键切换第一人称和外部机位。拖动可环顾四周，点指南针回正。','Use the top camera switch for first or third person. Drag to look around and tap the compass to face forward.')+'</p>';
  }else if(page==='environment')p.innerHTML=environmentPanel(prefs,!world?.flat,inWorld()?world?.conditions?.sceneId:null);
  else if(page==='settings')p.innerHTML=settingsPanel(prefs,music.track,sourceText()+companionCredit())+cloudControls();
  else if(page==='help')p.innerHTML=controlsPanel();
  else if(page==='rider'){
    p.innerHTML=fittingRoom();
  }else if(page==='companion'){
    p.innerHTML=companionRoom();
  }else if(page==='map'){
    discardMap();
    const visited=t('已滑过','Skied');
    const regions=seg('mapRegion',[['all',t('全部','All')],['wanlong',resort('wanlong')],['genting',resort('genting')]],mapRegion);
    const landmarks=mapResortPeaks(data).map(p=>
      '<span class="map-landmark" data-map-landmark="'+p.id+'" style="--zone:'+mapResortColors[p.side]+'" aria-label="'+
      t(resort(p.side)+'最高海拔',resort(p.side)+' maximum elevation')+' '+Math.round(p.elevation)+' m" hidden><b>'+Math.round(p.elevation)+' m</b></span>').join('');
    const zoneKey='<div class="map-resort-key" aria-label="'+t('雪场区域颜色','Resort area colours')+'">'+Object.entries(mapResortColors).map(([side,color])=>
      '<span style="--zone:'+color+'"><i></i>'+resort(side)+'</span>').join('')+'</div>';
    const sortTabs=mapSortFields.map(by=>'<button data-choice="mapSort" data-value="'+by+'"></button>').join('');
    const grades=Object.keys(mapTrailColors).filter(d=>data.allRoutes.some(r=>r.difficulty===d));
    const legend=choice('mapDifficulty','all',t('全部','All'),mapDifficulty)+grades.map(d=>
      choice('mapDifficulty',d,'<i class="grade-'+d+'" aria-hidden="true"></i>'+label(difficultyName[d]),mapDifficulty)).join('')+
      '<span class="map-skied-key"><i class="piste-ink" aria-hidden="true">✓</i>'+visited+'</span>';
    const controls=[['zoom-out','minus',t('缩小','Zoom out')],['recenter','compass',t('复位','Reset map')],['zoom-in','plus',t('放大','Zoom in')]];
    p.innerHTML=heading('TRAIL MAP','双雪场',label('雪场地图'))+
      '<div class="map-regions">'+regions+'<p class="piste-progress"></p>'+button('clear-marks','','map-clear')+'</div>'+
      '<div class="map-layout"><div class="map-stage" data-map-mode="loading">'+
      '<canvas id="large-map" tabindex="0" aria-label="'+t('雪山模型，方向键旋转，正负号缩放；键盘选道请使用雪道目录。','Mountain map. Arrow keys orbit, plus and minus zoom. Use the trail list to select a trail with the keyboard.')+'"></canvas>'+
      '<div class="map-stage-flag"><span aria-hidden="true">'+glyph('snow',22)+'</span><div><strong>'+resort('wanlong')+' × '+resort('genting')+'</strong><small class="map-stage-kicker">'+t('一座山 · 两个雪场','ONE MOUNTAIN · TWO RESORTS')+'</small></div></div>'+zoneKey+landmarks+
      '<span class="map-compass" aria-hidden="true"><span>N</span><i class="map-compass-needle">↑</i></span>'+
      '<div class="map-loading" role="status">'+t('正在搭建雪山…','Building the mountain…')+'</div><div class="map-hover" hidden></div>'+
      '<div class="map-tools"><div class="map-legend" role="group" aria-label="'+t('按雪道难度筛选','Filter by trail difficulty')+'">'+legend+'</div><div class="map-zoom">'+controls.map(([act,icon,name])=>'<button data-act="'+act+'" aria-label="'+name+'" title="'+name+'">'+glyph(icon)+'</button>').join('')+'</div></div></div>'+
      '<div class="map-action" id="map-action"></div>'+
      '<section class="map-route-panel" aria-label="'+t('雪道目录','Trail directory')+'"><div class="map-order"><h3>'+t('雪道目录','Trail directory')+'</h3><div class="map-sort-tabs" role="group" aria-label="'+t('雪道排序','Sort trails')+'">'+sortTabs+'</div></div><div class="route-list"></div></section></div>'+
      '<div class="map-foot"><span id="map-help"></span><span class="map-attribution">'+(isMiniTool?'© OpenStreetMap contributors · ODbL':'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>')+' · Mapzen / USGS</span></div>';
    paintMapList();mapAction();mountMap($('.map-stage'));
  }else if(page==='records'){
    for(const nav of $$('#home [data-act="records"], #pause-nav [data-act="records"]'))nav.textContent=rankings.title();
    p.innerHTML=rankings.html(recordTab,activityTotals(activity,pisteProgress.publicPistes));
  }else if(page==='finish'){
    const s=world.sim,r=s.route;
    const lift=data.lifts.find(l=>l.id===r.finishLiftId);
    const place=r.finishKind==='training-runout'?t('训练场减速区','Training runout'):lift?label(lift.name)+t('下站',' base station'):r.destination==='wanlong'?label('万龙雪具大厅')+' · '+label('龙宫酒店'):label('云顶滑雪大厅')+' · '+label('云顶大酒店');
    p.innerHTML=heading('ARRIVAL',r.finishKind==='training-runout'?'终点':'山脚',t('抵达','Arrived at ')+resort(r.destination))+'<p class="finish-summary">'+label(r.name)+'</p><p class="credit-text">'+place+'</p><div class="metrics">'+[[t('滑行距离','Distance'),km(s.travel)],[t('本次用时','Time'),formatTime(s.elapsed)],[t('最高时速','Top speed'),Math.round(s.maxSpeed*3.6)+' km/h']].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div><div class="finish-actions">'+button('lift',glyph('lift',20)+t('乘索道上山','Ride lift up'),'launch')+button('restart',t('再滑一次','Another descent'),'quiet-button')+button('records',rankings.title(),'quiet-button')+button('share',t('分享雪场','Share the mountain'),'quiet-button')+'</div>';
  }else if(page==='sources')p.innerHTML=heading('TERRAIN','资料',t('地形与影像','Terrain and imagery'))+sourceText();
  else{
    const lost=page==='lost',light=lost&&isMiniTool;
    const detail=light?t('三维画面已中断。轻量雪道视图可以继续选道和滑行。','The 3D scene stopped. Use the lightweight trail view to choose trails and ski.'):
      lost?t('图形上下文已中断，重新载入可回到山顶。','The graphics context was interrupted. Reload to return to the summit.'):
      t('雪场资源读取失败，可以重试。','Retry loading the mountain assets.');
    p.innerHTML=heading('HONGHUALIANG','红花梁',t('雪场未能载入','Unable to load the mountain'))+'<div class="recovery"><p class="credit-text">'+detail+'</p>'+button(light?'flat-mode':lost?'reload':'retry',light?t('使用轻量视图','Use lightweight view'):t('重新载入','Reload'),'launch')+'</div>';
  }
  if(page==='rider'||page==='companion')portraits.hydrate();
  if(openDetails&&p.querySelector('.settings-detail'))p.querySelector('.settings-detail').open=true;
  p.scrollTop=scroll;
}
function paintMapList(){
  const order=mapSortFields.includes(prefs.mapSort?.by)?prefs.mapSort:defaultMapSort;
  const names={name:t('名称','Name'),length:t('长度','Length'),drop:t('垂降','Drop'),visited:t('是否滑过','Skied')};
  for(const tab of $$('.map-sort-tabs button')){
    const key=tab.dataset.value,active=key===order.by;
    tab.setAttribute('aria-pressed',String(active));
    const visited=order.descending?t('已滑优先','Skied first'):t('未滑优先','Unskied first');
    tab.textContent=active?(key==='visited'?visited:names[key])+(order.descending?' ↓':' ↑'):names[key];
  }
  const filter=mapRegion==='all'?null:mapRegion;
  const {ridden,total}=pisteProgress.totals(filter),visited=t('已滑过','Skied');
  for(const button of $$('.map-regions [data-choice="mapRegion"]'))button.setAttribute('aria-pressed',String(button.dataset.value===mapRegion));
  for(const button of $$('.map-legend [data-choice="mapDifficulty"]'))button.setAttribute('aria-pressed',String(button.dataset.value===mapDifficulty));
  $('.piste-progress').innerHTML=visited+' <b>'+ridden+' / '+total+'</b> '+t('条雪道','pistes');
  const clear=$('[data-act="clear-marks"]');
  clear.textContent=clearedMarks?t('撤销清除','Undo clear'):t('清除双雪场标记','Clear both resorts’ marks');
  clear.disabled=!clearedMarks&&!pisteProgress.completed.size;
  const routes=data.allRoutes.filter(r=>(!filter||mapRouteSide(r)===filter)&&mapDifficultyMatches(r,mapDifficulty));
  const selectedId=highlightedMapRoute()?.id;
  const ordered=sortedMapRoutes(routes,pisteProgress,order,prefs.language);
  $('.route-list').innerHTML=ordered.map(r=>{
    const badge=mapSkiedBadge(r);
    const region=resort(r.resort)+(r.resort!==r.destination?' → '+resort(r.destination):'');
    return '<button class="route-choice" data-choice="route" data-value="'+r.id+'" aria-pressed="'+(r.id===selectedId)+'"><i class="route-dot grade-'+r.difficulty+'" aria-hidden="true"></i><div><b>'+label(r.name)+badge+'</b><span>'+label(difficultyName[r.difficulty])+' · '+(!filter||r.resort!==r.destination?region+' · ':'')+km(r.pisteDistance??r.length)+' · ↓ '+r.pisteDrop+' m</span></div></button>';
  }).join('')||'<p class="map-empty" role="status">'+t('这里没有符合筛选条件的雪道。','No trails match these filters.')+'</p>';
}
function mapSkiedBadge(route){
  const {ridden,total}=pisteProgress.forRoute(route),visited=t('已滑过','Skied');
  if(!ridden)return '';
  return '<small class="piste-badge">'+(ridden===total?glyph('check',12)+visited:visited+' '+ridden+'/'+total)+'</small>';
}
function resetMapMarks(){
  if(clearedMarks){
    pisteProgress.merge(clearedMarks);clearedMarks=null;
    announce(t('已恢复雪道标记','Piste marks restored'));
  }else{
    // Old saves used the exploration list to reconstruct lifetime visits.
    // Persist that migration before clearing its only original source.
    store(activityKey,activity);
    clearedMarks=pisteProgress.clear();
    clearTimeout(discoveryTimer);discoveryTimer=undefined;discoveryQueue.length=0;$('#piste-discovery').hidden=true;
    announce(t('已清除双雪场的已滑过标记','Cleared skied marks at both resorts'));
  }
  store(pisteKey,pisteProgress.snapshot());large?.draw();paintMapList();mapAction();scheduleCloud(100);
}
function currentMapActions(){
  if(screen==='home'&&!mapPicked)return ['choose'];
  const r=panelRoute();
  if(!mapDifficultyMatches(r,mapDifficulty))return ['choose'];
  const summitExit=screen==='summit'&&r.resort===world.station.side&&Number.isFinite(world.summitHeading(r.id));
  return mapTravelActions(screen,mapPicked||(screen==='summit'&&!!summitChoice),r,world?.sim,summitExit);
}
function mapAction(){
  const r=highlightedMapRoute(),[primary,other]=currentMapActions();
  const text={trailhead:t('前往雪道起点','Visit trailhead'),choose:t('请先点选雪道','Choose a trail first'),
    summit:t('从山顶滑向道口','Ski to the entrance'),resume:t('继续滑行','Resume descent'),
    junction:t('在前方岔口转入','Take the upcoming junction'),join:t('沿此线路滑行','Join this trail')};
  const ready=primary!=='choose';
  const survey=r?.geometrySource==='resort-diagram'?t(' · 雪场图估绘',' · Traced from resort map'):r?.geometrySource==='shared-alignment'?t(' · 共用雪道段',' · Shared piste section'):'';
  const course=r?.pisteDistance?t(' · 滑至终点 ',' · Through to finish ')+km(r.length):'';
  const name=r?label(r.name):t('点地图上的雪道，或从目录选择','Tap a trail on the map or choose from the list');
  $('#map-action').innerHTML='<div class="map-selection" aria-live="polite"><small>'+t('当前选线','SELECTED TRAIL')+'</small><strong class="map-selected-name"></strong>'+
    (r?'<span class="fine">'+label(difficultyName[r.difficulty])+t(' · 垂降 ',' · Drop ')+r.pisteDrop+' m'+course+survey+mapSkiedBadge(r)+'</span>':'')+'</div>'+
    '<div class="map-travel"><button class="launch" data-act="apply-route" '+(ready?'':'disabled')+'>'+text[primary]+'</button>'+
    (other?button('join-map-route',text[other],'quiet-button'):'')+'</div>';
  $('.map-selected-name').textContent=name;
}
function setChoice(kind,v,fromMap=false){
  if(kind==='mapSort'){
    prefs.mapSort=changeMapSort(prefs.mapSort||defaultMapSort,v);save();paintMapList();$('.route-list').scrollTop=0;return;
  }
  if(kind==='mapRegion'){
    if(v===mapRegion)return;
    mapRegion=v;paintMapList();$('.route-list').scrollTop=0;return;
  }
  if(kind==='mapDifficulty'){
    mapDifficulty=v===mapDifficulty?'all':v;
    syncMapSelection();paintMapList();mapAction();$('.route-list').scrollTop=0;return;
  }
  if(kind==='look'){world.lookAroundStation(v);hudVisible(true);paintHUD();return;}
  if(kind==='recordTab'){if(v==='distance'||v==='explored'){recordTab=v;renderPanel();rankings.load(v);}return;}
  if(kind==='route'){
    mapId=v;mapPicked=true;if(screen==='summit')summitChoice=v;
    const route=panelRoute(),side=mapRouteSide(route);
    if(fromMap&&mapRegion!=='all'&&mapRegion!==side){mapRegion=side;paintMapList();}
    for(const el of $$('.route-choice')){
      const active=el.dataset.value===v;
      el.setAttribute('aria-pressed',String(active));
      if(active&&fromMap){
        const list=el.parentElement,top=el.offsetTop;
        if(top<list.scrollTop||top+el.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=top;
      }
    }
    syncMapSelection();mapAction();return;
  }
  if(kind==='companionId'){
    if(v!=='off'&&!companionFor(v))return;
    if(v!=='off'&&prefs.companionId!==v)authorHint();
    prefs.companionId=v==='off'?null:v;
    if(prefs.companionId&&['first','tips'].includes(prefs.view)){
      prefs.view=prefs.outsideView='follow';world?.cameraChanged();
    }
    world?.changeCompanion?.();
    showCameraMode();homeChoices();hudVisible(inWorld());
  }
  else if(Object.prototype.hasOwnProperty.call(setupOptions,kind)){
    if(!setupOptions[kind].some(([id])=>id===v))return;
    const changed=prefs[kind]!==v;
    if(kind==='gender'&&prefs.gender!==v){
      if(chosenSetup.color)prefs.outfits[prefs.gender]=prefs.color;
      chosenSetup.color=prefs.color=fittingColour(v,prefs.outfits);
    }
    if(kind==='color')prefs.outfits[prefs.gender]=v;
    chosenSetup[kind]=v;prefs[kind]=v;
    if(kind==='resort'){sharedRouteId=null;routeId=v+'-classic';}
    else if(changed&&world?.sim.route)world.changeRider();
    homeChoices();
  }
  else if(kind==='artEnabled'||kind==='artScene'){
    if(kind==='artEnabled'){if(v==='on'&&!prefs.artEnabled)authorHint();prefs.artEnabled=v==='on';}
    else if(v==='auto'||artScenes.some(s=>s.id===v))prefs.artScene=v;
    world?.environment();refreshMusic();
  }
  else if(kind==='track'){prefs.track=v;prefs.followMusic=false;prefs.music=true;activateAudio();}
  else if(kind==='assist'){world?.sim.setAssist(v==='on');prefs.assist=v==='on';}
  else if(kind==='variedMoves'){
    prefs.variedMoves=v==='on';save();
    for(const button of $$('#panel [data-choice="variedMoves"]'))button.setAttribute('aria-pressed',String(button.dataset.value===v));
    return;
  }
  else if(kind==='controls'){prefs.controls=v==='on';}
  else{
    prefs[kind]=v;
    if(kind==='view')switchCamera(v);
    if(kind==='time'||kind==='weather'){world?.environment();refreshMusic();}
    if(kind==='quality')world?.graphics();
  }
  save();if(page){renderPanel(true);$$('#panel [data-choice="'+kind+'"]').find(b=>b.dataset.value===v)?.focus({preventScroll:true});}
}
async function enableTilt(){
  const ok=await tilt.enable();prefs.tilt=ok;save();if(page==='settings')renderPanel(true);
}
async function screenFull(){
  try{if(await fullscreen())return;}catch{}
  announce(t('横过手机即可横屏滑行','Rotate your phone for a landscape view.'));
}
function cloudControls(){
  if(!engagementAvailable('cloud'))return '';
  return '<div class="cloud-settings">'+button('sync-cloud',t('同步同账号存档','Sync account save'),'setting-pill')+
    '<small class="score-note">'+(cloudStatus||'')+'</small></div>';
}
function scheduleCloud(delay=60000){
  if(cloudUnavailable||!engagementAvailable('cloud'))return;
  if(cloudTimer&&delay>=60000)return;
  clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>{cloudTimer=null;syncCloud(false);},delay);
}
async function syncCloud(interactive){
  if(cloudBusy){cloudPending=true;return;}
  if(!engagementAvailable('cloud')||(cloudUnavailable&&!interactive))return;
  cloudBusy=true;
  try{
    const rows=await cloudRead();
    cloudUnavailable=false;
    const mine=rows.find(row=>row.content?.device===device);
    const local={...readPisteMarks(read(pisteKey,[])),records:read(recordKey,[]),activity};
    const merged=mergeSkiProgress(local,rows.map(row=>row.content));
    for(const [key,field] of [[recordKey,'records'],[activityKey,'activity']])
      if(JSON.stringify(local[field])!==JSON.stringify(merged[field]))store(key,merged[field]);
    activity=merged.activity;
    if(merged.pistesResetAt!==local.pistesResetAt||JSON.stringify(merged.pistes)!==JSON.stringify(local.pistes)){
      pisteProgress?.merge(merged);
      store(pisteKey,pisteProgress?.snapshot()||readPisteMarks(merged));
      if(clearedMarks&&clearedMarks.pistesResetAt!==merged.pistesResetAt)clearedMarks=null;
      if(page==='map'){large?.draw();paintMapList();mapAction();}
    }
    if((screen==='base'||screen==='lift')&&!page)hudVisible(true);
    const mineOnly=activity.devices[device];
    const content={device,...merged,activity:{...activity,devices:mineOnly?{[device]:mineOnly}:{}}};
    if(JSON.stringify(mine?.content)!==JSON.stringify(content)){
      if(!mine&&cloudWriteUncertain)throw new Error('Waiting for cloud confirmation');
      if(!mine)cloudWriteUncertain=true;
      const result=await cloudWrite(mine?.id,content);
      if(result?.status==='FAILED')cloudWriteUncertain=false;
      if(result?.status!=='SUCCESS')throw new Error('Unconfirmed cloud save');
      cloudWriteUncertain=false;
    }
    cloudStatus=t('已同步雪道进度和成绩','Piste progress and scores synced');
  }catch(error){
    cloudUnavailable=error.errCode===1006||error.errCode===10003;
    cloudStatus=cloudUnavailable?t('云存档暂未开通，本机存档可用','Cloud saves unavailable. Local saves still work.'):
      t('同步暂未确认，本机存档可用','Could not confirm sync. Local saves still work.');
  }finally{
    cloudBusy=false;
    if(page==='settings'||page==='records')renderPanel(true);
    if(interactive)announce(cloudStatus);
    if(cloudPending){cloudPending=false;scheduleCloud();}
  }
}
let cloudWriteUncertain=false;

const videoDialog=()=>$('#video-dialog');
const videoCanvas=()=>$(world?.flat?'#flat-view':'#gl');
let lastPhoto,pendingCapture,saveNoticeTimer,systemSave=false;
const photos=createPhotoEditor(()=>{if(!page)world?.pause(false);},()=>{
  if(!world||!inWorld())return null;
  lastPhoto=capturePhoto(world.photoFrame());return lastPhoto.canvas;
});
function openPhotos(){
  if(!lastPhoto&&!inWorld())return showVideo(clip||read(videoKey,[])[0]);
  if(!videoDialog().hidden)closeVideo();
  try{
    clearInputs();photos.open(lastPhoto?.canvas||world.photoFrame(),inWorld());world?.pause(true);
  }catch{announce(t('无法读取雪场画面','This view could not be captured.'));}
}
function offerSave(item,text){
  if(item.canvas?item!==lastPhoto:item!==clip)return;
  pendingCapture=item;
  const panel=$('#capture-save'),button=panel.querySelector('button');
  panel.querySelector('span').textContent=text;button.textContent=t('保存','Save');button.disabled=false;panel.hidden=false;
  clearTimeout(saveNoticeTimer);
  saveNoticeTimer=setTimeout(()=>{if(pendingCapture===item){pendingCapture=null;panel.hidden=true;}},9000);
}
function clearSave(item){
  if(pendingCapture===item){pendingCapture=null;$('#capture-save').hidden=true;clearTimeout(saveNoticeTimer);}
}
function saveImagePreview(item){
  const panel=$('#save-image-preview');
  panel.querySelector('img').src=item.url;
  $('#save-image-hint').textContent=t('长按图片保存到相册','Press and hold the image to save.');
  panel.hidden=false;panel.querySelector('button').focus();
}
function closeImagePreview(){
  const panel=$('#save-image-preview');panel.hidden=true;panel.querySelector('img').removeAttribute('src');
  $('#tray-photo').focus({preventScroll:true});
}
async function exportCapture(item,manual=false,downloadOnly=false){
  if(!item||item.exporting)return item?.exporting;
  const photo=!!item.canvas,apple=iphoneVideo();
  if(!manual&&apple){offerSave(item,photo?t('照片已拍好','Photo ready'):t('录像已完成','Clip ready'));return;}
  const exporting=(async()=>{
    try{
      if(photo&&isMiniTool&&!photoActions().save){if(manual)saveImagePreview(item);else offerSave(item,t('照片已拍好','Photo ready'));return;}
      if(!photo&&isMiniTool&&!videoSaveAvailable()){
        clearSave(item);announce(t('录像已保留在「分享雪场」，此客户端无法存入本机','Clip available in Share the mountain for this session.'));return;
      }else if(manual&&apple&&!downloadOnly&&(photo?photoActions(item.file).share:canShareVideo(item.file))){
        systemSave=true;await shareVideoFile(item.file);
      }else if(photo&&apple&&!downloadOnly){saveImagePreview(item);}
      else if(photo){await savePhoto(item.url,null,item.name);}
      else if(!item.path){item.path=await saveGameVideo(item.blob,item.name);}
      if(!photo&&isMiniTool&&item.path&&!read(videoKey,[]).some(e=>e.path===item.path)){
        store(videoKey,[{name:item.name,path:item.path,when:new Date().toISOString()},...read(videoKey,[])]);
      }
      clearSave(item);
      if(manual&&apple&&!photo&&!canShareVideo(item.file))announce(mobileVideoInstructions());
      else if(!manual||!(apple&&!downloadOnly))announce(isMiniTool?(photo?t('照片已存入相册','Saved to Photos'):t('录像已存入小工具','Clip saved in this mini-tool')):t('已发起下载','Download started'));
    }catch(error){
      if(manual&&photo&&error?.name!=='AbortError'){clearSave(item);saveImagePreview(item);}
      else if(!manual||error?.name==='AbortError')offerSave(item,photo?t('照片待保存','Photo ready'):t('录像待保存','Clip ready'));
      else offerSave(item,t('保存未完成，可重试','Could not save. Try again.'));
    }finally{systemSave=false;}
  })();
  item.exporting=exporting;
  try{return await exporting;}finally{delete item.exporting;}
}
function takePhoto(){
  if(!inWorld()||!world||page)return;
  try{
    lastPhoto=capturePhoto(world.photoFrame());
    tray=false;paintCameraTray();exportCapture(lastPhoto);
  }catch{announce(t('无法拍摄当前画面，请重试','Could not capture the view. Try again.'));}
}
const recordable=()=>inWorld()&&canRecordGame(videoCanvas());
function paintCameraTray(){
  const holder=screen==='base'?$('#base-media'):watching()||screen==='lift'?$('#station-media'):$('.ride-actions');
  const tools=$('.camera-tray');
  if(tools.parentElement!==holder)holder.prepend(tools);
  $('#tray-tools').hidden=!tray;
  $('#tray-tools [data-act="view"]').hidden=screen==='base';
  const toggle=$('#tray-toggle'),name=screen==='base'?t('拍照与录像','Photo and video'):t('机位、拍照和录像','Camera, photo and video');
  toggle.setAttribute('aria-expanded',String(tray));toggle.setAttribute('aria-label',name);toggle.title=name;
  paintRecordButton();
}

function paintRecordButton(){
  const status=$('#game-record'),control=$('#tray-record');
  const seconds=recording?Math.min(GAME_CLIP_SECONDS,Math.floor((performance.now()-recordStart)/1000)):0;
  status.hidden=!recording;
  control.hidden=!recordable();
  const label=recording?t('停止录像','Stop recording'):t('开始录像','Start recording');
  for(const item of [status,control]){
    item.setAttribute('aria-pressed',String(!!recording));
    item.ariaLabel=label;item.title=label;
  }
  status.querySelector('span').textContent=t('停止','Stop')+' 0:'+String(seconds).padStart(2,'0');
  control.querySelector('span').textContent=recording?t('停止','Stop'):t('录像','REC');
}
const iphoneVideo=()=>!isMiniTool&&appleMobile();
const embeddedAppleVideo=()=>iphoneVideo()&&/wxwork|micromessenger/i.test(navigator.userAgent);
function mobileVideoInstructions(){
  return embeddedAppleVideo()
    ?t('若企业微信无法下载到「文件」，请从右上角「⋯」在 Safari 中打开游戏，再录制并选择「存储视频」。','If this app cannot download the video to Files, open the game in Safari from the ⋯ menu, then record and choose Save Video.')
    :t('可以先下载到「文件」，再打开视频，点分享 →「存储视频」。','Download to Files, then open the video and choose Share → Save Video.');
}
function startVideo(){
  if(page)closePanel();
  if(!recordable()||recording)return;
  recordStart=performance.now();
  activateAudio();
  let audio;
  try{audio=captureGameAudio(sound.ctx,[prefs.music&&prefs.volume>0&&music.gain,prefs.sound&&sound.master]);}catch{}
  try{
    recording=recordGame(videoCanvas(),result=>{
      clearInterval(clockTimer);recording=null;
      if(result){
        if(clip&&viewedClip!==clip)URL.revokeObjectURL(clip.url);
        const timestamp=new Date().toISOString().replace(/[^0-9]/g,'');
        const name='chongli-'+timestamp+'.'+result.extension;
        const file=typeof File==='function'?new File([result.blob],name,{type:result.blob.type}):null;
        clip={...result,url:URL.createObjectURL(result.blob),name,file};
        exportCapture(clip);
        if(!videoDialog().hidden)showVideo(clip);
      }else announce(t('未录到画面，请重试','No video captured. Try again.'));
      paintRecordButton();if(page)renderPanel(true);
    },{audio,mobile:iphoneVideo()||/Android|Mobile/i.test(navigator.userAgent),miniTool:isMiniTool,unlockCanvas:world.lockVideoCanvas()});
    tray=false;paintCameraTray();clockTimer=setInterval(paintRecordButton,250);
  }catch{
    announce(t('当前设备无法录制游戏画面','Game recording is unavailable on this device'));
  }
}
function showVideo(item=clip){
  if(photos.visible)photos.close();
  const dialog=videoDialog(),player=dialog.querySelector('video');
  if(dialog.hidden){clipFocus=document.activeElement;clearInputs();world?.pause(true);}
  if(viewedClip?.url&&viewedClip!==item&&viewedClip!==clip)URL.revokeObjectURL(viewedClip.url);
  viewedClip=item;
  const url=item?.url||item?.path;
  $('#video-title').textContent=t('分享雪场','Share the mountain');
  const photoTab=$('[data-act="share-photos"]');
  photoTab.textContent=t('雪场照片','Photo');photoTab.hidden=!lastPhoto&&!inWorld();
  dialog.querySelector('.share-media-nav strong').textContent=t('滑行录像','Video');
  $('#video-notice').textContent=url?'':t('录完的片段会出现在这里。','Your recorded clips appear here.');
  player.hidden=!url;
  if(url&&player.getAttribute('src')!==url)player.src=url;
  const library=$('#video-library');library.replaceChildren();
  const entries=isMiniTool?read(videoKey,[]):[];
  for(const entry of entries){
    const button=document.createElement('button');button.className='glass-button';
    button.textContent=new Date(entry.when).toLocaleString(prefs.language==='en'?'en-GB':'zh-CN');
    button.onclick=()=>showVideo(entry.path===clip?.path?clip:entry);library.appendChild(button);
  }
  if(clip&&item!==clip){
    const button=document.createElement('button');button.className='glass-button';button.textContent=t('刚录好的片段','Latest clip');
    button.onclick=()=>showVideo(clip);library.prepend(button);
  }
  library.hidden=!library.childElementCount;
  const save=$('[data-act="save-video"]'),publish=$('[data-act="share-video"]'),download=$('[data-act="download-video"]');
  const appleShare=iphoneVideo()&&canShareVideo(item?.file);
  save.hidden=!item?.blob||!!item.path||(!videoSaveAvailable()&&isMiniTool);
  save.textContent=appleShare?t('存入相册','Save to Photos'):isMiniTool?t('保存到小工具','Save to mini-tool'):t('保存视频','Save video');
  publish.hidden=!canPublishVideo(item);
  publish.textContent=isMiniTool?t('发视频笔记','Post video'):t('分享录像','Share video');
  download.hidden=!appleShare;download.textContent=t('下载到文件','Download to Files');
  if(url&&publish.hidden)$('#video-notice').textContent=t('可保存视频后，在常用应用中分享。','Save this video to share it in another app.');
  if(item&&iphoneVideo()&&!appleShare)$('#video-notice').textContent=mobileVideoInstructions();
  const again=$('[data-act="new-video"]');again.hidden=!recordable();again.textContent=t('录新片段','Record another');
  $('[data-act="close-video"]').textContent=t('返回','Back');dialog.hidden=false;
  $('[data-act="close-video"]').focus({preventScroll:true});
}
function closeVideo(){
  const dialog=videoDialog(),player=dialog.querySelector('video');
  dialog.hidden=true;player.pause();player.removeAttribute('src');player.load();
  if(viewedClip?.url&&viewedClip!==clip)URL.revokeObjectURL(viewedClip.url);
  viewedClip=null;if(!page)world?.pause(false);
  if(clipFocus?.offsetWidth)clipFocus.focus({preventScroll:true});
}
async function shareRecording(){
  const item=viewedClip,control=$('[data-act="share-video"]');
  if(!item||control.disabled)return;
  control.disabled=true;
  try{
    if(isMiniTool&&!item.path&&videoSaveAvailable())await exportCapture(item,true);
    await publishVideo(item);
  }catch(error){
    if(error?.name!=='AbortError')$('#video-notice').textContent=t('分享未完成，可重新分享或保存视频。','Could not share. Try again or save the video.');
  }finally{control.disabled=false;}
}

function action(a){
  if(a==='start'||a==='retry')return begin();
  if(a==='flat-mode'&&isMiniTool)return begin(world?.sim.route?.id,true);
  if(a==='fullscreen')return screenFull();
  if(a==='language'){prefs.language=prefs.language==='en'?'zh':'en';save();setupText();$('#pause-nav').innerHTML=navMarkup();renderPanel(true);return;}
  if(a==='sound'){prefs.sound=!prefs.sound;sound.set(prefs.sound);save();refreshSound();if(page==='settings')renderPanel(true);return;}
  if(a==='music'||a==='follow-music'){
    if(a==='music')prefs.music=!prefs.music;
    else{if(prefs.followMusic)prefs.track=music.track.id;prefs.followMusic=!prefs.followMusic;}
    activateAudio();save();renderPanel(true);return;
  }
  if(a==='quality'){const list=['auto','lite','high'];return setChoice('quality',list[(list.indexOf(prefs.quality)+1)%list.length]);}
  if(a==='tilt'){if(!tilt.enabled)return enableTilt();tilt.disable();prefs.tilt=false;save();renderPanel(true);return;}
  if(a==='calibrate'){tilt.calibrate();announce(t('保持当前握姿，正中位置已重设','Hold your phone steady. Centre position reset.'));return;}
  if(a==='close-panel')return closePanel();
  if(a==='pause')return openPanel('view');
  if(a==='tray'){tray=!tray;paintCameraTray();return;}
  if(a==='pov'){switchCamera(prefs.view==='first'?prefs.outsideView:'first');return;}
  if(a==='center-look'){world?.centerLook();if(watching())hudVisible(true);paintHUD();return;}
  if(a==='view'&&inWorld()&&!page){const vs=availableViews().map(([k])=>k);switchCamera(vs[(vs.indexOf(prefs.view)+1)%vs.length]);announce(label(viewNames[prefs.view])+t('视角',' camera'));return;}
  if(['map','help','view','rider','companion','environment','records','settings','sources'].includes(a))return openPanel(a);
  if(a==='finish')return openPanel('finish');
  if(a==='rank-retry')return rankings.load(recordTab,true);
  if(a==='sync-cloud')return syncCloud(true);
  if(a==='home')return home();
  if(a==='reload')return location.reload();
  if(a==='restart'){
    checkpoint();
    if(!world?.sim.route||watching()||screen==='lift')return begin(world?.sim.route.id||routeId);
    const route=data.allRoutes.find(r=>r.id===(world.sim.continuedFrom?.id||world.sim.route.id))||world.sim.route;discardMap();page='';$('#overlay').hidden=true;screen='trailhead';tray=false;recorded=false;
    clearInputs();world.trailhead(route);hudVisible(true);paintHUD();refreshMusic();return;
  }
  if(a==='launch-trail'&&screen==='trailhead')return launch(world.sim.route);
  if(a==='clear-marks')return resetMapMarks();
  if(a==='apply-route'||a==='join-map-route'){
    const r=panelRoute(),mode=currentMapActions()[a==='apply-route'?0:1];
    if(!mode||mode==='choose')return;
    if(mode==='resume')return closePanel();
    if(mode==='summit'){
      const heading=world.summitHeading(r.id);closePanel();pushOff('up',r.id,heading);
    }
    else if(mode==='join'||mode==='junction'){if(world.sim.switchRoute(r)){closePanel();paintHUD();}}
    else return goToMapTrailhead(r);
    return;
  }
  if(a==='zoom-in'||a==='zoom-out'){large?.changeZoom(a==='zoom-in'?1.24:.82);return;}
  if(a==='recenter'){large?.reset();return;}
  if(a==='recover-piste'&&screen==='run'){
    if(!world.recoverToPiste()){announce(t('附近暂未找到安全落点','No clear spot on a nearby piste'));return;}
    clearInputs();routeId=world.sim.route.id;paintHUD();return;
  }
  if(a==='lift'){
    if(!world?.beginRide())return;
    if(screen==='run'&&world.sim.continuedFrom)saveDescent(world.sim);
    if(screen==='run'||screen==='base'){saveActivity(world.sim,true);scheduleCloud(3000);}
    reportDiscoveries(world.sim);showLiftSummary(world.sim);screen='lift';page='';clearInputs();$('#overlay').hidden=true;world.pause(false);hudVisible(true);paintHUD();refreshMusic();return;
  }
  if(a==='skip-lift')return world?.leaveRide();
  if(a==='photo')return takePhoto();
  if(a==='share'||a==='share-photos')return openPhotos();
  if(a==='share-videos')return showVideo(clip||read(videoKey,[])[0]);
  if(a==='share-video')return shareRecording();
  if(a==='save-capture')return exportCapture(pendingCapture,true);
  if(a==='close-save-preview')return closeImagePreview();
  if(a==='record'){
    if(recording){recording.stop();return;}
    return startVideo();
  }
  if(a==='new-video'){closeVideo();if(page)closePanel();return startVideo();}
  if(a==='close-video')return closeVideo();
  if(a==='save-video')return exportCapture(viewedClip,true);
  if(a==='download-video')return exportCapture(viewedClip,true,true);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy||booting||b.disabled)return;
  if(b.dataset.drive){
    if(e.detail===0&&!page&&(screen==='base'||watching()))beginDirection(b.dataset.drive);
    return;
  }
  if(b.dataset.preview)return; // A tap focuses the portrait but is not an orbit gesture.
  if(b.dataset.choice)setChoice(b.dataset.choice,b.dataset.value);
  else if(b.dataset.act)action(b.dataset.act);
  else if(b.dataset.hold==='jump'&&e.detail===0&&screen==='run'&&!page)world.sim.jump();
});
document.addEventListener('dblclick',e=>{
  const choice=e.target.closest('.route-choice');
  if(!choice||busy||booting||page!=='map')return;
  const route=data.allRoutes.find(r=>r.id===choice.dataset.value);
  if(route)goToMapTrailhead(route);
});
document.addEventListener('input',e=>{
  if(e.target.id==='music-volume'){prefs.volume=Number(e.target.value);$('#volume-readout').textContent=prefs.volume+'%';refreshMusic();save();}
});
document.addEventListener('keydown',e=>{
  if(booting||busy||e.altKey||e.ctrlKey||e.metaKey)return;
  if(!$('#save-image-preview').hidden){if(e.code==='Escape'){e.preventDefault();closeImagePreview();}return;}
  if(photos.visible){photos.key(e);return;}
  if(!videoDialog().hidden){
    if(e.code==='Escape'){e.preventDefault();closeVideo();}
    if(e.code==='Tab'){
      const focusable=$$('#video-dialog button, #video-dialog video').filter(b=>b.offsetWidth>0&&!b.disabled);
      const first=focusable[0],last=focusable.at(-1);
      if(first&&((e.shiftKey&&document.activeElement===first)||(!e.shiftKey&&document.activeElement===last))){
        e.preventDefault();(e.shiftKey?last:first).focus();
      }
    }
    return;
  }
  if(e.code==='Tab'&&page){
    const all=$$('#overlay button, #overlay a, #overlay input, #overlay summary').filter(b=>b.offsetWidth>0&&!b.disabled);
    if(all.length&&((e.shiftKey&&document.activeElement===all[0])||(!e.shiftKey&&document.activeElement===all.at(-1)))){e.preventDefault();all[e.shiftKey?all.length-1:0].focus();}return;
  }
  if(e.code==='Escape'){if(e.repeat)return;if(page)closePanel();else if(inWorld())openPanel('view');return;}
  if(e.code==='KeyM'){if(e.repeat)return;if(page==='map')closePanel();else openPanel('map');return;}
  if(page)return;
  if(e.code==='KeyP'){if(!e.repeat)action('photo');return;}
  if(e.code==='KeyB'){if(!e.repeat)action('record');return;}
  if(!inWorld())return;
  if(e.code==='KeyR'||e.code==='KeyV'||e.code==='KeyC'){
    if(!e.repeat){
      if(e.code==='KeyR')action('center-look');
      else if(screen!=='lift')action(e.code==='KeyV'?'pov':'view');
    }
    e.preventDefault();return;
  }
  if(['KeyJ','KeyL','KeyU','KeyO'].includes(e.code)){e.preventDefault();keys.add(e.code);updateInputs();return;}
  const way=keyDirection[e.code];
  if(way&&screen!=='lift'){
    e.preventDefault();if(e.repeat&&!keys.has(e.code))return;
    const atBase=screen==='base';
    if(!e.repeat&&!keys.has(e.code))beginDirection(way);
    if(atBase&&screen==='run'&&(way==='left'||way==='right'))return;
    keys.add(e.code);updateInputs();return;
  }
  if(screen!=='run')return;
  if(['Space','KeyI','KeyK'].includes(e.code))e.preventDefault();
  if(e.code==='Space'){if(!e.repeat&&!holds.has('jump'))world.sim.beginJump();keys.add('Space');updateInputs();return;}
  keys.add(e.code);updateInputs();
});
document.addEventListener('keyup',e=>{const was=keys.delete(e.code);if(was&&e.code==='Space'&&screen==='run'&&!page&&!holds.has('jump'))world.sim.releaseJump();updateInputs();});
$('#video-dialog video').addEventListener('error',()=>{
  if(!videoDialog().hidden)$('#video-notice').textContent=t('当前设备无法预览这段视频。','This device cannot preview this video.');
});
window.addEventListener('pagehide',checkpoint);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){checkpoint();clearInputs();if(inWorld()&&!page&&videoDialog().hidden&&!photos.visible&&!systemSave)openPanel('view');if(busy)restoreRequested=true;sound.update(0,0,true);}
  else if(screen==='home')sound.update(0,0);
  refreshMusic();
});
window.addEventListener('blur',()=>{clearInputs();if(inWorld()&&!page&&!busy&&videoDialog().hidden&&!photos.visible&&!systemSave)openPanel('view');});
for(const b of $$('.dir-key')){
  b.addEventListener('pointerdown',e=>{
    const atBase=screen==='base',way=b.dataset.drive;
    if(page||busy||e.button!==0||!beginDirection(way))return;
    e.preventDefault();
    if(atBase&&screen==='run'&&(way==='left'||way==='right'))return;
    b.setPointerCapture(e.pointerId);drivePointers.set(e.pointerId,way);updateInputs();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,e=>{
    if(drivePointers.delete(e.pointerId))updateInputs();
  });
}
for(const b of $$('[data-hold]')){
  const ids=new Set(),key=b.dataset.hold;
  b.addEventListener('pointerdown',e=>{
    if(screen!=='run'||page||e.button!==0)return;e.preventDefault();b.setPointerCapture(e.pointerId);
    if(key==='jump'&&!ids.size&&!keys.has('Space'))world.sim.beginJump();
    ids.add(e.pointerId);holds.add(key);updateInputs();
  });
  for(const ev of ['pointerup','lostpointercapture','pointercancel'])b.addEventListener(ev,e=>{
    if(!ids.delete(e.pointerId)||ids.size)return;
    const held=holds.delete(key);
    if(key==='jump'&&held&&!keys.has('Space')&&screen==='run'&&!page){if(ev==='pointerup')world.sim.releaseJump();else world.sim.cancelJump();}
    updateInputs();
  });
}
function touchPair(){const [a,b]=[...touches.values()];return a&&b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)}:null;}
function touchStart(e){
  if(page||!videoDialog().hidden||!inWorld()||(e.button!==0&&e.button!==2))return;
  const pad=e.currentTarget.id==='steering',mouse=e.pointerType==='mouse';
  const app=isMiniTool?$('#app'):null,sideways=sidewaysTool();
  const [x,y]=pointerPoint(e,app,sideways);
  const steer=screen==='run'&&(pad||(!mouse&&x<(app?.clientWidth||innerWidth)*.44));
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
  touches.set(e.pointerId,{x,y,startX:x,startY:y,sideways,role:steer?'steer':'look'});
  if(touches.size>=2){
    const fingers=[...touches.values()];
    if(screen==='run'&&fingers.length===2&&fingers[0].role!==fingers[1].role)return;
    for(const pt of fingers)pt.role='look';
    multi=touchPair();drag=trim=0;updateInputs();
  }
}
function touchMove(e){
  const pt=touches.get(e.pointerId);if(!pt||!world)return;
  const app=isMiniTool?$('#app'):null,sideways=sidewaysTool();
  if(sideways!==pt.sideways){touchEnd(e);return;}
  const [x,y]=pointerPoint(e,app,sideways);
  const dx=x-pt.x,dy=y-pt.y;pt.x=x;pt.y=y;
  if(multi&&touches.size>=2){
    const pair=touchPair();
    const mx=pair.x-multi.x,my=pair.y-multi.y;
    world.orbit(mx,my);
    multi=pair;return;
  }
  if(pt.role==='look'){world.orbit(dx,dy);return;}
  const range=Math.max(40,Math.min(app?.clientWidth||innerWidth,app?.clientHeight||innerHeight)*.16);
  drag=clamp((pt.x-pt.startX)/range,-1,1);trim=clamp((pt.startY-pt.y)/range,-1,1);updateInputs();
}
function touchEnd(e){
  const pt=touches.get(e.pointerId);if(!pt)return;
  touches.delete(e.pointerId);multi=multi?touchPair():null;
  if(pt.role==='steer')drag=trim=0;
  updateInputs();
}
for(const el of [$('#gl'),$('#steering')]){
  el.addEventListener('pointerdown',touchStart);el.addEventListener('pointermove',touchMove);
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,touchEnd);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
function finishBoot(){
  device=read(deviceKey,'');
  if(!device){device=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);store(deviceKey,device,{silent:true});}
  activity=mergeSkiProgress({activity:read(activityKey,null),...readPisteMarks(read(pisteKey,[])),records:read(recordKey,[])}).activity;
  store(activityKey,activity,{silent:true});
  applySavedPreferences();routeId=mapId=prefs.resort+'-classic';
  setupText();refreshMusic();booting=false;
  if(isMiniTool){
    $('#boot-status').hidden=true;
    for(const b of $$('[data-start-ready]'))b.disabled=false;
  }
  if(engagementAvailable('cloud'))syncCloud(false);
  if(sharedRouteId)ensureData().then(()=>{const r=data.allRoutes.find(r=>r.id===sharedRouteId);
    if(r){routeId=r.id;prefs.resort=r.resort;homeChoices();}
  }).catch(()=>{});
  if(document.documentElement.dataset.startPanel==='map')openPanel('map');
}
const platformReady=initializePlatform([prefKey,recordKey,pisteKey,videoKey,activityKey,deviceKey,rankSubmissionKey],stage=>{
  announce(stage==='read'?t('无法读取存档，本次仍可滑行','Saved data unavailable. You can still ski.'):
    t('未能确认保存，重新打开后可能丢失本次改动。','Save could not be confirmed. Changes may be lost after reopening.'));
});
if(platformReady)platformReady.then(finishBoot,finishBoot);
else finishBoot();
