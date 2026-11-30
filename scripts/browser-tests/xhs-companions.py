from companion_field import choose_companion
"""Smoke-test the actual ZIP in a strict, local-only browser fixture (not the XHS host)."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
import time
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

IDS=['husky','collie','shiba','bengal']
INIT="""(() => {
  delete Object.hasOwn;
  window.__banned=[];
  const deny=name=>function(){window.__banned.push(name);throw Error(name+' disabled');};
  window.fetch=deny('fetch');
  window.XMLHttpRequest=deny('XMLHttpRequest');
  window.Worker=deny('Worker');
  window.WebAssembly=undefined;
  const prefs={resort:'wanlong',gear:'board',gender:'boy',color:'#ba9041',
               view:'follow',quality:'lite',time:'day',weather:'clear',music:false,sound:false};
  window.xhs={ launchOptions:{miniToolEnv:{buildVersion:9553000,userDataPath:'minitool://fixture/usr'}}, miniTool:{
    getStorage:async ({key})=>({errMsg:'getStorage:ok',data:key==='ridgeline.preferences.v1'?JSON.stringify(prefs):''}),
    setStorage:async ()=>({errMsg:'setStorage:ok'})
  }};
})();"""
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; worker-src 'none'; media-src 'self' blob:")
        super().end_headers()
    def log_message(self,*args):
        pass

@contextmanager
def serve(folder):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=folder))
    worker=threading.Thread(target=server.serve_forever,daemon=True);worker.start()
    try:yield f'http://127.0.0.1:{server.server_address[1]}'
    finally:server.shutdown();server.server_close()

def run(zip_path,out):
    with tempfile.TemporaryDirectory() as tmp:
        with ZipFile(zip_path) as z:z.extractall(tmp)
        with serve(tmp) as origin,sync_playwright() as p:
            browser=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
            ctx.add_init_script(INIT)
            ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
            # Keep the compiled world intact. Observe its returned scene only.
            def attach(route):
                response=route.fetch()
                route.fulfill(response=response,body=response.text()+
                    ';var buildRidgeline=Ridgeline3D.createWorld;Ridgeline3D=Object.assign({},Ridgeline3D,{createWorld:async function(...a){'+
                    'window.testWorld=await buildRidgeline(...a);return window.testWorld}});')
            ctx.route('**/world.js',attach)
            result={}
            for id in IDS:
                page=ctx.new_page();errors=[];responses={}
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('console',lambda m:errors.append(m.text) if 'companion load failed' in m.text.lower() or 'couldn\'t load texture' in m.text.lower() else None)
                page.on('response',lambda r:responses.__setitem__(urlsplit(r.url).path,r.status))
                page.goto(origin,wait_until='domcontentloaded')
                choose_companion(page,id)
                page.locator('#resort-choices [data-value=wanlong]').click()
                if id=='bengal':
                    page.locator('#home [data-act=environment]').click()
                    page.locator('#panel [data-choice=artEnabled][data-value=on]').click()
                    page.locator('#panel [data-choice=artScene][data-value=ink]').click()
                    page.locator('#panel [data-act=close-panel]').click()
                page.locator('#home [data-act=start]').click(timeout=20000)
                until=time.monotonic()+75
                while time.monotonic()<until and not page.evaluate('()=>window.testWorld?.sim.mode==="summit"&&!document.querySelector("#hud").hidden'):
                    if errors:raise AssertionError((id,errors))
                    page.wait_for_timeout(200)
                assert page.evaluate('()=>window.testWorld?.sim.mode==="summit"'),(id,errors,responses)
                page.wait_for_timeout(350)
                assert page.locator('#gl').is_visible(),id
                assert page.evaluate('window.__banned')==[],id
                assert not errors,(id,errors)
                if id=='bengal':
                    assert page.evaluate('window.testWorld.conditions.sceneId')=='ink',page.evaluate('window.testWorld.conditions')
                    page.locator('#hud [data-act=pause]').click()
                    page.locator('#pause-nav [data-act=environment]').click()
                    page.locator('#panel [data-choice=artEnabled][data-value=off]').click()
                    assert page.evaluate('window.testWorld.conditions.sceneId||"natural"')!='ink'
                    page.locator('#panel [data-act=close-panel]').click()
                pet={k:v for k,v in responses.items() if '/assets/pets/' in k}
                assert pet and all(v==200 for v in pet.values()) and all('/'+id+'/' in k for k in pet),(id,pet)
                assert any(k.endswith('/rig.js') for k in pet) and any(k.endswith('.webp') for k in pet),(id,pet)
                result[id]={'assets':len(pet),'textures':sum(k.endswith('.webp') for k in pet),'forbiddenCalls':0}
                if id in ('husky','bengal'):
                    page.screenshot(path=out/(id+'-xhs.png'))
                print('PASS',id,result[id],flush=True)
                page.close()
            browser.close()
            (out/'xhs-checks.json').write_text(json.dumps(result,indent=2)+'\n')

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('zip',type=Path);ap.add_argument('out',type=Path)
    args=ap.parse_args();args.out.mkdir(parents=True,exist_ok=True);run(args.zip,args.out)
