import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRider} from '../src/rider.js';
import {avatarGear,companionFor,companionIds,runSpeedLimit} from '../src/pet-config.js';
import {CompanionRun,companionDrawNear} from '../src/pet-companion.js';

test('旧动物存档不能覆盖人物或雪具，伙伴必须显式选择',()=>{
  assert.equal(avatarGear({gear:'run',petId:'malamute'}),'ski');
  assert.equal(avatarGear({gear:'board',petId:'samoyed'}),'board');
  assert.deepEqual(companionIds,['husky','collie','shiba','bengal']);
  for(const id of ['samoyed','malamute','corgi','aussie','labrador','shepherd','constructor','__proto__',null])assert.equal(companionFor(id),null);
  for(const id of companionIds)assert.ok(companionFor(id).height>0);
});

test('加大乌龟垫固定在男孩髋部，壳体跨过裤腰并覆到座位下缘',()=>{
  for(const gear of ['board']){
    const human=createRider({gender:'boy',gear,color:'#ba9041'});
    const pad=human.group.getObjectByName('Green turtle seat cushion');
    assert.equal(pad.parent.name,'Snow pants');
    const position=pad.children[0].geometry.attributes.position;
    const ys=Array.from({length:position.count},(_,i)=>position.getY(i));
    assert.ok(Math.min(...ys)<-.23&&Math.max(...ys)>.34);
    human.setVisibility('first');
    assert.equal(pad.parent.visible,true);
    assert.equal(pad.visible,false);
    human.setVisibility('body');
    assert.equal(pad.visible,true);
    human.dispose();
  }
  const skier=createRider({gender:'boy',gear:'ski'});
  assert.equal(skier.group.getObjectByName('Green turtle seat cushion'),undefined);
  skier.dispose();
  const girl=createRider({gender:'girl',gear:'board'});
  assert.equal(girl.group.getObjectByName('Green turtle seat cushion'),undefined);
  girl.dispose();
});

test('犬只在人物同一侧前后伴跑，追不上高速滑手时不瞬移',()=>{
  const companion=new CompanionRun({height:()=>0});
  const owner={x:0,z:0,mode:'run',speed:5,heading:0};
  let ahead=false,behind=false;
  for(let i=0;i<1100;i++){
    owner.z-=owner.speed/60;
    const dog=companion.update(owner,1/60);
    assert.ok(dog.x>=1.0&&dog.speed<=runSpeedLimit);
    if(dog.z<owner.z-.55)ahead=true;
    if(dog.z>owner.z+.65)behind=true;
  }
  assert.ok(ahead&&behind);
  const before=companion.z;
  owner.speed=25;
  for(let i=0;i<120;i++){
    owner.z-=owner.speed/60;companion.update(owner,1/60);
  }
  assert.ok(before-companion.z<=runSpeedLimit*2&&companion.distance>12);
});

test('伴跑狗在前方减速等待回头，主人靠近后在同一侧跟上',()=>{
  const dog=new CompanionRun({height:()=>0}),owner={x:0,z:0,mode:'run',speed:5,heading:0};
  const tick=(count)=>{
    for(let i=0;i<count;i++){
      owner.z-=owner.speed/60;dog.update(owner,1/60);
      assert.ok(dog.x>=1.0);
    }
  };
  tick(270);
  assert.ok(dog.z<owner.z-.85);
  owner.speed=.1;
  tick(88);
  assert.equal(dog.waiting,true);
  assert.ok(dog.speed<.07&&Math.abs(dog.ownerGaze)>.75);
  const stopped=dog.z;
  tick(55);
  assert.ok(Math.abs(dog.z-stopped)<.03);
  owner.speed=3.45;
  tick(110);
  assert.equal(dog.waiting,false);
  assert.ok(dog.speed>2.6);
});

test('猫选择更近的伴跑线，速度受该模型上限约束',()=>{
  const cat=new CompanionRun({height:(x,z)=>x*.01+z*.03});
  cat.configure(companionFor('bengal'));
  const owner={x:0,z:0,mode:'run',speed:12,heading:0};
  assert.ok(cat.update(owner,0).x<1.35);
  for(let i=0;i<180;i++){
    owner.z-=owner.speed/60;cat.update(owner,1/60);
    assert.ok(cat.x>=1&&cat.speed<=7.9&&cat.y===cat.data.height(cat.x,cat.z));
  }
});

test('主人减速时，位于前方的伙伴不会因目标越过航向接缝而左右摆头',()=>{
  const owner={x:0,z:0,mode:'run',speed:5,heading:0};
  for(const id of ['bengal','husky','collie']){
    const target=companionFor(id);
    const headings=[-.01,.01].map(dx=>{
      const pet=new CompanionRun({height:()=>0});pet.configure(target);pet.update(owner,0);
      pet.x=pet.gap+dx;pet.z=-1.9;pet.speed=4;
      return pet.update(owner,1/30).heading;
    });
    assert.ok(Math.abs(headings[0]-headings[1])<.015,headings);
  }
});

test('距离在裁切边界附近波动时，伙伴不会逐帧消失又出现',()=>{
  let shown=true;
  for(const range of [35,36,37,35.5,38.7,36.8]){shown=companionDrawNear(range,shown);assert.ok(shown);}
  assert.equal(companionDrawNear(39.1,shown),false);
  assert.equal(companionDrawNear(36,false),false);
  assert.ok(companionDrawNear(34.9,false));
});
