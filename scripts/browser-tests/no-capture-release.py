"""Verify that both release artifacts are playable without media permissions."""
import argparse
from importlib import import_module
from pathlib import Path
import tempfile
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

platform=import_module('art-storage-release')
BLOCKED="""(() => {
  const queries=window.mediaAccess=[];
  const deny=name=>()=>{queries.push(name);throw new Error('Unexpected media access: '+name);};
  window.MediaRecorder=deny('MediaRecorder');
  HTMLCanvasElement.prototype.captureStream=deny('captureStream');
  if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=deny('getUserMedia');
  if(window.xhs){
    const tool=window.xhs.miniTool,get=tool.getStorage;
    tool.getStorage=async ({key})=>{
      if(key==='ridgeline.videos.v1')queries.push(key);
      return get({key});
    };
    for(const name of ['saveImageToPhotosAlbum','saveVideoToPhotosAlbum','chooseImage','postNote',
      'share','writeTempFile','saveFile','writeFile','getFileStorageInfo'])tool[name]=deny(name);
  }
})();"""
MEDIA_UI='input[type=file], video, #photo-dialog, #video-dialog, #base-media, .camera-tray, #tray-photo, #tray-record, [data-photo], [data-act=share], [data-act=photo], [data-act=record]'
SIGNATURES=('MediaRecorder','saveImageToPhotosAlbum','saveVideoToPhotosAlbum','captureStream','getUserMedia',
    'photo_publish','video_publish','ridgeline.videos.v1','id="photo-dialog"','id="video-dialog"')

def assert_no_media(page):
    assert not page.locator(MEDIA_UI).count()
    assert page.evaluate('window.mediaAccess')==[]

def verify(browser,url,native,out):
    page=browser.new_page(viewport={'width':844,'height':390} if native else {'width':390,'height':844},
        is_mobile=True,has_touch=True)
    if native:page.add_init_script(platform.INIT+'\n'+BLOCKED)
    else:page.add_init_script(BLOCKED)
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(url,wait_until='domcontentloaded')
    prefix='minitool' if native else 'single-page'
    start=page.locator('#home [data-act=start]:enabled')
    start.wait_for(timeout=30000)
    assert_no_media(page)
    start.tap()
    hud=page.locator('#hud:not([hidden])')
    hud.wait_for(timeout=90000)
    assert_no_media(page)
    page.keyboard.press('p');page.keyboard.press('b')
    assert_no_media(page)
    # The independent point-of-view switch remains available in 3D.
    pov=hud.locator('[data-act=pov]')
    previous=pov.get_attribute('aria-pressed')
    pov.tap()
    assert previous!=pov.get_attribute('aria-pressed')
    # Summit viewing hides the riding controls until the skier pushes off.
    hud.locator('[data-drive=up]').tap()
    view=hud.locator('#pov-label')
    previous=view.inner_text()
    hud.locator('#view-shortcut').tap()
    assert previous!=view.inner_text()
    hud.locator('[data-act=pause]').tap()
    assert_no_media(page)
    page.locator('#pause-nav [data-act=help]').tap()
    guide=page.locator('#panel').inner_text()
    assert not any(word in guide for word in ['拍照','录像','相册','分享雪场'])
    assert not errors,errors
    if out: page.screenshot(path=out/(prefix+'-controls.png'))
    page.close()
    print('PASS',prefix,'no media UI/bridge calls; camera controls and help work',flush=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('html',type=Path);parser.add_argument('zip',type=Path)
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    if args.out:args.out.mkdir(parents=True,exist_ok=True)
    for term in SIGNATURES:assert term not in args.html.read_text(),term
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as playwright:
        with ZipFile(args.zip) as archive:
            assert not archive.testzip()
            for name in ['index.html','app.js','world.js','app.css']:
                entry=archive.read(name).decode()
                for term in SIGNATURES:assert term not in entry,(name,term)
            archive.extractall(temp)
        browser=playwright.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        with platform.served(temp) as origin:verify(browser,origin,True,args.out)
        verify(browser,args.html.resolve().as_uri(),False,args.out)
        browser.close()

if __name__=='__main__':main()
