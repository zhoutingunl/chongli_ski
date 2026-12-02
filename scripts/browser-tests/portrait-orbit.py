"""Exercise raw mobile touch drags in an offline release or Vite source URL."""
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
      let ink=0,alpha='',left=c.width,top=c.height,right=0,bottom=0;
      for(let i=3;i<rgba.length;i+=4){
        if(rgba[i]>10){
          ink++;
          const n=(i-3)/4,x=n%c.width,y=Math.floor(n/c.width);
          left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
        }
        alpha+=String.fromCharCode(rgba[i]);
      }
      return {ink,image:c.toDataURL(),silhouette:btoa(alpha),size:[c.width,c.height],bounds:[left,top,right,bottom]};
    }""")

def poster_bounds(card,size):
    return card.evaluate('''async (card,[w,h])=>{
      const poster=card.querySelector('.fitting-model,.pet-model');
      const slot=card.querySelector('.portrait-render'),css=getComputedStyle(poster);
      const [cols,rows]=card.dataset.kind==='rider'?[6,12]:[4,3];
      const col=parseFloat(css.backgroundPositionX)/100*(cols-1);
      const row=parseFloat(css.backgroundPositionY)/100*(rows-1);
      const img=new Image();img.src=css.backgroundImage.replace(/^url\\(["']?|["']?\\)$/g,'');
      await img.decode();
      const cellW=img.width/cols,cellH=img.height/rows;
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const ctx=c.getContext('2d'),pw=w*poster.clientWidth/slot.clientWidth;
      ctx.drawImage(img,Math.round(col)*cellW,Math.round(row)*cellH,cellW,cellH,(w-pw)/2,0,pw,h);
      const rgba=ctx.getImageData(0,0,w,h).data;
      let left=w,top=h,right=0,bottom=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(rgba[(y*w+x)*4+3]>10){
        left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
      }
      return [left,top,right,bottom];
    }''',size)

def drag(cdp,card,dx,dy):
    card.scroll_into_view_if_needed()
    box=card.bounding_box()
    x=round(box['x']+box['width']*.50)
    y=round(box['y']+box['height']*.50)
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
    page.goto(url,wait_until='load')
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
        a.tap();b.tap()
        drag(cdp,a,3,2)
        assert panel.locator('canvas').count()==0
        assert a.get_attribute('data-portrait-state') is None
        assert b.get_attribute('data-portrait-state') is None
        drag(cdp,a,44,-3)
        a.locator('canvas').wait_for(timeout=50000)
        first=captured(a)
        assert first['ink']>400,(pair,first['ink'])
        drag(cdp,a,0,29)
        page.wait_for_function("""([id,prev])=>{
          const canvas=document.querySelector('[data-preview="'+id+'"] canvas');return canvas&&canvas.toDataURL()!==prev;
        }""",arg=[pair[0],first['image']],timeout=10000)
        second=captured(a)
        assert first['image']!=second['image'] and second['ink']>400,(pair,second['ink'])
        a.tap()
        assert captured(a)['image']==second['image'],pair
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
    elif url.startswith('file:'):
        assert not [u for u in requests if u.startswith(('http:','https:'))],requests

def rotation_frames(browser,url,angle):
    # Keep the local layouts identical while rotating the fitting UI in screen
    # space, as in a portrait container simulating landscape.
    ctx=browser.new_context(viewport={'width':900,'height':900},device_scale_factor=1.2,has_touch=True,is_mobile=True)
    try:
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        cdp=ctx.new_cdp_session(page)
        page.goto(url,wait_until='load')
        page.add_style_tag(content=f'#overlay{{transform:rotate({angle}deg)}}')
        panel=page.locator('#panel')
        frames={}
        for opener,ids in [('#home-rider',('male','female')),('#home-companion',('shiba',))]:
            page.locator(opener).tap()
            if opener=='#home-rider':panel.locator('[data-choice=gear][data-value=ski]').tap()
            for id in ids:
                card=panel.locator(f'[data-preview={id}]')
                slot=card.locator('.portrait-render')
                card.tap()
                assert slot.locator('canvas').count()==0,(angle,id)
                # A pair of opposite keyboard steps returns to the exact atlas pose,
                # letting us compare the live model's size against the original art.
                card.press('ArrowRight');card.press('ArrowLeft')
                slot.locator('canvas').wait_for(timeout=50000)
                page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
                local=slot.evaluate('el=>[el.clientWidth,el.clientHeight]')
                screen=slot.bounding_box()
                if angle:
                    assert abs(screen['width']-local[1])<=1 and abs(screen['height']-local[0])<=1,(id,local,screen)
                initial=captured(card)
                w,h=initial['size']
                assert abs(w-h*local[0]/local[1])<=2,(angle,id,initial['size'],local,screen)
                assert initial['ink']>400,(angle,id,initial['ink'])
                poster=poster_bounds(card,initial['size'])
                assert max(abs(given-expected) for given,expected in zip(initial['bounds'],poster))<=3,(angle,id,initial['bounds'],poster)
                images=[initial]
                for dx,dy in [(52,0),(0,25)]:
                    sx,sy=(-dy,dx) if angle==90 else (dy,-dx) if angle==-90 else (dx,dy)
                    drag(cdp,card,sx,sy)
                    page.wait_for_function('''([id,before])=>{
                      const canvas=document.querySelector(`[data-preview=${id}] canvas`);return canvas&&canvas.toDataURL()!==before;
                    }''',arg=[id,images[-1]['image']],timeout=10000)
                    page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
                    frame=captured(card)
                    assert frame['ink']>400,(angle,id,frame['ink'])
                    assert frame['silhouette']!=images[-1]['silhouette'],(angle,id,dx,dy)
                    images.append(frame)
                card.tap()
                assert captured(card)['image']==images[-1]['image'],(angle,id)
                frames[id]=images
            close=panel.locator('[data-act=close-panel]')
            close.tap()
            page.locator(opener).tap()
            # Deliberately change the local shape without redrawing the cached
            # snapshots; their bitmap is letterboxed instead of stretched.
            narrower=page.add_style_tag(content='#panel .portrait-render{right:28px}')
            for id in ids:
                card=panel.locator(f'[data-preview={id}]')
                canvas=card.locator('canvas')
                assert canvas.evaluate("c=>getComputedStyle(c).objectFit")=='contain'
                assert captured(card)['image']==frames[id][-1]['image'],(angle,id)
            narrower.evaluate('style=>style.remove()')
            close.tap()
        assert not errors,errors
        return frames
    finally:ctx.close()

def main():
    ap=argparse.ArgumentParser();ap.add_argument('target',type=Path,nargs='?');ap.add_argument('--url');ap.add_argument('--out',type=Path);ap.add_argument('--launch',action='store_true')
    args=ap.parse_args();out=args.out
    if bool(args.target)==bool(args.url):ap.error('provide exactly one of target or --url')
    if out:out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        ctx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=1.2,has_touch=True,is_mobile=True)
        def test_url(url,asset_zip=False):
            try:run(ctx.new_page(),url,out,asset_zip,args.launch)
            finally:ctx.close()
            baseline=rotation_frames(b,url,0)
            for angle in (90,-90):
                rotated=rotation_frames(b,url,angle)
                for id,frames in baseline.items():
                    for stage,reference,actual in zip(('neutral','horizontal drag','vertical drag'),frames,rotated[id]):
                        # The wardrobe colour can differ on a fresh profile;
                        # compare shape and pose independently of material.
                        assert reference['size']==actual['size'],(id,angle,stage)
                        assert reference['silhouette']==actual['silhouette'],(id,angle,stage)
                print('PASS',angle,'°: male, female, shiba match unrotated tap and both drag axes',flush=True)
        if args.url:test_url(args.url)
        elif args.target.suffix=='.zip':
            with ZipFile(args.target) as z:z.extractall(temp)
            server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=temp))
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:test_url(f'http://127.0.0.1:{server.server_port}/',True)
            finally:server.shutdown();server.server_close()
        else:test_url(args.target.resolve().as_uri())
        b.close()

if __name__=='__main__':main()
