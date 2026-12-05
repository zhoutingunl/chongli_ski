// Stable colour keys keep saved preferences usable. Each key selects a complete outfit
// tailored to the rider, in jacket, contrast panel, trousers and helmet order.
export const colourKeys = ['#aa5536', '#ba9041', '#597b78', '#476d91', '#c5c3b6', '#85447c',
  '#ff5b32', '#173b42', '#eef0ed', '#911e44', '#edbb3d', '#164f9c'];
export const riderRoles = ['male', 'female', 'boy', 'girl'];
const signatureColour = {male:'#476d91', female:'#aa5536', boy:'#ba9041', girl:'#597b78'};
export function fittingColour(role, remembered) {
  const key = remembered?.[role];
  return colourKeys.includes(key) ? key : signatureColour[role];
}
const looks = {
  male: [
    ['砖红','Brick red','#ad5338','#edc685','#2b3037','#313842'],
    ['琥珀棕','Amber brown','#aa772b','#efcf88','#302e32','#393e44'],
    ['松绿','Pine green','#366d64','#c5ded1','#263c40','#344347'],
    ['深蓝','Dark blue','#235392','#d4def0','#242c39','#333d4a'],
    ['浅灰','Light grey','#b7b9ac','#474e54','#333941','#505966'],
    ['深紫','Dark purple','#66375d','#efb878','#303244','#343246'],
    ['亮橙','Signal orange','#ed6132','#233d51','#2b3740','#dd4e2f'],
    ['蓝灰','Slate blue','#496176','#c9e9e2','#24353d','#bee1dd'],
    ['雪白','Snow white','#e8ece5','#202838','#435364','#344251'],
    ['深红','Oxblood','#8b273e','#e8c084','#243b4b','#7d2943'],
    ['亮黄','Signal yellow','#e9b636','#283142','#292d3d','#e8b336'],
    ['墨黑','Ink black','#29272d','#e5e6ea','#8d929c','#29272d']
  ],
  female: [
    ['玫红','Rose','#cd6585','#fff0ec','#f6edea','#fff4ee'],
    ['杏橙','Apricot','#df9466','#fff1d8','#f0e7dc','#fff5e2'],
    ['湖青','Teal','#4e9d9e','#fff6e9','#edeef0','#fcf8ee'],
    ['蓝紫','Periwinkle','#647dbd','#ecf2ff','#eceef9','#f2f3ff'],
    ['灰紫','Dusty lilac','#b5a1b7','#fff6ef','#f3e9ef','#fff8ef'],
    ['莓红','Raspberry','#a14368','#ffdae5','#f1e6ed','#fbe4ec'],
    ['珊瑚橙','Coral','#e98669','#854436','#283849','#f3bca3'],
    ['深绿','Forest green','#226056','#d6e5a2','#eaeddd','#285047'],
    ['暖白','Ivory','#eee6d8','#c28265','#6c4740','#9e6b57'],
    ['绛红','Crimson','#b54059','#f5d5c2','#352d45','#f1c3ba'],
    ['浅黄','Butter yellow','#f2cf79','#ede7bb','#455d59','#f1cd71'],
    ['深蓝','Midnight blue','#30395f','#c1ccd9','#56516f','#303855']
  ],
  boy: [
    ['橙色','Orange','#ef7637','#294d8c','#263952','#236baf'],
    ['荧光黄','Neon yellow','#d2e83d','#265db1','#263552','#2467b6'],
    ['松石绿','Turquoise','#168e9a','#e7e442','#193c56','#d0df35'],
    ['钴蓝','Cobalt blue','#235bba','#d6e439','#222f49','#d5dd32'],
    ['冰蓝','Ice blue','#8eb9d4','#fa8c40','#243954','#3176b1'],
    ['亮紫','Violet','#783ea0','#cce449','#203047','#bfe33d'],
    ['亮红','Signal red','#d62d4e','#eff5f0','#222e44','#d62d4e'],
    ['青绿','Blue-green','#2b7870','#b7bdf2','#1d3545','#a8c6ed'],
    ['雪白','Snow white','#edf0f3','#316e9e','#203955','#397cad'],
    ['深蓝','Navy','#283754','#fd7248','#324564','#ef6948'],
    ['芥末黄','Mustard yellow','#eab334','#b34524','#334250','#e7a835'],
    ['炭黑','Charcoal','#33343f','#a388da','#52457b','#9f78ce']
  ],
  girl: [
    ['浅粉','Light pink','#f8dfe5','#eb95b6','#9a6eb2','#eb86ac'],
    ['奶杏','Cream apricot','#fae9d1','#ebb093','#a57da8','#f8a6a6'],
    ['薄荷绿','Mint','#d3efdf','#92d6c1','#a27cb9','#f39abd'],
    ['天蓝','Sky blue','#dceaf7','#a3c8e5','#9d81c5','#e792b6'],
    ['淡紫','Soft lilac','#ede2f6','#caacd9','#9c6cb2','#f39ebf'],
    ['莓紫','Berry lilac','#eac2e6','#a968b5','#73548f','#df86b8'],
    ['珊瑚红','Coral red','#ff7c78','#ffd5bd','#5b4c78','#e75472'],
    ['湖蓝','Lagoon blue','#60c8d4','#fcf3df','#3d7291','#49b7c3'],
    ['珍珠白','Pearl white','#f2f4ef','#c890bd','#5b607d','#c6aad1'],
    ['玫紫','Magenta','#c94d88','#efb4ce','#513f6e','#e95d9d'],
    ['柠檬黄','Lemon yellow','#edde68','#faf6d2','#3a5485','#e4c850'],
    ['皇家蓝','Royal blue','#3d68c6','#f7adc2','#403e70','#8eaae6']
  ]
};
export function outfitFor(gender, key) {
  const row = looks[gender] || looks.male;
  const index = colourKeys.indexOf(key);
  const [colour, englishColour, coat, accent, pants, helmet] = row[index < 0 ? 0 : index];
  return {colour, englishColour, coat, accent, pants, helmet};
}
