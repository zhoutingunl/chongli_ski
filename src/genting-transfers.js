// The surveyed lift terminals stay in place. The coarse DEM does not resolve
// the connecting aprons. These short, groomed lines approximate the skiable
// crossings beside the stations, without moving the cable or the ski trails.
const links=[
  {from:'w678934779',to:'w469396094',points:[[2153,-11],[2099,-78]],fall:6.5,width:33},
  {from:'w469396094',to:'w469393393',points:[[1578,-296],[1520,-320]],fall:4.8,width:30},
];
const blend=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

export function gentingTransfers(lifts,height){
  const byId=new Map(lifts.map(lift=>[lift.id,lift]));
  return links.flatMap(link=>{
    const from=byId.get(link.from),to=byId.get(link.to);
    if(!from||!to)return [];
    const [a,b]=link.points,[x,z]=a,dx=b[0]-x,dz=b[1]-z,length=Math.hypot(dx,dz);
    const {width,fall}=link, cap=22, start=-cap,end=length+cap;
    const ux=dx/length,uz=dz/length;
    const y=(height(...a)+height(...b)+fall)*.5;
    const offset=width+cap;
    return [{...link,id:'genting-transfer-'+from.name[0]+'-'+to.name[0],
      name:'滑向'+to.name,en:'Ski to Lift '+to.name[0],target:to.name+'下站',targetEn:'Lift '+to.name[0]+' lower station',
      kind:'transfer',x,z,dx:ux,dz:uz,start,end,width,length,
      bounds:{minX:Math.min(x,b[0])-offset,minZ:Math.min(z,b[1])-offset,maxX:Math.max(x,b[0])+offset,maxZ:Math.max(z,b[1])+offset},
      reliefAt(px,pz){
        const vx=px-x,vz=pz-z,along=vx*ux+vz*uz,side=Math.abs(vz*ux-vx*uz);
        const mask=blend((width-side)/(width-8))*blend((along-start)/cap)*blend((end-along)/cap);
        if(mask===0)return null;
        const target=y-fall*along/length;
        return {relief:(target-height(px,pz))*mask,strength:mask};
      }}];
  });
}
