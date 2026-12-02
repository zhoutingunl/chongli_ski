const yawById = {'wanlong-lodge':-2.92,'wanlong-hall':.17,'genting-lodge':1.72,'genting-hall':-1.86};
const skiHallWallZ = 6.04;

// The ski-facing wall of the mapped Genting Grand is its long straight edge.
// Keep the existing facade origin along that edge, but take its bearing and
// the hotel plan from the same outline used by the collision index.
export function landmarkPlacement(landmark,heightAt) {
  const {x,z,id,footprint}=landmark,y=heightAt(x,z)-.04;
  const fallback={x,y,z,yaw:yawById[id]??0};
  if(id!=='genting-hall'||!footprint||footprint.length<4)return fallback;
  let edge, span=0;
  for(let i=0;i<footprint.length;i++){
    const a=footprint[i],b=footprint[(i+1)%footprint.length],dx=b[0]-a[0],dz=b[1]-a[1];
    const d=Math.hypot(dx,dz);
    if(d>span){span=d;edge={a,dx:dx/d,dz:dz/d};}
  }
  if(span<100)return fallback;
  let {a,dx,dz}=edge;
  const side=footprint.reduce((sum,[px,pz])=>sum-(px-a[0])*dz+(pz-a[1])*dx,0);
  if(side>0){dx=-dx;dz=-dz;}
  const fx=-dz,fz=dx;
  const shift=(x-a[0])*fx+(z-a[1])*fz-skiHallWallZ;
  const ox=x-shift*fx,oz=z-shift*fz;
  return {x:ox,y,z:oz,yaw:Math.atan2(-dz,dx),
    plan:footprint.map(([px,pz])=>[(px-ox)*dx+(pz-oz)*dz,(px-ox)*fx+(pz-oz)*fz]),
    localGround:(px,pz)=>heightAt(ox+px*dx+pz*fx,oz+px*dz+pz*fz)-y};
}

// Clip the plan against one half-plane, preserving the mapped exterior edges.
export function clipHotelPlan(plan,axis,limit,lower) {
  const result=[];
  const delta=p=>(p[axis]-limit)*(lower?1:-1);
  for(let i=0;i<plan.length;i++){
    const a=plan[i],b=plan[(i+1)%plan.length],da=delta(a),db=delta(b);
    if(da<=0)result.push(a);
    if(da*db<0){
      const t=da/(da-db);
      result.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
    }
  }
  return result;
}
