"""Reproduce the reported cat rig and husky gait in the production portrait view."""
import argparse
import base64
import json
from pathlib import Path
import socket
import subprocess
import time
import tempfile
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from companion_field import ROOT, PREFS, inject, load, shot

def group(values):
    return [v for i,v in enumerate(values) if i==0 or values[i-1]!=v]

def stage(page,name,n=100):
    page.evaluate("""([wanted,n])=>{
      for(let i=0;i<n;i++){
        companionField.advance(1,false,6.06);
        if(companionField.behavior().shoulder===wanted)break;
      }
    }""",[name,n])

def record(page,folder,at,n,pace):
    for i in range(0,n,12):
        packet=page.evaluate("([n,p])=>companionField.advance(n,true,p)",[min(12,n-i),pace])
        for data in packet['images']:
            (folder/f'{at:05d}.jpg').write_bytes(base64.b64decode(data))
            at+=1
    return at

def film(browser,origin,out):
    context=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1.10,
                                has_touch=True,is_mobile=True)
    context.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(PREFS))+');')
    context.route('**/src/world.js*',inject)
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp);at=0
        p=context.new_page();load(p,origin,'bengal')
        p.evaluate("""companionField.equip('ski','female');companionField.start('right',556,'wanlong-long',6.05);
                       companionField.groundOnly(true);companionField.advance(35,false,6.1);""")
        at=record(p,folder,at,48,6.1)
        for role,gear in [('female','ski'),('boy','board')]:
            p.evaluate("""([role,gear])=>{
              companionField.equip(gear,role);companionField.start('right',556,'wanlong-long',4.3);
              companionField.advance(27,false,4.75);
            }""",[role,gear])
            at=record(p,folder,at,78 if role=='female' else 62,6.06)
            at=record(p,folder,at,55,3.3)
        p.close();p=context.new_page();load(p,origin,'husky')
        p.evaluate("""() => {
          companionField.start('front',295,'wanlong-gold',6.4);companionField.advance(74);
        }""")
        at=record(p,folder,at,112,'follow')
        p.close()
        subprocess.run(['ffmpeg','-v','error','-y','-framerate','24','-i',str(folder/'%05d.jpg'),
                        '-vf','scale=390:-2','-c:v','libx264','-preset','fast','-crf','24',
                        '-pix_fmt','yuv420p','-movflags','+faststart',str(out/'wanlong-companion-motion.mp4')],check=True)
    context.close()

def run(browser,origin,out):
    context=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1.25,
                                has_touch=True,is_mobile=True)
    context.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(PREFS))+');')
    context.route('**/src/world.js*',inject)
    errors=[];report={}
    cat=context.new_page()
    cat.on('pageerror',lambda e:errors.append(str(e)))
    load(cat,origin,'bengal')
    cat.evaluate("""companionField.equip('ski','female');companionField.start('right',556,'wanlong-long',6.05);
                   companionField.groundOnly(true);companionField.advance(96,false,6.1);""")
    gallop=shot(cat,out,'cat-long-side')
    fast=[m for m in gallop['measurements'] if m['speed']>=4.7]
    assert len(fast)>30
    front=[l for m in fast for l in m['leg'][:2]]
    assert min(l['forwardBend'] for l in front)>-.0001
    assert max(l['flex'] for l in front)<2.19
    report['gallop']={'samples':len(fast),'minElbowBend':min(l['forwardBend'] for l in front),
                      'maxElbowFlex':max(l['flex'] for l in front)}
    print('gallop',report['gallop'],flush=True)
    for rig,gear in [('female','ski'),('boy','board')]:
        cat.evaluate("""([role,gear])=>{
          companionField.equip(gear,role);companionField.start('right',556,'wanlong-long',4.25);
          companionField.advance(27,false,4.75);companionField.advance(15,false,6.06);
        }""",[rig,gear])
        if rig=='female':
            stage(cat,'grip')
            cat.evaluate('companionField.advance(2,false,6.06)')
            grip=shot(cat,out,rig+'-jacket-grip')
            stage(cat,'climb')
            cat.evaluate('companionField.advance(5,false,6.06)')
            shot(cat,out,rig+'-climb')
        stage(cat,'perched')
        cat.evaluate('companionField.advance(9,false,6.06)')
        perch=shot(cat,out,rig+'-perched-right')
        cat.evaluate("companionField.view('front')")
        shot(cat,out,rig+'-perched-front')
        cat.evaluate("companionField.advance(84,false,3.3)")
        final=shot(cat,out,rig+'-cat-down')
        states=group([m['shoulder'] for m in final['measurements']])
        expected=['ground','up','grip','climb','settle','perched','down','ground'] if rig=='female' else ['ground','up','settle','perched','down','ground']
        assert states==expected,states
        perched=[m for m in perch['measurements'] if m['shoulder']=='perched']
        assert all(m['feet']==0 and m['drawn'] and m['relativeY']>.56 and m['supportMask']==15 for m in perched),[(m['relativeY'],m['hold'],m['supportMask']) for m in perched[:3]]
        assert 42000<=perch['riderTriangles']<=54000 and perch['riderDraws']<=44
        peak=max(e for m in perched for e in m['hold'] if e is not None)
        maxgrip=max((e for m in perch['measurements'] if m['shoulder']=='grip' for e in m['hold'][:2] if e is not None),default=0)
        assert peak<.037 and (rig!='female' or 0<maxgrip<.032),(rig,peak,maxgrip)
        report[rig]={'states':states,'maxPawError':peak,'maxGripError':maxgrip,'triangles':perch['riderTriangles'],'draws':perch['riderDraws']}
        print(rig,report[rig],flush=True)
    cat.close()
    husky=context.new_page();husky.on('pageerror',lambda e:errors.append(str(e)))
    load(husky,origin,'husky')
    husky.evaluate("companionField.start('front',295,'wanlong-gold',6.4);companionField.advance(242,false,'follow')")
    moving=shot(husky,out,'husky-rolling-wait')
    samples=moving['measurements']
    slow=[m for m in samples if m['waiting'] and m['speed']<3.4]
    slowing=[(a['speed']-b['speed'])*24 for a,b in zip(samples,samples[1:]) if a['waiting'] and b['waiting']]
    assert slow and min(m['speed'] for m in slow)>1.55
    assert all(m['gaze'] is not None for m in slow) and 4.4<max(slowing)<4.70
    report['husky']={'ahead':max(m['ahead'] for m in samples),'lowestWaitSpeed':min(m['speed'] for m in slow),'maxDecel':max(slowing)}
    print('husky',report['husky'],flush=True)
    husky.close()
    for id in ('shiba','collie'):
        side=context.new_page();side.on('pageerror',lambda e:errors.append(str(e)))
        load(side,origin,id)
        side.evaluate("companionField.start('right',556,'wanlong-long',7.15);companionField.advance(124,false,7.4)")
        lateral=shot(side,out,id+'-fast-right')
        moving=[m for m in lateral['measurements'] if m['speed']>6.2]
        limbs=[l['behindHip'] for m in moving for l in m['leg'][-2:]]
        assert len(limbs)>70,(id,len(limbs))
        report[id]={'rearReachMin':min(limbs),'rearReachMax':max(limbs)}
        print(id,report[id],flush=True)
        side.close()
    # Different breeds have different leg lengths. Compare rear reach as a
    # fraction of body height, then cap any isolated absolute overextension.
    assert report['shiba']['rearReachMax']/.61 < report['collie']['rearReachMax']/.68,report
    assert report['shiba']['rearReachMax']<.29,report['shiba']
    assert not errors,errors
    (out/'motion-checks.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    context.close()

def main():
    arg=argparse.ArgumentParser()
    arg.add_argument('out',type=Path);arg.add_argument('--film',action='store_true');args=arg.parse_args()
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    host=f'http://127.0.0.1:{port}'
    vite=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    proc=subprocess.Popen(['node','--input-type=module','-e',vite],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(80):
            try:
                with urlopen(host,timeout=.5):break
            except OSError:time.sleep(.15)
        with sync_playwright() as p:
            browser=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            run(browser,host,out)
            if args.film:film(browser,host,out)
            browser.close()
    finally:
        proc.terminate();proc.wait(timeout=10)
if __name__=='__main__':main()
