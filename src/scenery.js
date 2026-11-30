import {blendColor,roseAlpenglow} from './environment.js';

// In display order: visible from the piste first, then lookout and rarer conditions.
// The automatic itinerary takes the same catalogue in geographical order below.
export const trialRouteId='wanlong-classic';
export const cloudFloor=1830,cloudRoof=1870;
const natural='nature',art='art';
function scene(id,group,name,en,time,weather,note,english,look='ridge'){
  return {id,group,name,en,time,weather,note,english,look};
}
export const scenery=[
  scene('gold',natural,'日照金山','Alpenglow','sunset','clear','看对面山脊的最后一道暖光和背阴沟。','Compare the last warm ridge with the shaded gullies.'),
  scene('monet',art,'莫奈雪境','Impressionist snow','day','clear','近松枝头的粉杏色积雪，和脚下蓝紫阴影里的短笔触呼应。','Look for apricot snow on the boughs and broken lilac brushwork under the skis.'),
  scene('ink',art,'水墨崇礼','Chongli in ink','day','light','近松浓墨，远山淡墨。可在岔口检查雪上道名。','Dark pines fade into ink-wash ridges. Check the lettering at a fork.'),
  scene('rose',natural,'粉金霞光','Rose alpenglow','sunset','clear','云边映成粉金色，背阳的雪坡留着淡紫的天光。','Peach light on the cloud rims and violet skylight across the shaded snow.','sun'),
  scene('cloudsea',natural,'云海穿行','Through the cloud sea','evening','clear','云层在海拔 1,830–1,870 米。山顶俯看，滑过玉龙道时穿云。','Look down from the ridge, then cross the 1,830–1,870 m cloud deck on Jade Dragon.'),
  scene('cloudbreak',natural,'云隙光','Cloudbreak','day','clear','看云隙投下的光斑沿坡移动，远近林带随之明暗。','Watch breaks in the clouds send moving pools of light across the snow and trees.'),
  scene('starry',art,'梵高星空','Painted starry night','night','clear','树梢卷向一侧；钴蓝笔触从雪坡延伸到旋转的星空。','Curled boughs and cobalt strokes on the piste echo the swirls around the stars.','stars'),
  scene('woodblock',art,'浮世绘雪国','Snow-country woodcut','day','light','看分色的山坡、深蓝松枝和山脊上的细墨边。','Look for printed colour blocks, indigo branches and fine ridge rims.'),
  scene('galaxy',art,'星河之下','Beneath the Milky Way','night','clear','抬头沿星河寻找明亮星云和中间断续的暗尘带。','Trace the luminous galactic arm and its broken dark dust lane.','galaxy'),
  scene('mineral',art,'千里江山','Blue-green mountains','evening','clear','脚下仍是白雪，远坡由石绿过渡到石青，向阳脊略带赭金。','White foreground snow gives way to malachite, azurite and ochre ridges.'),
  scene('dust',natural,'钻石尘','Diamond dust','day','clear','在阳光侧面看悬浮冰晶，停在山顶也能看到。','Face across the sun to see drifting ice crystals, even at a standstill.','crystals'),
  scene('spindrift',natural,'晴天吹雪','Sunny spindrift','day','clear','迎风坡肩扬起薄薄雪羽，雪羽贴地流过。','Loose snow streams close to the surface and lifts off exposed crests.'),
  scene('moon',natural,'月光滑雪','Moonlit descent','night','clear','背向灯池看银蓝色雪肩，抬头可见月盘。','Turn away from the lamps to see silver-blue snow shoulders and the moon.','moon'),
  scene('squall',natural,'阵风暴雪','Passing snow squall','day','heavy','一阵迎风雪过去后，前方林带会重新露出来。','Watch the treeline disappear and return as a gust passes.'),
  scene('halo',natural,'日晕与幻日','Halo and sundogs','day','clear','朝太阳看约 22° 日晕，两侧与太阳同高处有亮斑。','Face the sun to find the 22° halo and two bright sundogs at solar elevation.','sun')
];
export const sceneById=new Map(scenery.map(s=>[s.id,s]));
export const artScenes=scenery.filter(s=>s.group===art);
export const ART_ROTATION_MIN=22,ART_ROTATION_MAX=32;
// From the summit to the valley; the cloud deck spans 59–66% on the reference line.
export const stops=[
  [0,'gold'],[.034,'rose'],[.070,'ink'],[.13,'monet'],[.195,'spindrift'],[.25,'halo'],
  [.303,'mineral'],[.365,'dust'],[.422,'cloudbreak'],[.49,'woodblock'],
  [.56,'cloudsea'],[.673,'squall'],[.735,'moon'],[.794,'starry'],[.864,'galaxy']
];
export class SceneryTrial {
  constructor(){this.close();}
  close(){
    this.active=false;this.id=scenery[0].id;this.frozen=false;this.original=false;
    this.tree=false;this.hasTree=false;this.fromThirdLift=false;this.touring=false;this.example=false;this.sky=false;this.route=null;this.fraction=0;
  }
  enter(route,touring=false,along=0){
    this.close();this.active=true;this.frozen=true;this.route=route;this.touring=touring;this.example=touring;
    this.advance(along);
  }
  select(id){
    if(!sceneById.has(id))return;
    this.id=id;this.touring=false;this.original=false;
    if(this.preset.group!=='art')this.tree=false;
  }
  step(direction){
    const n=scenery.length,index=scenery.findIndex(s=>s.id===this.id);
    this.select(scenery[(index+direction+n)%n].id);
  }
  advance(along){
    if(!this.active||!this.route?.length||!Number.isFinite(along))return false;
    this.fraction=Math.max(this.fraction,Math.min(1,along/this.route.length));
    if(!this.touring)return false;
    let id=stops[0][1];
    for(const [threshold,next] of stops){if(this.fraction<threshold)break;id=next;}
    if(this.id===id)return false;
    this.id=id;return true;
  }
  get preset(){return sceneById.get(this.id);}
}
// Keep both comparison frames in identical light. Only an explicit preview can
// override a manually chosen time or weather; nothing here writes preferences.
export function trialClimate(trial,opts,climate){
  if(!trial?.active)return climate.sample(opts.time,opts.weather);
  const p=trial.preset;
  const time=trial.example||opts.time==='auto'?p.time:opts.time;
  const weather=trial.example||opts.weather==='auto'?p.weather:opts.weather;
  const base=climate.sample(time,weather);
  if(trial.original)return base;
  return applyScene(base,p.id);
}

function applyScene(base,id){
  const e={...base,sceneId:id};
  const gust=.5+.5*Math.sin(e.elapsed*.57+.9*Math.sin(e.elapsed*.19));
  switch(id){
    case 'rose':return ['dawn','evening','sunset'].includes(e.resolvedTime)?roseAlpenglow(e,1):e;
    case 'gold':if(e.sunAmount>.35)e.sun=0xffaa51;break;
    case 'cloudbreak':e.cloud=Math.max(e.cloud,.64*e.sunAmount);e.sky=blendColor(e.sky,0x405f83,e.sunAmount);break;
    case 'moon':e.lampAmount*=1-.70*e.nightAmount;e.ambient*=1-.07*e.nightAmount;break;
    case 'monet':e.fog=blendColor(e.fog,0xd8bac8,.54*e.sunAmount);break;
    case 'mineral':e.fog=blendColor(e.fog,0xb9bd9b,.38*e.sunAmount);break;
    case 'woodblock':e.fog=blendColor(e.fog,0xacb4b3,.42*e.sunAmount);break;
    case 'ink':e.fog=blendColor(e.fog,0xdadbd3,.46*e.sunAmount);break;
    case 'spindrift':e.wind=Math.max(e.wind,.63+.27*gust);break;
    case 'squall':
      e.sceneStrength=e.snowAmount;
      e.wind=Math.max(e.wind,gust*.96*e.snowAmount);
      e.density*=1+e.snowAmount*(gust*.92-.43);
      e.snowAmount*=.58+.42*gust;break;
    case 'starry':case 'galaxy':
      e.cloud*=1-.74*e.starAmount;
      e.fog=blendColor(e.fog,id==='starry'?0x253e7b:0x17253e,e.nightAmount*.64);
      break;
  }
  return e;
}

const daylight=new Set(['dawn','day','noon','evening','sunset']);
const lowSun=new Set(['dawn','evening','sunset']);
const nightSky=new Set(['night','aurora']);
export function seasonalScenes(time,weather){
  if(weather==='heavy')return ['squall'];
  if(weather!=='clear')return [];
  if(nightSky.has(time))return ['moon'];
  if(!daylight.has(time))return [];
  if(lowSun.has(time))return time==='sunset'?['gold','rose','cloudsea']:['rose','cloudsea'];
  return ['cloudbreak','cloudsea','dust','spindrift','halo'];
}

// Natural phenomena stay tied to weather and light. Auto art has its own
// timer, measured from the moment that style started, not the time-of-day slot.
export function createSceneryDirector(random=Math.random){
  const rolls=new Map();
  let visit,rotation=null;
  function pick(key,choices,chance){
    if(!rolls.has(key)){
      const r=random(),i=Math.min(choices.length-1,Math.floor(r/chance*choices.length));
      rolls.set(key,choices.length&&r<chance?choices[i]:null);
      if(rolls.size>28)rolls.delete(rolls.keys().next().value);
    }
    return rolls.get(key);
  }
  return (prefs,climate)=>{
    const chosen=prefs.artEnabled&&sceneById.get(prefs.artScene);
    const explicit=chosen?.group===art?chosen:null;
    const time=explicit&&prefs.time==='auto'?explicit.time:prefs.time;
    const base=climate.sample(time,prefs.weather);
    if(visit!==base.visitId){visit=base.visitId;rolls.clear();rotation=null;}
    if(!prefs.artEnabled||explicit)rotation=null;
    if(explicit)return applyScene(base,explicit.id);
    const when=base.resolvedTime,weather=base.resolvedWeather;
    if(prefs.artEnabled){
      const pool=nightSky.has(when)?['starry','galaxy']:lowSun.has(when)||when==='twilight'?
        ['mineral','ink','monet']:['monet','ink','woodblock','mineral'];
      const now=base.skiSeconds;
      if(!rotation||now>=rotation.until||!pool.includes(rotation.id)){
        const eligible=pool.filter(id=>id!==rotation?.id);
        const id=eligible[Math.min(eligible.length-1,Math.floor(random()*eligible.length))];
        const duration=ART_ROTATION_MIN+(ART_ROTATION_MAX-ART_ROTATION_MIN)*random();
        rotation={id,until:now+duration};
      }
      return applyScene(base,rotation.id);
    }
    if(prefs.time!=='auto'&&prefs.weather!=='auto')return base;
    const stamp=base.stageKey??when;
    const id=pick('weather|'+stamp+'|'+weather,seasonalScenes(when,weather),weather==='heavy'?.75:.59);
    return id?applyScene(base,id):base;
  };
}

const radianceFields=['sky','horizon','fog','sun','hemi','ground','treeTint','cloudColor'];
const weatherFields=['roseLight','light','ambient','density','exposure','cloud','nightAmount','auroraAmount','starAmount','sunAmount','moonAmount','snowAmount','wind','lampAmount'];

// A moving tour passes through neutral material while its two light rigs blend.
// A frozen comparison always uses the exact endpoint, even mid-transition.
export function blendScenery(previous,next,fraction){
  if(fraction>=1)return next;
  if(fraction<=0)return previous;
  const k=fraction*fraction*(3-2*fraction);
  const frame={...next,sceneId:k<.5?previous.sceneId:next.sceneId,sceneStrength:Math.abs(2*k-1)*((k<.5?previous:next).sceneStrength??1)};
  for(const field of radianceFields)frame[field]=blendColor(previous[field],next[field],k);
  for(const field of weatherFields)frame[field]=previous[field]+(next[field]-previous[field])*k;
  for(const field of ['dir','sunDir','moonDir']){
    const d=next[field].map((v,i)=>previous[field][i]+(v-previous[field][i])*k);
    const length=Math.hypot(...d);
    frame[field]=length>.001?d.map(v=>v/length):next[field];
  }
  if(frame.snowAmount>.005&&frame.resolvedWeather==='clear')frame.resolvedWeather='light';
  return frame;
}
