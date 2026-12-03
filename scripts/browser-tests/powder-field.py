"""Reproduce slow off-piste turns in real WebGL with both ski types."""
import argparse
import base64
import json
from pathlib import Path
import socket
import subprocess
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]
PROBE=Path(__file__).with_name('powder-probe.js').read_text()

def inject(route):
    response=route.fetch()
    code=response.text().replace('function kick(){',PROBE+'\nwindow.powderField=powderField;\nfunction kick(){if(window.powderProbe)return;')
    route.fulfill(response=response,body=code)

def exercise(browser,origin,out,gear,gender):
    context=browser.new_context(viewport={'width':844,'height':390},device_scale_factor=1,has_touch=True,is_mobile=True)
    context.route('**/src/world.js*',inject)
    prefs={'resort':'wanlong','gear':gear,'gender':gender,'quality':'lite','weather':'clear','time':'night',
        'view':'follow','sound':False,'music':False,'assist':False,'variedMoves':False}
    context.add_init_script("localStorage.setItem('ridgeline.preferences.v1',"+json.dumps(json.dumps(prefs))+");")
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin,wait_until='domcontentloaded')
    page.locator('#home [data-act=start]').tap(timeout=30000)
    page.locator('#hud:not([hidden])').wait_for(timeout=90000)
    result=page.evaluate('powderField()')
    image=result.pop('snapshot').split(',',1)[1]
    name=gender+'-'+gear
    (out/(name+'.png')).write_bytes(base64.b64decode(image))
    (out/(name+'.json')).write_text(json.dumps(result,indent=2)+'\n')
    for frame in result['measurements']:
        assert not frame['onTrail'] and frame['depth']>.25 and frame['sink']>.08,frame
        for deck in frame['byDeck']:
            assert max(deck['shovel'],deck['tail'])>.024 and deck['waist']<-.015,deck
    assert result['measurements'][0]['speed']<3 and result['measurements'][-1]['speed']<18,result
    assert result['changed']>70 and not errors,(result['changed'],errors)
    print('PASS',name,'actual visible deck pixels',result['changed'],flush=True)
    context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('out',type=Path);a=parser.parse_args()
    a.out=a.out.resolve();a.out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as launcher:
        launcher.bind(('127.0.0.1',0));port=launcher.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    vite=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    server=subprocess.Popen(['node','--input-type=module','-e',vite],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(120):
            try:
                with urlopen(origin,timeout=.25):break
            except OSError:time.sleep(.13)
        with sync_playwright() as p:
            browser=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            exercise(browser,origin,a.out,'ski','male')
            exercise(browser,origin,a.out,'board','boy')
            browser.close()
    finally:
        server.terminate();server.wait(timeout=10)
