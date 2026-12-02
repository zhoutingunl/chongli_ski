const chineseNumber='一二三四五六七八九';

export function liftNumber(name) {
  const match=/^(\d{1,2}|[一二三四五六七八九十]{1,2})\s*索/.exec(name);
  if(!match)return '';
  if(Number.isInteger(+match[1]))return match[1];
  const [first,second]=match[1];
  if(first==='十')return String(10+(second?chineseNumber.indexOf(second)+1:0));
  return String(chineseNumber.indexOf(first)+1);
}

// Ecosign notes the 2017 six-passenger detachable bubble chair. The equipment
// register names it Genting Secret Garden Lift 22 (6-CLD/B).
export function chairCapacity(id) {
  return id==='w678934778'?6:4;
}
