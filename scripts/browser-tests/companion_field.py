"""Record the production game on Golden Dragon with a portrait mobile viewport."""
import argparse
import base64
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]
IDS=['husky','collie','shiba','bengal']
PREFS=dict(resort='wanlong',gear='board',gender='boy',color='#ba9041',quality='lite',
           view='follow',outsideView='follow',time='day',weather='clear',sound=False,music=False,assist=True,variedMoves=False)

def inject(route):
    response=route.fetch()
    script=Path(__file__).with_name('companion-fixture.js').read_text()
    code=response.text().replace('function kick(){',script+'\nfunction kick(){if(window.companionFixture)return;')
    code=code.replace('function renderFrame(){','function renderFrame(){if(window.companionFixture&&!recording)return;')
    route.fulfill(response=response,body=code)

def choose_companion(page,id):
    page.locator('#home-companion:enabled').click(timeout=30000)
    page.locator(f'#panel [data-choice=companionId][data-value={id}]').click()
    page.locator('#panel [data-act=close-panel]').click()

def load(page,origin,id):
    page.goto(origin,wait_until='domcontentloaded')
    assert page.locator('[data-act^="snow-dog-"],[data-choice=petId]').count()==0
    choose_companion(page,id)
    page.locator('#home [data-act=start]').click()
    page.wait_for_function('id=>window.companionField?.id()===id',arg=id,timeout=85000)
    page.wait_for_function('document.querySelector("#loading").hidden',timeout=85000)

def shot(page,out,name):
    result=page.evaluate('companionField.snapshot()')
    (out/(name+'.png')).write_bytes(base64.b64decode(result['image']))
    return result['data']

def capture(page,out,id):
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp); count=0
        for view,length in [('follow',50),('right',34),('front',34)]:
            page.evaluate('v=>companionField.view(v)',view)
            for i in range(0,length,12):
                packet=page.evaluate('n=>companionField.advance(n,true)',min(12,length-i))
                for f in packet['images']:
                    (path/f'{count:04d}.jpg').write_bytes(base64.b64decode(f));count+=1
        subprocess.run(['ffmpeg','-v','error','-y','-framerate','24','-i',str(path/'%04d.jpg'),
                        '-vf','scale=406:-2','-c:v','libx264','-preset','fast','-maxrate','1800k','-bufsize','1400k',
                        '-crf','25','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(id+'.mp4'))],check=True)

def run(browser,origin,out,ids,movies,strict):
    context=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1.35,
                                has_touch=True,is_mobile=True)
    context.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(PREFS))+');')
    context.route('**/src/world.js*',inject)
    report={}
    for id in ids:
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type in ['error','warning','warn'] and 'companion' in m.text.lower() else None)
        try:
            load(page,origin,id)
            page.evaluate("companionField.start();companionField.groundOnly(true);companionField.advance(68)")
            follow=shot(page,out,id+'-follow');follow.pop('measurements')
            page.evaluate("companionField.view('front');companionField.advance(7)")
            front=shot(page,out,id+'-front');front.pop('measurements')
            page.evaluate("companionField.view('right');companionField.advance(4)")
            side=shot(page,out,id+'-side');side.pop('measurements')
            if movies:
                page.evaluate("companionField.start();companionField.groundOnly(true);companionField.advance(26)")
                capture(page,out,id)
            page.evaluate("companionField.advance(30,false,'wait');companionField.advance(48)")
            d=page.evaluate('companionField.snapshot().data')
            samples=d.pop('measurements')
            usable=[m for m in samples if m['speed']>1.9]
            motion={'frames':len(samples),'moving':len(usable),'waiting':sum(m['waiting'] for m in samples),
                    'gaits':sorted({m['clip'] for m in samples}),
                    'contactRange':[round(x,3) for x in [min(y for m in usable for y in m['clearance']),max(y for m in usable for y in m['clearance'])]] if usable else None,
                    'distance':round(usable[-1]['distance'],2) if usable else None,
                    'lane':list({m['lane'] for m in samples})}
            report[id]={'follow':follow,'front':front,'side':side,'motion':motion,'paws':d['paws'],'errors':errors}
            assert follow['id']==id and follow['human'] and follow['gear']=='board' and follow['turtle'],follow
            assert follow['stats']['bones']>20 and len(motion['gaits'])>1 and len(motion['lane'])==1,motion
            assert follow['stats']['textures']>=1 and not errors,errors
            if strict:
                assert motion['contactRange'][0]>-.22 and motion['contactRange'][1]<.44,(id,motion)
                assert abs(follow['petScreen'][0])<.96 and abs(follow['humanScreen'][0])<.96,follow
                assert abs(side['petScreen'][0])<.52 and abs(front['petScreen'][0])<.92,(id,side['petScreen'],front['petScreen'])
            print(id,follow['stats'],follow['petScreen'],d['paws'],motion,flush=True)
        except Exception:
            print('ERROR',id,errors,flush=True);page.screenshot(path=out/(id+'-error.png'));raise
        finally:page.close()
    (out/'field-checks.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    context.close()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path);parser.add_argument('--ids',nargs='+',choices=IDS,default=IDS)
    parser.add_argument('--movies',action='store_true');parser.add_argument('--strict',action='store_true')
    args=parser.parse_args();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    vite=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    server=subprocess.Popen(['node','--input-type=module','-e',vite],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(120):
            try:
                with urlopen(origin,timeout=.5):break
            except OSError:time.sleep(.13)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            run(browser,origin,out,args.ids,args.movies,args.strict)
            browser.close()
    finally:server.terminate();server.wait(timeout=10)

if __name__=='__main__':main()
