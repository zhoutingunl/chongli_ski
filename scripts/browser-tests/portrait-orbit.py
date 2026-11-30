"""Exercise raw mobile touch drags in the generated offline release."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def captured(card):
    return card.locator('.portrait-render canvas').evaluate("""c=>{
      const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let ink=0;
      for(let i=3;i<rgba.length;i+=4)ink+=rgba[i]>10?1:0;
      return {ink,image:c.toDataURL()};
    }""")

def drag(cdp,card,dx,dy):
    card.scroll_into_view_if_needed()
    box=card.bounding_box()
    x=box['x']+box['width']*.50
    y=box['y']+box['height']*.44
    def step(t,xx,yy):
        pts=[{'x':xx,'y':yy,'id':3}] if t!='touchEnd' else []
        cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':pts})
    step('touchStart',x,y)
    for i in range(1,8): step('touchMove',x+i/7*dx,y+i/7*dy)
    step('touchEnd',x+dx,y+dy)

def run(page,url,out,asset_zip,launch):
    errors=[];requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda req:requests.append(req.url))
    page.goto(url,wait_until='commit')
    panel=page.locator('#panel')
    close=panel.locator('[data-act=close-panel]')
    cdp=page.context.new_cdp_session(page)
    page.locator('#home-rider:enabled').wait_for(timeout=100000)
    assert not any('/assets/pets/' in u for u in requests)
    for opener,pair,kind in [
        ('#home-rider',('boy','female'),'gender'),
        ('#home-companion',('bengal','shiba'),'companionId')
    ]:
        page.locator(opener).tap()
        a,b=(panel.locator('[data-preview='+id+']') for id in pair)
        before=panel.locator('[data-choice='+kind+'][aria-pressed=true]').get_attribute('data-value')
        assert panel.locator('canvas').count()==0
        assert '正面' not in a.inner_text() and '侧面' not in a.inner_text()
        drag(cdp,a,44,-3)
        a.locator('canvas').wait_for(timeout=50000)
        first=captured(a)
        assert first['ink']>400,(pair,first['ink'])
        drag(cdp,a,0,29)
        page.wait_for_function("""([id,prev])=>document.querySelector('[data-preview="'+id+'"] canvas')?.toDataURL()!==prev""",arg=[pair[0],first['image']],timeout=10000)
        second=captured(a)
        assert first['image']!=second['image'] and second['ink']>400,(pair,second['ink'])
        assert b.locator('canvas').count()==0
        drag(cdp,b,-47,24)
        b.locator('canvas').wait_for(timeout=50000)
        assert captured(b)['ink']>400
        assert captured(a)['image']==second['image'],pair
        if out:page.screenshot(path=out/(kind+('-zip' if asset_zip else '-html')+'.png'))
        close.tap();page.locator(opener).tap()
        assert captured(a)['image']==second['image'],pair
        assert panel.locator('[data-choice='+kind+'][aria-pressed=true]').get_attribute('data-value')==before
        close.tap()
        print('PASS',pair,'touch yaw and pitch, independent frames, selection unchanged',flush=True)
    if launch:
        page.locator('#home [data-act=start]').tap()
        page.locator('#hud:not([hidden])').wait_for(timeout=100000)
        assert page.locator('#gl').is_visible() and page.locator('#flat-view').is_hidden()
        print('PASS entering the 3D resort after using and closing both preview pages',flush=True)
    assert not errors,errors
    if asset_zip:
        rig_ids={u.split('/assets/pets/')[1].split('/')[0] for u in requests if u.endswith('/rig.js')}
        assert rig_ids=={'bengal','shiba'},rig_ids
        assert len([u for u in requests if u.endswith('/world.js')])==1
        assert all(u.startswith(url) for u in requests),requests
    else:
        assert not [u for u in requests if u.startswith(('http:','https:'))],requests

def main():
    ap=argparse.ArgumentParser();ap.add_argument('target',type=Path);ap.add_argument('--out',type=Path);ap.add_argument('--launch',action='store_true')
    args=ap.parse_args();out=args.out
    if out:out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        ctx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=1.2,has_touch=True,is_mobile=True)
        if args.target.suffix=='.zip':
            with ZipFile(args.target) as z:z.extractall(temp)
            server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=temp))
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:run(ctx.new_page(),f'http://127.0.0.1:{server.server_port}/',out,True,args.launch)
            finally:server.shutdown();server.server_close()
        else:run(ctx.new_page(),args.target.resolve().as_uri(),out,False,args.launch)
        b.close()

if __name__=='__main__':main()
