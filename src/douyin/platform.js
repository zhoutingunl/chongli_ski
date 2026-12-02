export const isMiniTool=true,motionSupported=false;
export const fullscreen=async()=>false;
export class TiltSteering {
  enabled=false;
  value=0;
  calibrate(){}
  disable(){}
  async enable(){return false;}
}

const localKey=key=>key.replace(/^ridgeline\./,'ridgeline.douyin.');
const memory=new Map();
let onIssue;
export async function initializePlatform(keys,notify){
  onIssue=notify;
  for(const key of keys){
    try{
      const data=localStorage.getItem(localKey(key));
      if(data!==null)memory.set(key,JSON.parse(data));
    }catch{notify('read');}
  }
}
export const read=(key,fallback)=>memory.get(key)??fallback;
export async function store(key,value,{silent=false}={}){
  memory.set(key,value);
  try{localStorage.setItem(localKey(key),JSON.stringify(value));return true;}
  catch{if(!silent)onIssue?.('write');return false;}
}
export async function loadData(name){
  if(!['mountain','horizon'].includes(name))throw new Error('未知地形资源');
  const value=window.ridgelineTerrain?.[name];
  if(!value)throw new Error('雪场数据加载失败');
  return value;
}
export function loadForestImage(url){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.addEventListener('load',()=>resolve(image),{once:true});
    image.addEventListener('error',reject,{once:true});
    image.src=url;
  });
}
export const engagementAvailable=()=>false,authorHintAvailable=()=>false;
export const publicRank=async()=>null,publicRanks=async()=>null,submitRankScore=async()=>null;
export const cloudRead=async()=>null,cloudWrite=async()=>null;
export function gameVibration(){}
