"""Exercise the actual offline interactive-space ZIP on a landscape phone."""
import argparse
from importlib import import_module
from pathlib import Path
import tempfile
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

serve=import_module('xhs-companions').serve

BLOCK = """(() => {
  window.forbidden=[];
  const deny=name=>function(){window.forbidden.push(name);throw Error(name+' unavailable');};
  for(const name of ['fetch','XMLHttpRequest','WebSocket','EventSource','Worker','MediaRecorder','open'])
    window[name]=deny(name);
  if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=deny('getUserMedia');
  window.addEventListener('securitypolicyviolation',e=>window.forbidden.push(e.violatedDirective));
  const prefs={resort:'wanlong',gear:'board',gender:'boy',view:'follow',quality:'lite',time:'day',weather:'clear',music:false,sound:false};
  if(!localStorage.getItem('ridgeline.douyin.preferences.v1'))
    localStorage.setItem('ridgeline.douyin.preferences.v1',JSON.stringify(prefs));
})();"""

def check_layout(page):
    assert page.evaluate('innerWidth > innerHeight && document.documentElement.scrollWidth <= innerWidth')
    assert page.locator('#orientation-hint').is_hidden()

def check_controls(page,selector):
    boxes=page.locator(selector).evaluate_all('nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON())')
    viewport=page.viewport_size
    assert boxes and all(b['width']>=44 and b['height']>=44 for b in boxes),boxes
    assert all(0<=b['left']<b['right']<=viewport['width'] and 0<=b['top']<b['bottom']<=viewport['height'] for b in boxes),boxes
    assert all(min(a['right'],b['right'])<=max(a['left'],b['left']) or
        min(a['bottom'],b['bottom'])<=max(a['top'],b['top']) for i,a in enumerate(boxes) for b in boxes[i+1:]),boxes

def check_portrait_hint(page):
    hint=page.locator('#orientation-hint')
    hint.wait_for()
    assert '请横屏滑雪' in hint.inner_text()
    assert page.locator('#app').is_hidden()

def overlay_host_bar(page):
    page.evaluate("""() => {
      const bar=document.createElement('div');
      bar.id='simulated-host-bar';
      bar.style.cssText='position:fixed;inset:0 0 auto;height:61px;z-index:10000;background:#142431b3;color:white;padding:12px 16px;display:flex;justify-content:space-between';
      const title=document.createElement('span'), buttons=document.createElement('span');
      title.textContent='崇礼万龙云顶雪场滑雪模拟器 · 由 @北来南往 创作';
      buttons.textContent='分享　×';
      bar.append(title,buttons);
      document.body.appendChild(bar);
      window.hostClicks=0;
      bar.addEventListener('click',()=>window.hostClicks++);
    }""")

def check_below_host(locator):
    target=locator.bounding_box()
    assert target and target['y']>=61,target

def ready(page,origin):
    page.goto(origin,wait_until='domcontentloaded')
    page.locator('#home [data-act=start]:enabled').wait_for()
    assert page.title()==page.locator('#lobby-title').inner_text()=='山脊之间'
    assert page.locator('#home').inner_text().count('游戏')==0
    check_layout(page)

def check_wardrobe(page,out=None):
    panel=page.locator('#panel')
    portraits=panel.locator('.portrait-button[data-kind=rider] .fitting-model')

    def assert_posters(gear):
        posters=portraits.evaluate_all("""async cards=>await Promise.all(cards.map(async el=>{
          const style=getComputedStyle(el), id=el.closest('[data-preview]').dataset.preview;
          if(style.backgroundImage==='none')return {id,image:'none'};
          const image=new Image();
          image.src=style.backgroundImage.slice(5,-2);
          await image.decode();
          return {id, src:new URL(image.src).pathname, rows:style.backgroundPosition.split(' ').map(parseFloat),
            size:style.backgroundSize, pixels:[image.naturalWidth,image.naturalHeight],
            visible:style.visibility==='visible' && el.offsetWidth>0 && el.offsetHeight>0};
        }))""")
        assert [p['id'] for p in posters]==['male','female','boy','girl'],posters
        for i,p in enumerate(posters):
            assert p.get('src','').endswith('/assets/art/fitting-'+gear+'.webp'),posters
            assert p['size']=='1200% 1200%' and p['pixels']==[924,1320] and p['visible'],p
            assert abs(p['rows'][1]-i*300/11)<.001,p
        assert not panel.locator('.portrait-render canvas').count(), 'first open should not need a live canvas'
        return posters

    page.locator('#home-rider').tap()
    assert_posters('board')
    assert panel.locator('[data-choice=gender][data-value=boy]').get_attribute('aria-pressed')=='true'
    if out: page.screenshot(path=out/'wardrobe_first_open.png')
    panel.locator('[data-choice=color]').last.tap()
    assert assert_posters('board')[2]['rows'][0]==100
    panel.locator('[data-choice=gear][data-value=ski]').tap()
    assert assert_posters('ski')[2]['rows'][0]==100
    panel.locator('[data-choice=gear][data-value=board]').tap()
    panel.locator('[data-act=close-panel]').tap()


def run_world(browser,origin,out):
    landscape={'width':844,'height':390}
    context=browser.new_context(viewport=landscape,has_touch=True,is_mobile=True)
    context.add_init_script(BLOCK)
    external=[]
    def route_request(route):
        url=route.request.url
        if url.startswith((origin+'/', 'data:', 'blob:')):
            route.continue_()
        else:
            external.append(url)
            route.abort()
    context.route('**/*',route_request)
    page=context.new_page()
    errors=[]; responses={}; asset_errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('response',lambda r:responses.__setitem__(urlsplit(r.url).path,r.status))
    page.on('console',lambda m:asset_errors.append(m.text) if any(s in m.text.lower() for s in
        ('companion load failed','couldn\'t load texture','terrain image failed','art scene failed')) else None)
    ready(page,origin)
    assert set(page.evaluate('Object.keys(window.ridgelineRigs)'))=={'husky','collie','shiba','bengal'}
    overlay_host_bar(page)
    home=page.locator('#home')
    panel=page.locator('#panel')
    check_below_host(home.locator('.top-tools [data-act=sound]'))
    check_below_host(home.locator('#lobby-title'))
    check_wardrobe(page,out)
    home.locator('[data-act=records]').tap()
    close=panel.locator('[data-act=close-panel]')
    check_below_host(close)
    check_below_host(page.locator('#pause-nav .resume'))
    assert panel.get_by_role('heading',name='滑行记录').is_visible()
    assert not panel.locator('.ski-board-empty, .ski-board-caption b').count()
    close.tap()
    home.locator('[data-act=map]').tap()
    page.locator('.map-stage[data-map-mode="3d"]').wait_for()
    assert page.locator('#overlay.screen.active').is_visible()
    check_below_host(close)
    check_below_host(page.locator('#pause-nav .resume'))
    pane=panel.bounding_box()
    travel=panel.locator('[data-act=apply-route]').bounding_box()
    assert travel and travel['y']+travel['height']<=pane['y']+pane['height'],(travel,pane)
    sort=panel.locator('.map-sort-tabs button').evaluate_all('nodes=>nodes.map(n=>[n.textContent,n.getBoundingClientRect().top])')
    assert len({top for _,top in sort})==1 and sort[-1][0].startswith('未滑'),sort
    assert not panel.locator('.map-legend [data-value=all]').count()
    marks=panel.locator('.map-lift-pin:visible')
    marks.first.wait_for()
    lifts=panel.locator('[data-act=map-lifts]')
    lifts.tap()
    marks.first.wait_for(state='hidden')
    lifts.tap()
    marks.first.wait_for()
    if out: page.screenshot(path=out/'map_host_safe.png')
    close.tap()
    home.locator('[data-act=environment]').tap()
    panel.locator('[data-choice=artEnabled][data-value=on]').tap()
    panel.locator('[data-choice=artScene][data-value=ink]').tap()
    panel.locator('[data-act=close-panel]').tap()
    home.locator('[data-act=companion]').tap()
    panel.locator('[data-choice=companionId][data-value=husky]').tap()
    assert panel.locator('[data-preview=husky] .pet-model').evaluate("e=>getComputedStyle(e).backgroundImage.includes('fitting-pets.webp')")
    panel.locator('[data-act=close-panel]').tap()
    home.locator('[data-act=start]').tap()
    hud=page.locator('#hud:not([hidden])')
    hud.wait_for(timeout=90000)
    assert page.locator('#gl').is_visible()
    assert not page.locator('input[type=file], #tray-photo, #tray-record, [data-act=share]').count()
    assert any('/assets/pets/husky/' in key and key.endswith('.webp') and code==200 for key,code in responses.items()),(asset_errors,responses)
    assert any('grove-ink' in key and code==200 for key,code in responses.items()),responses
    hud.locator('[data-drive=up]').tap()
    hud.locator('#view-shortcut').wait_for(timeout=30000)
    page.wait_for_function("parseInt(document.querySelector('#speed').textContent,10)>5",timeout=30000)
    check_controls(page,'#direction-pad .dir-key, .hud-tools button:visible, #view-shortcut, .ride-actions .control:visible')
    check_below_host(hud.locator('.game-top'))
    check_below_host(hud.locator('.hud-reading'))
    if out: page.screenshot(path=out/'ski_landscape.png')
    page.set_viewport_size({'width':390,'height':844})
    check_portrait_hint(page)
    page.wait_for_function("document.querySelector('#overlay').classList.contains('active')")
    page.set_viewport_size(landscape)
    check_layout(page)
    page.locator('#pause-nav .resume').tap()
    hud.wait_for()
    hud.locator('[data-act=pause]').tap()
    assert page.locator('#overlay.screen.active').is_visible()
    page.locator('#pause-nav [data-act=settings]').tap()
    assert not panel.locator('[data-act=language]').count()
    assert page.evaluate('hostClicks')==0
    assert not external and not errors and not asset_errors and page.evaluate('window.forbidden')==[],(external,errors,asset_errors,page.evaluate('window.forbidden'))
    page.reload(wait_until='domcontentloaded')
    page.locator('#home [data-act=start]:enabled').wait_for()
    assert '哈士奇' in page.locator('#kit-companion').inner_text()
    context.close()
    print('PASS first-open wardrobe (all four riders), landscape 3D map and descent, controls and orientation pause, pet textures, ink scene, local storage',flush=True)

def run_fallback(browser,origin):
    context=browser.new_context(viewport={'width':360,'height':640},has_touch=True,is_mobile=True)
    context.add_init_script(BLOCK+"""
    window.WeakRef=undefined;
    window.webglRequests=[];
    const getContext=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...options){
      if(this.id==='gl' && type.startsWith('webgl'))window.webglRequests.push(type);
      return getContext.call(this,type,...options);
    };
    """)
    page=context.new_page()
    page.goto(origin,wait_until='domcontentloaded')
    check_portrait_hint(page)
    page.set_viewport_size({'width':640,'height':360})
    check_layout(page)
    check_wardrobe(page)
    page.locator('#home [data-act=start]:enabled').tap()
    page.locator('#flat-view:not([hidden])').wait_for(timeout=60000)
    page.wait_for_function("""() => {
      const c=document.querySelector('#flat-view');
      return c.getContext('2d').getImageData(8,8,1,1).data[3]>0;
    }""")
    assert page.evaluate('window.webglRequests')==[]
    assert page.evaluate('window.forbidden')==[]
    context.close()
    print('PASS portrait entry hint and compact landscape with lightweight snow view',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('zip',type=Path)
    parser.add_argument('--out',type=Path)
    a=parser.parse_args()
    if a.out:a.out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as playwright:
        with ZipFile(a.zip) as archive:
            assert sorted(n for n in archive.namelist() if n.endswith('index.html'))==['index.html']
            assert archive.testzip() is None
            archive.extractall(tmp)
        with serve(tmp) as origin:
            browser=playwright.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            run_world(browser,origin,a.out)
            run_fallback(browser,origin)
            browser.close()
