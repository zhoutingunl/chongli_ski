import {parseCompanionRig} from '../packed-companion.js';

export async function loadCompanionAsset(id){
  const rig=window.ridgelineRigs?.[id];
  if(!rig)throw new Error('伴跑模型未加载');
  return parseCompanionRig(id,rig);
}
