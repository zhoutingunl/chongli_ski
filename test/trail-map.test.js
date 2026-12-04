import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {Raycaster,Vector3} from 'three';
import {namedTrailhead,prepareMountain} from '../src/mountain.js';
import {buildSnowIsland} from '../src/mountain-map-snow.js';
import {mapDifficultyMatches,mapElevationScale,mapEventScope,mapLiftMarkers,mapPistes,mapResortPeaks,mapRouteSide,mapSelectionPaths,mapTapHandler,mapTerrainPoints,nearestMapPiste,placeMapLiftPins,sampleMapPath,skiedMapPiste} from '../src/piste-map-data.js';

const data=prepareMountain(JSON.parse(readFileSync(new URL('../public/assets/geo/mountain.json',import.meta.url),'utf8')));

test('索道图标按实测线路的长度中点布置，避开海拔牌和彼此重叠',()=>{
  assert.equal(mapLiftMarkers(data).length,data.lifts.length);
  const [lift]=mapLiftMarkers({lifts:[{id:'corner',name:'转角索道',points:[[0,0],[2,0],[2,18]]}]});
  assert.deepEqual(lift,{id:'lift-corner',name:'转角索道',x:2,z:8,length:20});
  const marks=[{id:'open',x:160,y:100},{id:'close',x:170,y:100},{id:'peak',x:210,y:80},{id:'border',x:4,y:100}];
  const placed=placeMapLiftPins(marks,[{x:210,y:100,offset:0,visible:true}],300,200);
  assert.deepEqual(placed.filter(p=>p.visible).map(p=>p.id),['open']);
});

test('万龙与云顶的公众雪道均可直接选点，共用滑出段不作为道口选区',()=>{
  const byId=new Map(mapPistes(data).map(p=>[p.route.id,p]));
  for(const entry of data.trailCatalog){
    const {route,points}=byId.get(entry.routeId);
    assert.deepEqual(points,route.points.slice(route.primaryStartIndex,route.primaryEndIndex+1),route.name);
  }
  // Connectors are selectable as pistes, not duplicated by full itineraries.
  assert.ok(byId.has('genting-piste-6k')&&byId.has('genting-piste-6l'));
  assert.ok(!byId.has('wanlong-to-genting')&&!byId.has('genting-to-wanlong'));
});

test('难度筛选不会绘制其他等级的当前选线或联滑段，已滑过仍按原难度筛选',()=>{
  const easy=data.allRoutes.find(r=>r.id==='wanlong-piste-1');
  const crossing=data.allRoutes.find(r=>r.id==='wanlong-to-genting');
  assert.ok(skiedMapPiste({forRoute:()=>({ridden:1,total:1})},easy));
  assert.ok(!skiedMapPiste({forRoute:()=>({ridden:0,total:0})},easy));
  assert.ok(!skiedMapPiste({forRoute:()=>({ridden:1,total:2})},crossing));
  assert.equal(mapDifficultyMatches(easy,'easy'),true);
  assert.equal(mapDifficultyMatches(easy,'intermediate'),false);
  assert.equal(mapSelectionPaths(easy,'intermediate'),null);
  assert.deepEqual(mapSelectionPaths(easy,'easy'),{main:easy.points.slice(easy.primaryStartIndex,easy.primaryEndIndex+1)});
  assert.equal(mapSelectionPaths(easy,'all').connection,easy.points);
  assert.equal(mapSelectionPaths(crossing,'intermediate'),null);
  assert.equal(mapSelectionPaths(crossing,'all').main,crossing.points);
  const hidden=new Set(['intermediate','advanced']);
  assert.equal(mapDifficultyMatches(easy,hidden),true);
  assert.equal(mapDifficultyMatches(crossing,hidden),false);
  assert.deepEqual(mapSelectionPaths(easy,hidden),{main:easy.points.slice(easy.primaryStartIndex,easy.primaryEndIndex+1)});
  assert.equal(mapSelectionPaths(easy,new Set()).connection,easy.points);
});

test('同一片山体覆盖两侧雪道，三维线位采样使用可见雪面的相同三角网格',()=>{
  const ray=new Raycaster(),down=new Vector3(0,-1,0);
  const island=buildSnowIsland(data),points=mapTerrainPoints(data);
  assert.ok(points.every(p=>island.inside(...p)));
  assert.equal(island.terrain.length,1,'single surface, with no raised pedestal geometry');
  const {position:vertices,color}=island.terrain[0].geometry.attributes;
  let flat=0,warm=0,cool=0;
  for(let i=0;i<vertices.count;i++){
    assert.ok(vertices.getY(i)>=0);
    const r=color.getX(i),g=color.getY(i),b=color.getZ(i);
    if(vertices.getY(i)===0){
      flat++;
      assert.ok(r>.79&&r<g&&g<=b,'the surrounding plain remains bright and subtly blue, never green');
    }
    if(r-g>.1)warm++;
    if(b-r>.18)cool++;
  }
  assert.ok(flat>vertices.count*.08,'the outer slopes reach a flat ground band');
  assert.ok(Math.min(warm,cool)>vertices.count*.03,'both resort tints remain readable');
  assert.equal(mapElevationScale,4);
  for(let i=0;i<points.length;i+=47){
    const [x,z]=points[i],placed=island.point(x,z),origin=placed.clone().addScaledVector(down,-5);
    ray.set(origin,down);
    const result=ray.intersectObjects(island.terrain,false)[0];
    assert.ok(result&&Math.abs(result.point.y-placed.y)<1e-5,`${x}, ${z}`);
  }
  const ridge=data.landmarks.find(p=>p.id==='wanlong-summit');
  for(const hall of data.landmarks.filter(p=>p.kind==='hall')){
    const relief=island.point(ridge.x,ridge.z).y-island.point(hall.x,hall.z).y;
    const actual=(data.height(ridge.x,ridge.z)-data.height(hall.x,hall.z))*.001;
    assert.ok(Math.abs(relief/actual-mapElevationScale)<.25,hall.id);
  }
});

test('雪道包围区内没有雪道的旁峰也会削平，雪道口和底站的垂降保留',()=>{
  const data={allRoutes:[{points:[[-650,-280],[650,-280]]},{points:[[-650,280],[650,280]]}],
    lifts:[],landmarks:[],height:(x,z)=>1600+(650-x)*.22+460*Math.exp(-(x*x+z*z)/90**2)};
  const island=buildSnowIsland(data);
  const sidePeak=island.point(0,0).y,trail=island.point(0,280).y;
  assert.ok(sidePeak<trail,'unskied peak should be below the ski face');
  const drop=island.point(-650,280).y-island.point(650,280).y;
  assert.ok(Math.abs(drop-1300*.22*.004)<.09);
});

test('海拔标签只用每个雪场已绘雪道的最高值',()=>{
  const peaks=mapResortPeaks(data);
  assert.deepEqual(peaks.map(p=>p.id).sort(),['genting-peak','wanlong-peak']);
  for(const peak of peaks){
    assert.equal(peak.elevation,data.height(peak.x,peak.z));
    for(const {route,points} of mapPistes(data))if(mapRouteSide(route)===peak.side)
      for(const [x,z] of points)assert.ok(peak.elevation>=data.height(x,z));
  }
});

test('只有连续点击同一条雪道才直达道口，拖动和空白会取消手势',()=>{
  const events=[],taps=mapTapHandler(r=>events.push('pick:'+r.id),r=>events.push('open:'+r.id));
  const a={id:'a'},b={id:'b'}, at=(time,x=0)=>({clientX:x,clientY:0,pointerType:'touch',timeStamp:time});
  taps.tap(a,at(10));taps.tap(b,at(110));taps.reset();taps.tap(b,at(200));taps.tap(null,at(210));
  taps.tap(b,at(220));taps.tap(b,at(350,8));
  assert.deepEqual(events,['pick:a','pick:b','pick:b','pick:b','open:b']);
});

test('地图移除手势监听时不依赖旧 WebView 缺失的 signal 选项',()=>{
  const target=new EventTarget(),{listen,clear}=mapEventScope(target);
  let calls=0;
  const wheel=()=>target.dispatchEvent(new Event('wheel',{cancelable:true}));
  listen('wheel',event=>{calls++;event.preventDefault();},{passive:false});
  assert.equal(wheel(),false);
  clear();clear();
  assert.equal(wheel(),true);
  assert.equal(calls,1);
});

test('直达金莲花时在可见道口停下，不从前接雪段出发',()=>{
  const route=data.allRoutes.find(r=>r.id==='genting-piste-6d'),line=namedTrailhead(route,data);
  assert.ok(route.primaryStartIndex>0);
  assert.notDeepEqual(line.points[0],route.points[0]);
  assert.deepEqual(line.points,route.points.slice(route.primaryStartIndex));
  assert.equal(line.id,route.id);
  assert.equal(line.legs[0].startIndex,0);
  assert.equal(line.pisteDrop,route.pisteDrop);
});

test('屏幕选道支持缩小后的窄道、同位时更近的雪道和背面遮挡',()=>{
  const back={id:'back'},front={id:'front'};
  const pistes=[{route:back,points:[{x:0,y:0,z:.5},{x:20,y:0,z:.5}]},
    {route:front,points:[{x:0,y:0,z:.2},{x:20,y:0,z:.2}]}];
  assert.equal(nearestMapPiste(pistes,10,6,8),front);
  assert.equal(nearestMapPiste(pistes,10,12,8),null);
  assert.equal(nearestMapPiste(pistes,10,6,8,p=>p.route!==front),back);
  const sampled=sampleMapPath([[0,0],[0,0],[200,0],[210,40]]);
  assert.deepEqual(sampled.at(-1),[210,40]);
  assert.ok(sampled.slice(1).every(([x,z],i)=>Math.hypot(x-sampled[i][0],z-sampled[i][1])<=20));
});
