"""Verify the one-file XHS mirror renders models and requires no sidecar."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import re
import time
import threading
from playwright.sync_api import Error,sync_playwright
from companion_field import choose_companion

INIT="""(() => {
 const seen=window.previewSeen=[];
 let callback;
 Object.defineProperty(window,'ridgelinePetAsset',{
  configurable:true,
  set(fn){callback=fn},
  get(){return callback&&((id,data)=>{seen.push(id);return callback(id,data)})}
 });
})();"""

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        match=re.fullmatch(r'bytes=(\d+)-(\d+)',self.headers.get('Range',''))
        if not match:
            try:return super().do_GET()
            except (BrokenPipeError,ConnectionResetError):return
        file=Path(self.translate_path(self.path))
        if not file.is_file():self.send_error(404);return
        length=file.stat().st_size
        first,last=map(int,match.groups())
        if not 0<=first<=last<length:self.send_error(416);return
        self.send_response(206)
        self.send_header('Content-Type','text/html')
        self.send_header('Content-Range',f'bytes {first}-{last}/{length}')
        self.send_header('Content-Length',str(last-first+1))
        self.end_headers()
        with file.open('rb') as f:
            f.seek(first)
            self.wfile.write(f.read(last-first+1))

@contextmanager
def server(dir):
    http=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=dir))
    threading.Thread(target=http.serve_forever,daemon=True).start()
    try:yield f'http://127.0.0.1:{http.server_address[1]}'
    finally:http.shutdown();http.server_close()

def run(page,address,id,cdn_wait=210):
    external=[];errors=[];ranges=[]
    base=address.split('#')[0]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def warn(m):
        if m.type in ('error','warning') and any(x in m.text.lower() for x in ['companion load failed','preview package failed',"couldn't load texture"]):
            errors.append(m.text)
    page.on('console',warn)
    def observe(request):
        if not request.url.startswith(('https://','http://')):return
        if request.is_navigation_request() and request.resource_type=='document':return
        target=request.url.split('#')[0]
        if target!=base and not target.endswith('/favicon.ico'):external.append(target)
    page.on('request',observe)
    page.on('response',lambda res:ranges.append(res.status) if res.status==206 and res.url.split('#')[0]==base else None)
    try:
        page.goto(address,wait_until='commit',timeout=35000)
    except Error as e:
        if 'net::ERR_ABORTED' not in str(e):raise RuntimeError('Preview could not connect to '+base) from None
    if address.startswith('https:'):
        until=time.monotonic()+cdn_wait
        while time.monotonic()<until:
            state=page.evaluate("()=>[!!document.querySelector('#home-companion'),document.querySelector('#ridge-preview-status')?.textContent]")
            if state[0]:break
            if errors:raise RuntimeError(errors)
            print('CDN boot',state[1],len(ranges),'partial responses',flush=True)
            page.wait_for_timeout(12000)
        else:raise RuntimeError('CDN reader did not finish: '+str(state[1]))
    choose_companion(page,id)
    page.locator('#resort-choices [data-value=wanlong]').click()
    page.locator('#home [data-act=start]').click(timeout=20000)
    try:
        page.locator('#hud:not([hidden])').wait_for(timeout=75000)
    except Error:
        print('Preview launch diagnostics',{'errors':errors,'model':id,'seen':page.evaluate('window.previewSeen'),
            'notice':page.evaluate("document.querySelector('#loading')?.textContent?.trim()")},flush=True)
        raise
    page.wait_for_function('id=>window.previewSeen.includes(id)',arg=id,timeout=20000)
    page.wait_for_timeout(1500)
    assert page.locator('#gl').is_visible() and page.locator('#flat-view').is_hidden()
    assert page.locator('#kit-companion').text_content().strip() not in ('','无伴跑')
    assert not external and not errors,(external,errors)
    if address.startswith('http'):assert ranges,'Expected same-file range requests'
    print('PASS portrait',id,'same-file ranges',len(ranges),'no sidecar requests',flush=True)

def main():
    a=argparse.ArgumentParser()
    a.add_argument('local',type=Path);a.add_argument('sealed',nargs='?',type=Path);a.add_argument('token',nargs='?',type=Path)
    a.add_argument('--remote');a.add_argument('--out',type=Path,required=True)
    a.add_argument('--cdn-wait',type=int,default=210)
    a.add_argument('--models',nargs='+',default=['husky'])
    args=a.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    if bool(args.sealed)!=bool(args.token) or (args.remote and not args.sealed):a.error('sealed preview requires a token file')
    with sync_playwright() as p:
        args_chrome=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio']
        if os.environ.get('WANLONG_CDN_HTTP1'):args_chrome.extend(['--disable-http2','--disable-quic'])
        browser=p.chromium.launch(channel='chrome',args=args_chrome)
        ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1.15,has_touch=True,is_mobile=True)
        ctx.add_init_script(INIT)
        if not args.remote:
            for model in args.models:
                page=ctx.new_page();run(page,args.local.resolve().as_uri(),model)
                page.screenshot(path=args.out/(model+'-standalone.png'));page.close()
        if args.sealed:
            with server(args.sealed.resolve().parent) as origin:
                base=args.remote or origin+'/'+args.sealed.name
                if not args.remote:
                    page=ctx.new_page();page.goto(base,wait_until='commit',timeout=45000)
                    assert '完整预览链接' in page.locator('#ridge-preview-status').text_content()
                    page.close()
                page=ctx.new_page()
                run(page,base+'#review='+args.token.read_text().strip(),'bengal',args.cdn_wait)
                page.screenshot(path=args.out/('xhs-preview-cdn.png' if args.remote else 'xhs-preview-portrait.png'))
                page.close()
        browser.close()
if __name__=='__main__':main()
