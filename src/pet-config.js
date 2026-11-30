// One companion at a time. Body sizes are measured in the skier's world metres.
export const companions=Object.freeze({
  husky:{name:'幼年哈士奇',english:'Husky puppy',height:.65,pace:8.6,autoKph:25,behavior:"scout",head:/^head_07$/,tail:/^tail/i,feet:/^foot_[fb][LR]_/,sole:.026},
  collie:{name:'边境牧羊犬',english:'Border collie',height:.68,pace:11.5,autoKph:32,behavior:"close",gap:1.24,head:/^SKEL_Head_/,tail:/^SKEL_L?R?_?Tail0/i,feet:/^SKEL_[LR]_(Finger00|Toe0)_/,sole:.016},
  shiba:{name:'柴犬',english:'Shiba Inu',height:.61,pace:9.1,autoKph:27,behavior:"wide",gap:2.36,head:/^head_jnt/,tail:/^tail/i,feet:/^[LR][BF]_toes_jnt/,sole:.020,gait:'shiba'},
  bengal:{name:'孟加拉猫',english:'Bengal cat',height:.40,pace:7.9,autoKph:22,behavior:"shoulder",head:/^Head_M_/,tail:/^Tail0_M_/,feet:/^(Fingers1|Toes1)_[RL]_/,sole:.020,gait:'bengal'},
});
export const companionIds=Object.freeze(Object.keys(companions));
export const companionFor=id=>Object.prototype.hasOwnProperty.call(companions,id)?companions[id]:null;
const fastestDogKph=Math.max(...Object.values(companions).filter(p=>p.behavior!=='shoulder').map(p=>p.autoKph));
export function companionAutoPace(id,shouldered=false){
  const pet=companionFor(id);
  return (shouldered&&pet?.behavior==='shoulder'?fastestDogKph:pet?.autoKph??0)/3.6;
}
export const avatarGear=opts=>opts?.gear==='board'?'board':'ski';
export const runSpeedLimit=11.8;
