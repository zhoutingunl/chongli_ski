const bearing=(a,b)=>Math.atan2(b.x-a.x,a.z-b.z);
const turn=(from,to)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));
const directions=['up','right','down','left'];

export function baseChoice(plan){
  const {target,targetEn,endDistance}=plan.approach;
  const end=Math.min(plan.length,endDistance);
  const distances=[Math.min(13,end*.76)];
  if(end>25)distances.push(Math.min(34,end-5));
  if(end>67)distances.push(59);
  const marks=distances.map(along=>{
    const f=plan.frame(along),reader=plan.frame(Math.max(0,along-13)),ahead=plan.frame(Math.min(end,along+5));
    const heading=bearing(reader,f);
    return {position:[f.x,f.z],heading,turn:turn(heading,bearing(f,ahead)),
      distance:Math.hypot(f.x-reader.x,f.z-reader.z)};
  });
  return {plan,name:target,en:targetEn,difficulty:plan.difficulty,heading:plan.frame(0).angle,marks};
}

// Physical pad keys are relative to where the skier is looking. If two outlets
// fall under one key, use the straighter one; rotating reveals the other key.
export function baseDirections(options,facing){
  const keys={},angles={};
  for(const option of options){
    const delta=turn(facing,option.heading),sector=Math.round(delta/(Math.PI/2));
    const key=directions[(sector+4)%4],offset=Math.abs(delta-sector*Math.PI/2);
    if(!keys[key]||offset<angles[key]){keys[key]=option;angles[key]=offset;}
  }
  return keys;
}
