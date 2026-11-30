"""Verify the packaged leaderboards, restored fitting room and container-only author hint."""
import argparse
import tempfile
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from importlib import import_module

platform=import_module('art-storage-release')
CONFIG="""({
  gear:'board',gender:'male',color:'#476d91',resort:'wanlong',view:'follow',language:'zh',music:false,headwear:'pom',headwearColour:'#a93d35'
})"""
NATIVE="""(() => {
  const state=window.localStorage;
  const p='native:ridgeline.';
  const save=(k,value)=>state.setItem(p+k,JSON.stringify(value));
  if(!state.getItem(p+'preferences.v1'))save('preferences.v1',CONFIG);
  if(!state.getItem(p+'activity.v1'))save('activity.v1',{
    known:['wanlong/金龙道','wanlong/玉龙道'],
    devices:{testDevice:{metres:32765,visits:{'wanlong/金龙道':8,'wanlong/玉龙道':1}}},legacyDistances:{}
  });
  const stored={};
  const score=(board,n)=>999999+n/(board===1?1e9:65536);
  window.testRanks=[];
  Object.assign(window.xhs.miniTool,{
    getRankList:async ({board,period})=>{
      window.testRanks.push(['list',board,period]);
      if(sessionStorage.getItem('testDenyRanks'))throw {errCode:1005};
      return {data:[
        {rank:1,nickname:'银松',score:score(board,board===1?55300:24)},
        {rank:2,nickname:'山风',score:score(board,board===1?38700:17)},
        {rank:3,nickname:'雪脊 <test>',score:score(board,board===1?38000:15)},
        {rank:4,nickname:'松间滑手',score:score(board,board===1?31900:14)},
        {rank:5,nickname:'岚山',score:score(board,board===1?27500:11)},
        {rank:6,nickname:'石缝里的雪',score:score(board,board===1?25900:9)},
        {rank:7,nickname:'旧计时赛',score:982441}
      ]};
    },
    getMyRank:async ({board,period})=>stored[board]?{status:'EXACT',rank:15,score:stored[board]}:{status:'UNRANKED'},
    submitScore:async ({board,score})=>{window.testRanks.push(['submit',board,score]);return {score:stored[board]=score};}
  });
})();""".replace('CONFIG',CONFIG)

def check_native(browser,origin,out):
    page=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1.5,has_touch=True,is_mobile=True)
    page.add_init_script(platform.INIT+'\n'+NATIVE)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin)
    open_home=lambda key:page.locator('#home [data-act='+key+']:enabled').tap(timeout=25000)
    panel=page.locator('#panel')
    close=lambda:panel.locator('[data-act=close-panel]').tap()
    choose=lambda kind,value:panel.locator('[data-choice='+kind+'][data-value="'+value+'"]').tap()
    open_home('records')
    panel.get_by_text('55.30 km').wait_for()
    assert panel.locator('.ski-board-row').count()==6
    assert panel.locator('.ski-board-own strong').text_content()=='32.77 km'
    assert panel.get_by_text('雪脊 <test>').count()==1 and panel.get_by_text('旧计时赛').count()==0
    page.screenshot(path=out/'rankings-portrait-fixture.png')
    panel.locator('[data-act=rank-submit]:enabled').tap()
    panel.get_by_text('#15').wait_for()
    choose('recordTab','explored')
    panel.get_by_text('24 条').wait_for()
    assert panel.locator('.ski-board-own strong').text_content()=='2 条'
    panel.locator('[data-act=rank-submit]:enabled').tap()
    panel.get_by_text('#15').wait_for()
    calls=page.evaluate('testRanks')
    submits=[c for c in calls if c[0]=='submit']
    assert [c[1] for c in submits]==[1,2] and len(submits)==2,calls
    assert abs((submits[0][2]-999999)*1e9-32765)<.1 and abs((submits[1][2]-999999)*65536-2)<1e-6
    assert all(c[2]=='all' for c in calls if c[0]=='list')
    page.set_viewport_size({'width':844,'height':390})
    page.screenshot(path=out/'rankings-landscape-fixture.png')
    page.evaluate("sessionStorage.setItem('testDenyRanks','1')")
    page.reload()
    open_home('records')
    panel.get_by_text('公开榜在支持排行榜的小红书小工具里查看。',exact=False).wait_for()
    assert panel.locator('.ski-board-own strong').text_content()=='32.77 km'
    close()
    page.set_viewport_size({'width':390,'height':844})
    page.locator('#home-rider:enabled').tap()
    assert panel.locator('[data-preview][data-kind=rider]').count()==4
    assert panel.locator('.wardrobe-stage,[data-choice=headwear],[data-choice=portraitFocus]').count()==0
    assert panel.locator('[data-choice=gear]').count()==2
    assert panel.locator('[data-choice=color]').count()==6
    page.screenshot(path=out/'wardrobe-restored.png')
    male=panel.locator('[data-preview=male]')
    male.press('ArrowLeft')
    male.locator('canvas').wait_for(timeout=25000)
    page.screenshot(path=out/'wardrobe-restored-rotated.png')
    choose('gear','ski')
    choose('color','#aa5536')
    saved=page.evaluate("JSON.parse(localStorage.getItem('native:ridgeline.preferences.v1'))")
    assert saved['gear']=='ski' and saved['color']=='#aa5536'
    assert 'headwear' not in saved and 'headwearColour' not in saved
    close()
    open_home('environment')
    choose('artEnabled','on')
    assert panel.locator('[data-choice=artScene]').count()>0
    toast=page.locator('#toast.show')
    page.wait_for_function("document.querySelector('#toast.show')?.textContent.includes('可以先关注作者')",timeout=5000)
    page.screenshot(path=out/'native-author-hint.png')
    close()
    page.locator('#home-companion:enabled').tap()
    choose('companionId','husky')
    assert panel.locator('[data-value=husky][aria-pressed=true]').count()==1
    assert '可以先关注作者' in toast.text_content()
    close()
    page.reload()
    page.locator('#home-rider:enabled').tap()
    assert panel.locator('[data-choice=gear][aria-pressed=true]').get_attribute('data-value')=='ski'
    assert panel.locator('[data-choice=color][aria-pressed=true]').get_attribute('data-value')=='#aa5536'
    assert not errors,errors
    page.close()
    print('PASS packaged leaderboard scores, restored fitting room and native hints',flush=True)

def check_preview(browser,html):
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
    page.add_init_script("localStorage.setItem('ridgeline.preferences.v1',JSON.stringify("+CONFIG+"));")
    page.goto(html.as_uri(),wait_until='commit')
    panel=page.locator('#panel')
    page.locator('#home [data-act=environment]:enabled').tap(timeout=30000)
    panel.locator('[data-choice=artEnabled][data-value=on]').tap()
    assert panel.locator('[data-choice=artScene]').count()>0
    assert '作者' not in page.locator('#toast').text_content()
    panel.locator('[data-act=close-panel]').tap()
    page.locator('#home-companion:enabled').tap()
    panel.locator('[data-choice=companionId][data-value=bengal]').tap()
    assert panel.locator('[data-choice=companionId][data-value=bengal][aria-pressed=true]').count()==1
    assert '作者' not in page.locator('#toast').text_content()
    page.close()
    print('PASS no author hint in standalone HTML',flush=True)

def main():
    parser=argparse.ArgumentParser()
    for arg in ('zip','html','out'):parser.add_argument(arg,type=Path)
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        with ZipFile(args.zip) as archive:archive.extractall(temp)
        browser=playwright.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        with platform.served(temp) as origin:check_native(browser,origin,args.out)
        check_preview(browser,args.html.resolve())
        browser.close()

if __name__=='__main__':main()
