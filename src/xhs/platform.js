export const isMiniTool = true;
export const motionSupported = false;
export const fullscreen = () => Promise.resolve(false);

// Touch is the input method in the tool. The native sensor reports angular
// velocity, whereas the browser steering model needs an absolute tilt.
export class TiltSteering {
  enabled = false;
  value = 0;
  calibrate() {}
  disable() {}
  enable() { return Promise.resolve(false); }
}

const memory = new Map();
const writable = new Set();
const writes = new Map();
let version,userDataPath,onStorageIssue,browserPreview=false;

const sdk = () => window.xhs?.miniTool;
export const authorHintAvailable=()=>!browserPreview&&!!sdk();
const launchInfo = () => window.xhs?.launchOptions?.miniToolEnv;
const allows = (minimum, ...methods) => version >= minimum &&
  methods.every(name => typeof sdk()?.[name] === 'function');
function deadline(task, timeout = 1500) {
  let timer;
  const result = Promise.race([task, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Container response timed out')), timeout);
  })]);
  return result.then(value=>{clearTimeout(timer);return value;},error=>{clearTimeout(timer);throw error;});
}
function clientVersion(build) {
  return /^[1-9]\d{6,}$/.test(String(build)) && Number.isSafeInteger(Number(build))
    ? Math.floor(Number(build) / 1000) : null;
}
function placeControls(info) {
  if (!info) return;
  const {safeArea, menuButtons, gestureArea, windowWidth, windowHeight} = info;
  const visible = rect => rect?.width > 0 && rect.height > 0;
  const buttons = visible(menuButtons?.capsule) ? [menuButtons.capsule]
    : [menuButtons?.back, menuButtons?.me, menuButtons?.share].filter(visible);
  const bottomOfButtons = buttons.reduce((bottom, rect) => Math.max(bottom, rect.bottom || 0), 0);
  const edges = {
    top: Math.max(safeArea?.top || 0, bottomOfButtons + (buttons.length ? 8 : 0)),
    right: safeArea && Number.isFinite(windowWidth) ? windowWidth - safeArea.right : 0,
    bottom: safeArea && Number.isFinite(windowHeight) ? windowHeight - safeArea.bottom : 0,
    left: Math.max(safeArea?.left || 0, visible(gestureArea) ? gestureArea.right : 0)
  };
  // The landscape wrapper reserves physical edge space outside the app.
  const {style}=document.documentElement;
  for (const [edge, pixels] of Object.entries(edges)) {
    if (Number.isFinite(pixels))style.setProperty('--tool-host-'+edge, Math.max(0,pixels)+'px');
  }
}

function restore(key,data){
  if(data!==null&&typeof data!=='string')throw new Error('Invalid cache response');
  // On iOS a missing key resolves successfully with an empty string.
  if(data!==null&&data!=='')memory.set(key,JSON.parse(data));
  writable.add(key);
}

export async function initializePlatform(keys, storageIssue) {
  onStorageIssue = storageIssue;
  // Only the standalone HTML wrapper sets this marker. Never fall back to
  // browser storage after a native read failure in the actual container.
  browserPreview=window.ridgelineLocalPreview===true&&!sdk();
  if(browserPreview){
    let failed=false;
    for(const key of keys){
      try{restore(key,window.localStorage.getItem(key));}catch{failed=true;}
    }
    if(failed)storageIssue('read');
    return;
  }
  placeControls(launchInfo()?.windowInfo);
  version = clientVersion(launchInfo()?.buildVersion);
  userDataPath=launchInfo()?.userDataPath;
  if ((version===null||!userDataPath)&&typeof sdk()?.getLaunchOptions==='function') {
    try {
      const {miniToolEnv} = await deadline(sdk().getLaunchOptions(), 650);
      version=clientVersion(miniToolEnv?.buildVersion)??version;
      userDataPath=miniToolEnv?.userDataPath||userDataPath;
      placeControls(miniToolEnv?.windowInfo);
    } catch {}
  }
  if (allows(9490, 'getWindowInfo')) {
    let debounce, request = 0;
    const update = async () => {
      const attempt = ++request;
      try {
        const info = await deadline(sdk().getWindowInfo());
        if (attempt === request) placeControls(info);
      } catch {}
    };
    requestAnimationFrame(update);
    window.addEventListener('resize', () => {
      clearTimeout(debounce);
      debounce = setTimeout(update, 130);
    });
  }

  if (!allows(9460, 'getStorage', 'setStorage')) return;
  const restored=await Promise.all(keys.map(async key => {
    try {
      const result=await deadline(sdk().getStorage({key}),1400);
      if(result?.errMsg&&result.errMsg!=='getStorage:ok')throw new Error('Cache read unconfirmed');
      restore(key,result?.data);
      return true;
    } catch { return false; }
  }));
  if(restored.some(ok=>!ok))storageIssue('read');
}

export const read = (key, fallback) => memory.has(key) ? memory.get(key) ?? fallback : fallback;
export function store(key,value,{silent=false}={}){
  memory.set(key,value);
  const failed=()=>{if(!silent)onStorageIssue?.('write');return false;};
  if(!writable.has(key))return Promise.resolve(failed());
  const data=JSON.stringify(value);
  if(browserPreview){
    try{window.localStorage.setItem(key,data);return Promise.resolve(true);}
    catch{return Promise.resolve(failed());}
  }
  // Queue native writes in order. A caller can be notified of a late reply
  // without allowing its pending write to overwrite a newer value.
  const task=(writes.get(key)||Promise.resolve()).then(async()=>{
    const result=await sdk().setStorage({key,data});
    if(result?.errMsg!=='setStorage:ok')throw new Error('Cache write unconfirmed');
  });
  const settled=task.catch(()=>{});
  writes.set(key,settled);
  const confirmation=deadline(task,2200).then(()=>true,failed);
  settled.then(()=>{if(writes.get(key)===settled)writes.delete(key);});
  return confirmation;
}

const canWriteClip=()=>!!userDataPath&&allows(9490,'writeFile','appendFile','getFileStorageInfo','unlink');
export const videoSaveAvailable=()=>canWriteClip()||allows(9490,'writeTempFile','saveFile');
async function tempVideo(blob){
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);
  });
  const {filePath}=await sdk().writeTempFile({data});
  if(!filePath)throw Error('Temporary video unavailable');
  return filePath;
}
export async function saveGameVideo(blob,name){
  if(!videoSaveAvailable())throw new Error('Video storage is unavailable');
  const api=sdk();
  if(!canWriteClip()){
    const {savedFilePath}=await api.saveFile({tempFilePath:await tempVideo(blob)});
    if(!savedFilePath)throw Error('Video save unconfirmed');
    return savedFilePath;
  }
  const filePath=userDataPath+'/'+name;
  const {writeChunkMaxBytes,limitBytes,usedBytes}=await deadline(api.getFileStorageInfo(),5000);
  if(!Number.isSafeInteger(writeChunkMaxBytes)||writeChunkMaxBytes<4||
    (limitBytes>0&&usedBytes+blob.size>limitBytes))throw new Error('Video storage is full');
  const chunkSize=Math.min(192000,Math.floor(writeChunkMaxBytes/4)*3);
  try{
    for(let at=0;at<blob.size;at+=chunkSize){
      const part=blob.slice(at,at+chunkSize);
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=reject;reader.readAsDataURL(part);
      });
      const method=at?'appendFile':'writeFile';
      const result=await api[method]({filePath,data,encoding:'base64'});
      if(result?.writtenBytes!==part.size)throw new Error('Incomplete video write');
    }
    return filePath;
  }catch(error){
    await deadline(api.unlink({filePath}),2000).catch(()=>{});
    throw error;
  }
}

const dataScripts = new Map();
export function loadData(name) {
  if (dataScripts.has(name)) return dataScripts.get(name);
  if (!['mountain','horizon'].includes(name)) return Promise.reject(new Error('未知地形资源'));
  const task = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const finish = (value) => {
      clearTimeout(timer);
      script.remove();
      if (value) resolve(value); else reject(new Error('雪场数据加载失败'));
    };
    const timer = setTimeout(() => finish(null), 12000);
    script.onload = () => {
      const value = window.ridgelineTerrain?.[name];
      if (value) delete window.ridgelineTerrain[name];
      finish(value);
    };
    script.onerror = () => finish(null);
    script.src = './assets/geo/'+name+'-data.js';
    document.head.append(script);
  }).catch(error => { dataScripts.delete(name); throw error; });
  dataScripts.set(name, task);
  return task;
}

export function loadForestImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

const cloudCollection='ski_progress_v1';
export function engagementAvailable(type){
  if(type==='ranking')return allows(9510,'submitScore','getRankList','getMyRank');
  if(type==='cloud')return allows(9510,'queryCloudStorage','addCloudStorage','updateCloudStorage');
  return false;
}
export async function publicRanks(board){
  const [list,mine]=await deadline(Promise.all([
    sdk().getRankList({board,period:'all'}),sdk().getMyRank({board,period:'all'})
  ]),6000);
  return {rows:list.data,mine};
}
export const publicRank=board=>deadline(sdk().getMyRank({board,period:'all'}),6000);
export const submitRankScore=(board,score)=>deadline(sdk().submitScore({board,score}),6000);
export async function cloudRead(){
  const api=sdk(),rows=[];
  let cursor;
  do{
    const reply=await deadline(api.queryCloudStorage({collection:cloudCollection,limit:40,...(cursor?{cursor}:{})}),6500);
    if(!Array.isArray(reply.items))throw new Error('Invalid cloud response');
    rows.push(...reply.items);
    cursor=reply.nextCursor;
  }while(cursor);
  return rows;
}
export async function cloudWrite(id,content){
  const params={collection:cloudCollection,items:[id?{id,content}:{content}]}, api=sdk();
  const result=await (id?api.updateCloudStorage(params):api.addCloudStorage(params));
  return result?.data?.[0];
}
export function gameVibration(type){
  if(allows(9500,'vibrateShort'))Promise.resolve().then(()=>sdk().vibrateShort({type})).catch(()=>{});
}

export function photoActions(){
  const direct=allows(9530,'share'),note=typeof sdk()?.postNote==='function';
  return {share:direct?'image':note?'note':null,note:direct&&note,save:typeof sdk()?.saveImageToPhotosAlbum==='function'};
}
export async function sharePhoto(image,file,asNote=false){
  if(!asNote&&photoActions().share==='image')return sdk().share({type:'image',image_resource:image});
  return sdk().postNote({pageType:'photo_publish',mediaInfo:{image_resources:[{url:image}]}});
}
export async function savePhoto(image){
  const api=sdk();
  const path=image.length>1000000&&typeof api.writeTempFile==='function'?(await api.writeTempFile({data:image})).filePath:image;
  return api.saveImageToPhotosAlbum({filePath:path});
}

export const canPublishVideo=video=>!!video&&typeof sdk()?.postNote==='function'&&
  (!!video.path||videoSaveAvailable()||typeof sdk()?.writeTempFile==='function');
export async function publishVideo(video){
  let path=video.path;
  if(!path&&video.blob&&typeof sdk()?.writeTempFile==='function'){
    path=await tempVideo(video.blob);
  }
  if(!path)throw Error('Video file unavailable');
  return sdk().postNote({pageType:'video_publish',mediaInfo:{video_resources:{video_url:path}}});
}
