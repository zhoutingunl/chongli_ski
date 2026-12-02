import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CompanionRun,companionDrawNear} from '../src/pet-companion.js';
import {companionFor} from '../src/pet-config.js';

const flat={height:()=>0};
const owner=speed=>({x:0,y:0,z:0,heading:0,speed,onTrail:true,mode:'run'});
const sample=(id,data=flat,random=()=>.3)=>{
  const a=new CompanionRun(data,random);a.configure(companionFor(id));return a;
};
function drive(pet,human,n,step=1/60,observe=()=>{}){
  for(let i=0;i<n;i++){
    human.z-=human.speed*step;
    pet.update(human,step);observe(pet,human,i);
  }
}

test('雪道内外来回切换时，仍在镜头里的伴跑动物不会跳到滑手身边',()=>{
  for(const id of ['shiba','husky','collie','bengal'])for(const dt of [1/60,1/24,.085]){
    const pet=sample(id),human=owner(20);
    human.onTrail=false;
    for(let elapsed=0;pet.distance<19&&elapsed<7;elapsed+=dt)drive(pet,human,1,dt);
    assert.ok(pet.distance>=19&&companionDrawNear(pet.distance,true),JSON.stringify({id,dt,distance:pet.distance}));
    const before=pet.distance;
    let x=pet.x,z=pet.z;
    human.onTrail=true;human.speed=4;
    drive(pet,human,Math.ceil(13/dt),dt,()=>{
      assert.ok(Math.hypot(pet.x-x,pet.z-z)<=pet.pace*dt+1e-8,JSON.stringify({id,dt,x,z,now:[pet.x,pet.z]}));
      assert.ok(companionDrawNear(pet.distance,true),JSON.stringify({id,dt,distance:pet.distance}));
      x=pet.x;z=pet.z;
    });
    assert.ok(pet.distance<Math.min(9.6,before*.65),JSON.stringify({id,dt,before,distance:pet.distance}));
  }
});

test('已经跑出渲染范围的伙伴减速后从远处跑回，不在身边重新生成',()=>{
  const pet=sample('bengal'),human=owner(20);
  drive(pet,human,280);
  assert.ok(pet.distance>39);
  human.speed=1.75;
  let shown=false,x=pet.x,z=pet.z;
  drive(pet,human,60*14,1/60,()=>{
    assert.ok(Math.hypot(pet.x-x,pet.z-z)<=pet.pace/60+1e-8);
    if(!shown&&companionDrawNear(pet.distance,shown)){
      assert.ok(pet.distance>34.5);
      shown=true;
    }
    x=pet.x;z=pet.z;
  });
  assert.ok(shown&&pet.distance<4);
});

test('遇到树墙的柴犬从开阔的另一侧跑回雪道，不穿障碍物',()=>{
  const data={height:(x,z)=>x*.03+z*.01,obstacles:{contact:(x,z)=>x>.86&&z<-3}};
  const pet=sample('shiba',data),human=owner(6.5);
  human.onTrail=false;
  drive(pet,human,36);
  human.onTrail=true;
  let x=pet.x,z=pet.z;
  drive(pet,human,900,1/60,()=>{
    assert.ok(Math.hypot(pet.x-x,pet.z-z)<=pet.pace/60+1e-8);
    assert.ok(!data.obstacles.contact(pet.x,pet.z));
    assert.equal(pet.ground,data.height(pet.x,pet.z));
    x=pet.x;z=pet.z;
  });
  assert.ok(pet.side===-1&&pet.distance<5.5,JSON.stringify({side:pet.side,distance:pet.distance,x:pet.x,z:pet.z}));
});

test('急转和调头不把伴跑动物一下子推到另一侧',()=>{
  const pet=sample('collie'),human=owner(5);
  drive(pet,human,150);
  const x=pet.x,z=pet.z;
  assert.ok(pet.distance<2);
  human.heading=Math.PI;
  pet.update(human,1/60);
  assert.ok(Math.hypot(pet.x-x,pet.z-z)<=pet.pace/60+1e-8);
});

test('猫在高速时连续上肩，临界速度不来回弹跳，落地才恢复跑姿',()=>{
  const cat=sample('bengal'),human=owner(5.24);
  const states=[];
  const tick=(frames,speed,onFrame=()=>{})=>{
    human.speed=speed;
    drive(cat,human,frames,1/60,()=>{
      const socket={x:cat.side*.26,y:1.11,z:human.z+.03};
      const lastY=cat.y;
      cat.rideShoulder(human,socket,1/60);
      if(states.at(-1)!==cat.shoulderMode)states.push(cat.shoulderMode);
      assert.ok(Math.abs(cat.y-lastY)<.09);
      onFrame(socket);
    });
  };
  tick(180,19/3.6);
  assert.equal(cat.shoulderMode,'ground');
  tick(15,22/3.6);
  assert.equal(cat.shoulderMode,'ground');
  tick(100,21/3.6);
  tick(120,5.6,socket=>{
    assert.deepEqual([cat.x,cat.y,cat.z],[socket.x,socket.y,socket.z]);
    assert.equal(cat.speed,0);
  });
  human.airborne=true;tick(68,3.4);assert.equal(cat.shoulderMode,'perched');
  human.airborne=false;tick(120,3.4);
  assert.equal(cat.y,0);assert.ok(cat.speed>2.9);
  assert.deepEqual(states,['ground','up','settle','perched','down','ground']);
});

test('边牧只在低速横穿，过人滑行线时全程提前三米以上',()=>{
  const collie=sample('collie'),human=owner(1.65);
  let crossings=0,glances=0;
  let lastSign=1;
  drive(collie,human,60*16,1/60,()=>{
    const sign=Math.sign(collie.x);
    if(lastSign!==sign){
      assert.ok(human.z-collie.z>3);crossings++;
    }
    lastSign=sign;
    if(collie.ownerGaze!==null)glances++;
  });
  assert.ok(crossings>=1&&glances>180);
  const fast=sample('collie'),rider=owner(7.8);
  drive(fast,rider,60*15,1/60,()=>{
    assert.equal(fast.cross,null);
    assert.ok(fast.x>1&&fast.x<1.6);
  });
});

test('成人先抓住衣袖再往上爬，站稳前经历落爪阶段',()=>{
  const cat=sample('bengal'),human=owner(22/3.6);
  const states=[];
  drive(cat,human,170,1/60,()=>{
    const anchor={x:.23,y:1.52,z:human.z};
    const grip={x:.38,y:1.28,z:human.z+.045};
    cat.rideShoulder(human,anchor,1/60,0,{adult:true,grip});
    if(states.at(-1)!==cat.shoulderMode)states.push(cat.shoulderMode);
    if(cat.shoulderMode==='grip')assert.equal(cat.y,grip.y);
    if(cat.shoulderMode==='climb')assert.ok(cat.y>=grip.y&&cat.y<=anchor.y+.006);
    if(cat.shoulderMode==='perched')assert.equal(cat.y,anchor.y);
  });
  assert.deepEqual(states,['ground','up','grip','climb','settle','perched']);
});

test('幼年哈士奇前探后缓慢收速，一边走一边回看',()=>{
  for(const step of [1/30,1/60]){
    const husky=sample('husky'),human=owner(25/3.6);
    let ahead=0,slow=0,restarted=false,last=0;
    drive(husky,human,Math.ceil(19/step),step,()=>{
      ahead=Math.max(ahead,human.z-husky.z);
      assert.ok(husky.speed<=8.6+1e-6);
      if(husky.waiting){
        assert.ok((last-husky.speed)/step<=4.651);
        assert.ok(husky.speed>=1.55);
        if(husky.speed<3.4&&husky.ownerGaze!==null)slow++;
      }
      if(slow&&!husky.waiting&&husky.speed>5)restarted=true;
      assert.ok(husky.x>1);
      last=husky.speed;
    });
    assert.ok(ahead>6&&ahead<10&&slow>4&&restarted,{ahead,slow,restarted});
  }
});

test('柴犬的常态伴跑线比贴近的边牧宽一米以上',()=>{
  const shiba=sample('shiba'),collie=sample('collie'),human=owner(7);
  drive(shiba,human,600,1/60,(_a,o,i)=>{
    collie.update(o,1/60);
    if(i>120)assert.ok(shiba.x-collie.x>1.05);
  });
});
