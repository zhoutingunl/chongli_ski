"""Project the actual skinned trousers and ski boots from the reported low POV."""
import argparse
import json
import socket
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from companion_field import ROOT, PREFS, inject, shot

def run(browser,url,out):
    page=browser.new_page(viewport={'width':390,'height':760},device_scale_factor=1.15,has_touch=True,is_mobile=True)
    prefs=dict(PREFS,gear='ski',gender='female',view='tips',outsideView='tips',time='night',color='#e6bac8')
    page.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(prefs))+');')
    page.route('**/src/world.js*',inject)
    problems=[]
    page.on('pageerror',lambda error:problems.append(str(error)))
    page.goto(url,wait_until='domcontentloaded')
    page.locator('#home [data-act=start]').tap()
    page.locator('#hud:not([hidden])').wait_for(timeout=95000)
    samples={}
    for display,width,height in [('portrait',390,760),('landscape',844,360)]:
        page.set_viewport_size({'width':width,'height':height})
        page.wait_for_timeout(300)
        for gear,gender,along,speed in [('ski','female',335,21.0),('ski','female',714,23.9),('board','boy',335,21.0)]:
            page.evaluate("""([gear,gender,along,speed])=>{
                companionField.equip(gear,gender);
                companionField.start('tips',along,'wanlong-gold',speed);
                companionField.advance(12,false,23.9);
            }""",[gear,gender,along,speed])
            name=f'{display}-{gear}-{along}'
            frame=shot(page,out,name)
            projected=page.evaluate('companionField.tipsMetrics()')
            samples[name]={'speedKph':round(frame['speed']*3.6,1),**projected}
            print(name,samples[name],flush=True)
    (out/'tips-coverage.json').write_text(json.dumps(samples,indent=2)+'\n')
    for name,projected in samples.items():
        assert projected['pants']>0 and projected['deck']>0 and projected['other']==0,(name,projected)
        assert projected['upper']==0,(name,projected)
    assert not problems,problems
    page.close()

def main():
    parser=argparse.ArgumentParser();parser.add_argument('out',type=Path)
    out=parser.parse_args().out.resolve();out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    url=f'http://127.0.0.1:{port}'
    server=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    process=subprocess.Popen(['node','--input-type=module','-e',server],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(80):
            try:
                with urlopen(url,timeout=.5):break
            except OSError:time.sleep(.15)
        with sync_playwright() as p:
            browser=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            run(browser,url,out);browser.close()
    finally:
        process.terminate();process.wait(timeout=10)

if __name__=='__main__':main()
