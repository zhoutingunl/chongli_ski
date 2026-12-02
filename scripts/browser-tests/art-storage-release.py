"""Check the real package with iOS-shaped storage replies and offline HTML."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

INIT="""(() => {
  const storage=window.localStorage;
  window.xhs={launchOptions:{miniToolEnv:{buildVersion:9553000,userDataPath:'minitool://fixture/usr'}},miniTool:{
    getStorage:async ({key})=>({errMsg:'getStorage:ok',data:storage.getItem('native:'+key)??''}),
    setStorage:async ({key,data})=>{storage.setItem('native:'+key,data);return {errMsg:'setStorage:ok'};}
  }};
})();"""
WORLD_HOOK=""";var makeWorld=Ridgeline3D.createWorld;
Ridgeline3D=Object.assign({},Ridgeline3D,{createWorld:async function(...args){
  window.testPrefs=args[2];window.testClimate=args[5];
  window.testWorld=await makeWorld(...args);return window.testWorld;
}});"""
SCENES={'monet','ink','woodblock','mineral'}
SAVING_ERRORS=('无法读取存档','当前改动暂存','未能确认保存')

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

@contextmanager
def served(folder):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=folder))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:yield f'http://127.0.0.1:{server.server_port}/'
    finally:server.shutdown();server.server_close()

def watch_toasts(page):
    page.evaluate("""() => {
      window.testToasts=[];
      const box=document.getElementById('toast');
      const add=()=>{if(box.textContent)window.testToasts.push(box.textContent);};
      new MutationObserver(add).observe(box,{childList:true,subtree:true,characterData:true});
      add();
    }""")

def no_storage_failure(page):
    seen=page.evaluate('window.testToasts')
    assert not [s for s in seen if any(token in s for token in SAVING_ERRORS)],seen

def enabled(panel):
    panel.locator('[data-choice=artEnabled][data-value=on][aria-pressed=true]').wait_for()
    panel.locator('[data-choice=artScene][data-value=auto][aria-pressed=true]').wait_for()

def test_native(context,origin,out):
    context.add_init_script(INIT)
    def hook(route):
        res=route.fetch()
        route.fulfill(response=res,body=res.text()+WORLD_HOOK)
    context.route('**/world.js',hook)
    page=context.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin,wait_until='commit')
    page.locator('#home [data-act=start]:enabled').wait_for(timeout=80000)
    watch_toasts(page)
    assert page.evaluate("localStorage.getItem('native:ridgeline.preferences.v1')") is None
    page.locator('#home [data-act=start]').tap()
    hud=page.locator('#hud:not([hidden])')
    hud.wait_for(timeout=100000)
    assert page.locator('#gl').is_visible() and page.locator('#flat-view').is_hidden()
    hud.locator('[data-act=pause]').tap()
    page.locator('#pause-nav [data-act=environment]').tap()
    panel=page.locator('#panel')
    panel.locator('[data-choice=time][data-value=day]').tap()
    panel.locator('[data-choice=weather][data-value=clear]').tap()
    panel.locator('[data-choice=artEnabled][data-value=on]').tap()
    enabled(panel)
    first=page.evaluate('window.testWorld.conditions.sceneId')
    assert first in SCENES,first
    panel.locator('.art-current').wait_for()
    panel.locator('[data-act=close-panel]').tap()
    # Advance the same ski-time counter the real game loop uses. Allow the
    # actual render loop to pick up the new style and ease in the transition.
    step="n=>window.testClimate.advance(n,window.testPrefs.time,window.testPrefs.weather,true)"
    page.evaluate(step,20)
    page.wait_for_timeout(650)
    assert page.evaluate('window.testWorld.conditions.sceneId')==first
    page.evaluate(step,13)
    page.wait_for_function('old=>window.testWorld.conditions.sceneId!==old',arg=first,timeout=15000)
    second=page.evaluate('window.testWorld.conditions.sceneId')
    assert second in SCENES and second!=first,(first,second)
    assert page.evaluate('window.testWorld.conditions.resolvedTime')=='day'
    assert page.evaluate('window.testWorld.conditions.resolvedWeather')=='clear'
    if out:page.screenshot(path=out/'native-art-rotation.png')
    no_storage_failure(page)
    page.close()
    reopen=context.new_page();reopen.goto(origin,wait_until='commit')
    reopen.locator('#home [data-act=environment]:enabled').tap(timeout=80000)
    watch_toasts(reopen)
    enabled(reopen.locator('#panel'))
    no_storage_failure(reopen)
    assert not errors,errors
    reopen.close()
    print('PASS ZIP iOS empty-key fixture → instant '+first+' → timed '+second+' → reopen retains Auto',flush=True)

def test_preview(context,html):
    page=context.new_page()
    def env():
        page.locator('#home [data-act=environment]:enabled').tap(timeout=80000)
        return page.locator('#panel')
    page.goto(html.as_uri(),wait_until='domcontentloaded')
    panel=env()
    watch_toasts(page)
    panel.locator('[data-choice=artEnabled][data-value=on]').tap()
    enabled(panel)
    no_storage_failure(page)
    page.reload(wait_until='domcontentloaded')
    panel=env()
    watch_toasts(page)
    enabled(panel)
    no_storage_failure(page)
    page.close()
    print('PASS single HTML preferences persist after reload',flush=True)

def main():
    arg=argparse.ArgumentParser();arg.add_argument('zip',type=Path);arg.add_argument('html',type=Path)
    arg.add_argument('--out',type=Path)
    a=arg.parse_args()
    if a.out:a.out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        with ZipFile(a.zip) as z:z.extractall(tmp)
        browser=pw.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        options=dict(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
        with served(tmp) as url:
            test_native(browser.new_context(**options),url,a.out)
        test_preview(browser.new_context(**options),a.html.resolve())
        browser.close()

if __name__=='__main__':main()
