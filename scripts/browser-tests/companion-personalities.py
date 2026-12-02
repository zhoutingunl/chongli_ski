"""Exercise the companion behaviors in the real WebGL scene in portrait."""
import argparse
import json
from pathlib import Path
import socket
import subprocess
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright
from companion_field import ROOT, PREFS, inject, load, shot

def motion(page):
    return page.evaluate("companionField.snapshot().data.measurements")

def check(browser, origin, out, models, continuity_only=False):
    context=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1.25,
                                has_touch=True,is_mobile=True)
    context.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(PREFS))+');')
    context.route('**/src/world.js*',inject)
    results={}
    for id in models:
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        load(page,origin,id)
        field=page.evaluate('companionField.returnToPiste()')
        before=field['states'][field['transition']-1]
        after=field['states'][field['transition']:]
        limit=field['pace']*field['dt']+1e-6
        max_delta=max(m['delta'] for m in after)
        assert 18<=before['distance']<39 and before['drawn'],(id,before)
        assert max_delta<=limit,(id,max_delta,limit)
        assert all(m['drawn'] and m['shoulder']=='ground' for m in after),id
        assert after[-1]['distance']<9.6 and not errors,(id,after[-1],errors)
        continuity={'before':round(before['distance'],3),'after':round(after[-1]['distance'],3),
                    'maxStep30Fps':round(max_delta,3),'steps':len(after)}
        if continuity_only:
            results[id]={'continuity':continuity}
            print(id,results[id],flush=True)
            shot(page,out,id+'-caught-up')
            page.close()
            continue
        if id=='bengal':
            page.evaluate("companionField.start('right',295,'wanlong-gold');companionField.advance(55,false,5.15)")
            running=shot(page,out,'bengal-running')
            assert running['clip'] in ('rig-run','rig-trot')
            page.evaluate("companionField.advance(64,false,8.35)")
            mounted=shot(page,out,'bengal-shoulder')
            perch=[m for m in mounted['measurements'] if m['shoulder']=='perched']
            assert len(perch)>10 and all(m['drawn'] and m['relativeY']>.60 and m['feet']==0 for m in perch),[(m['pose'],m['shoulder']) for m in mounted['measurements'][::8]]
            page.evaluate("companionField.view('front')")
            shot(page,out,'bengal-shoulder-front')
            page.evaluate("companionField.advance(90,false,3.3)")
            landing=shot(page,out,'bengal-dismounted')
            full=[m['shoulder'] for m in landing['measurements']]
            states=[p for i,p in enumerate(full) if i==0 or p!=full[i-1]]
            assert states==['ground','up','settle','perched','down','ground'],states
            assert landing['measurements'][-1]['relativeY']<.45
            results[id]={'states':states,'perchedFrames':len(perch)}
        elif id=='collie':
            page.evaluate("companionField.start('follow',295,'wanlong-gold',1.6);companionField.advance(185,false,2.01)")
            active=shot(page,out,'collie-low-speed')
            samples=active['measurements']
            cross=[m for m in samples if m['crossing']=='cross']
            assert cross and min(m['ahead'] for m in cross)>2.9,[(m['pose'],m['crossing']) for m in samples[::12]]
            assert {m['lane'] for m in samples}=={-1,1}
            results[id]={'crossFrames':len(cross),'glanceFrames':sum(m['gaze'] is not None for m in samples),
                         'minimumCrossLead':round(min(m['ahead'] for m in cross),2)}
        elif id=='husky':
            page.evaluate("companionField.start('follow',295,'wanlong-gold',6.4);companionField.advance(235,false,'follow')")
            samples=motion(page)
            assert max(m['ahead'] for m in samples)>6 and any(m['waiting'] and 1.55<m['speed']<3.5 for m in samples), [
                (round(m['pose'],2),round(m['speed'],2),round(m['ahead'],2),m['waiting']) for m in samples[::12]
            ]
            assert all(m['drawn'] for m in samples)
            page.evaluate("""() => {
              companionField.start('follow',295,'wanlong-gold',6.1);
              for(let i=0;i<160;i++){
                companionField.advance(1);
                if(companionField.behavior().waiting)break;
              }
            }""")
            shot(page,out,'husky-waiting-ahead')
            results[id]={'lead':round(max(m['ahead'] for m in samples),2),'waitingFrames':sum(m['waiting'] for m in samples)}
        else:
            page.evaluate("companionField.start('follow',295,'wanlong-gold');companionField.advance(72,false,'pace20')")
            wide=shot(page,out,'shiba-wide')
            samples=wide['measurements']
            assert all(m['drawn'] for m in samples)
            assert 2.12<sorted(m['distance'] for m in samples)[len(samples)//2]<3.4
            assert abs(wide['petScreen'][0])<1,(wide['petScreen'],wide['humanScreen'])
            results[id]={'distance':round(samples[-1]['distance'],2),'screen':wide['petScreen']}
        assert not errors,(id,errors)
        if id!='bengal':
            # Start from rest so the rider and dog accelerate together, as on
            # the piste. An injected 39 km/h at spawn tests recovery instead.
            page.evaluate("companionField.start('follow',335,'wanlong-gold',0);companionField.advance(480,false,'cruise',30)")
            view=shot(page,out,id+'-cruise-45')
            fast=[m for m in view['measurements'] if m['pose']*3.6>44.5]
            assert len(fast)>60,(id,len(fast),view['speed']*3.6)
            assert all(m['drawn'] and not m['waiting'] and m['pose']*3.6<45.05 for m in fast),(id,fast[-1])
            furthest=max(m['distance'] for m in fast)
            assert furthest<6,(id,furthest,[(round(m['pose']*3.6,1),round(m['distance'],2)) for m in fast[::30]])
            results[id]['cruise']={'peakKph':round(max(m['pose'] for m in fast)*3.6,2),'maxGap':round(furthest,2),'frames':len(fast)}
        results[id]['continuity']=continuity
        print(id,results[id],flush=True)
        page.close()
    (out/'personality-field.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
    context.close()

def main():
    ap=argparse.ArgumentParser();ap.add_argument('out',type=Path)
    models=('bengal','collie','husky','shiba')
    ap.add_argument('--models',nargs='+',choices=models,default=models)
    ap.add_argument('--continuity-only',action='store_true');args=ap.parse_args()
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    vite=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    server=subprocess.Popen(['node','--input-type=module','-e',vite],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(80):
            try:
                with urlopen(origin,timeout=.5):break
            except OSError:time.sleep(.15)
        with sync_playwright() as p:
            browser=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            check(browser,origin,out,args.models,args.continuity_only);browser.close()
    finally:
        server.terminate();server.wait(timeout=10)
if __name__=='__main__':main()
