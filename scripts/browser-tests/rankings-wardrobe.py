"""Verify automatic package leaderboards, colour-only wardrobe and no misleading native author hint."""
import argparse
import tempfile
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from importlib import import_module

platform=import_module('art-storage-release')
CONFIG="""({
  gear:'board',gender:'male',color:'#476d91',resort:'wanlong',view:'follow',quality:'lite',language:'zh',music:false,headwear:'pom',headwearColour:'#a93d35'
})"""
RANK_RUN='wanlong-piste-15'  # Silver Dragon; not in the seeded known pistes.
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
  const denyIfRequested=()=>{if(sessionStorage.getItem('testDenyRanks'))throw {errCode:1005};};
  window.testRanks=[];
  Object.assign(window.xhs.miniTool,{
    getRankList:async ({board,period})=>{
      window.testRanks.push(['list',board,period]);
      denyIfRequested();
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
    getMyRank:async ({board,period})=>{
      window.testRanks.push(['mine',board,period]);
      denyIfRequested();
      return stored[board]?{status:'EXACT',rank:15,score:stored[board]}:{status:'NOT_PARTICIPATING'};
    },
    submitScore:async ({board,score})=>{
      window.testRanks.push(['submit',board,score]);
      denyIfRequested();
      return {score:stored[board]=score};
    }
  });
})();""".replace('CONFIG',CONFIG)

def rank_submits(page):
    return page.evaluate("window.testRanks.filter(([kind])=>kind==='submit')")

def finish_rank_run(page,previous_metres):
    prior_submits=rank_submits(page)
    page.locator('#station-card [data-act=launch-trail]').tap(timeout=100000)
    page.wait_for_function("window.testWorld?.sim.mode==='run'")
    assert page.evaluate('window.testWorld.sim.route.id')==RANK_RUN
    # Observe a real HUD sample with changed activity, but no score upload.
    page.evaluate('window.testWorld.sim.travel=620')
    page.wait_for_function("""previous => {
      const {devices}=JSON.parse(localStorage.getItem('native:ridgeline.activity.v1'));
      return Object.values(devices).reduce((metres,part)=>metres+part.metres,0)>=previous+620;
    }""",arg=previous_metres)
    assert rank_submits(page)==prior_submits

    # Represent the skipped part of this named piste with the real split
    # accumulator. Leave the last few centimetres (and the finish event) to
    # the world loop; the last ~30 m are below the ordinary HUD sample threshold.
    page.evaluate("""() => {
      const s=window.testWorld.sim,r=s.route,along=r.length-.18,f=r.glideFrame(along),y=s.data.height(f.x,f.z);
      s.splits.add(s.pisteName(r.resort+'/'+r.name),650,60);
      Object.assign(s,{along,x:f.x,z:f.z,ground:y,y,speed:1,heading:f.angle,travelHeading:f.angle,travel:650,elapsed:60});
      s.surface();
    }""")
    page.locator('#base-summary:not([hidden])').wait_for()
    return page.evaluate('Math.round(window.testWorld.sim.travel)')

def check_native(browser,origin,out):
    page=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=1.5,has_touch=True,is_mobile=True)
    page.add_init_script(platform.INIT+'\n'+NATIVE)

    def hook_world(route):
        response=route.fetch()
        route.fulfill(response=response,body=response.text()+platform.WORLD_HOOK)

    page.route('**/world.js',hook_world)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin)
    open_home=lambda key:page.locator('#home [data-act='+key+']:enabled').tap(timeout=25000)
    panel=page.locator('#panel')
    close=lambda:panel.locator('[data-act=close-panel]').tap()
    choose=lambda kind,value:panel.locator('[data-choice='+kind+'][data-value="'+value+'"]').tap()
    own=panel.locator('.ski-board-own')
    manual_submit=panel.locator('[data-act=rank-submit]')
    def open_finish():
        page.locator('#base-summary').wait_for()
        page.locator('#hud [data-act=pause]').tap()
        page.locator('#pause-nav [data-act=finish]').tap()

    def restart():
        open_finish()
        panel.locator('.finish-actions [data-act=restart]').tap()

    def open_base_records():
        open_finish()
        panel.locator('.finish-actions [data-act=records]').tap()

    def assert_fallback(metres):
        panel.get_by_role('heading',name='滑行记录').wait_for()
        assert panel.locator('.ski-board-empty').count()==0
        assert panel.locator('.ski-board-row').count()==0 and manual_submit.count()==0
        assert own.locator('strong').text_content()==f'{metres/1000:.2f} km'

    open_home('records')
    panel.get_by_text('55.30 km').wait_for()
    assert panel.get_by_role('heading',name='排行榜').is_visible()
    assert panel.locator('.ski-board-row').count()==6
    assert own.locator('strong').text_content()=='32.77 km'
    assert panel.get_by_text('雪脊 <test>').count()==1 and panel.get_by_text('旧计时赛').count()==0
    assert manual_submit.count()==0
    page.screenshot(path=out/'rankings-portrait-fixture.png')
    choose('recordTab','explored')
    panel.get_by_text('24 条').wait_for()
    assert own.locator('strong').text_content()=='2 条' and manual_submit.count()==0
    calls=page.evaluate('window.testRanks')
    assert {tuple(c) for c in calls}=={(kind,board,'all') for kind in ('list','mine') for board in (1,2)},calls
    close()

    open_home('map')
    choose('route',RANK_RUN)
    panel.locator('[data-act=apply-route]:enabled').tap()
    metres=32765
    metres+=finish_rank_run(page,metres)
    submits=rank_submits(page)
    assert sorted(submits)==[['submit',1,999999+metres/1e9],['submit',2,999999+3/65536]],submits
    open_base_records()
    own.get_by_text('#15',exact=True).wait_for()
    assert own.locator('strong').text_content()=='3 条' and manual_submit.count()==0
    choose('recordTab','distance')
    own.get_by_text('#15',exact=True).wait_for()
    assert own.locator('strong').text_content()==f'{metres/1000:.2f} km' and manual_submit.count()==0
    assert rank_submits(page)==submits
    close()

    restart()
    metres+=finish_rank_run(page,metres)
    submits=submits+[['submit',1,999999+metres/1e9]]
    assert rank_submits(page)==submits
    open_base_records()
    own.get_by_text('#15',exact=True).wait_for()
    assert own.locator('strong').text_content()==f'{metres/1000:.2f} km'
    choose('recordTab','explored')
    own.get_by_text('#15',exact=True).wait_for()
    assert own.locator('strong').text_content()=='3 条' and manual_submit.count()==0
    assert rank_submits(page)==submits
    page.set_viewport_size({'width':844,'height':390})
    page.screenshot(path=out/'rankings-landscape-fixture.png')
    close()
    page.set_viewport_size({'width':390,'height':844})

    page.evaluate("sessionStorage.setItem('testDenyRanks','1')")
    restart()
    metres+=finish_rank_run(page,metres)
    submits=submits+[['submit',1,999999+metres/1e9]]
    assert rank_submits(page)==submits
    open_base_records()
    choose('recordTab','distance')
    assert_fallback(metres)
    assert rank_submits(page)==submits
    page.reload()
    open_home('records')
    assert_fallback(metres)
    assert not rank_submits(page)
    close()
    page.locator('#home-rider:enabled').tap()
    assert panel.locator('[data-preview][data-kind=rider]').count()==4
    assert panel.locator('.wardrobe-stage,[data-choice=headwear],[data-choice=portraitFocus]').count()==0
    assert panel.locator('[data-choice=gear]').count()==2
    assert panel.locator('[data-choice=color]').count()==12
    page.screenshot(path=out/'wardrobe-restored.png')
    male=panel.locator('[data-preview=male]')
    male.press('ArrowLeft')
    male.locator('canvas').wait_for(timeout=25000)
    page.screenshot(path=out/'wardrobe-restored-rotated.png')
    choose('gear','ski')
    choose('color','#164f9c')
    saved=page.evaluate("JSON.parse(localStorage.getItem('native:ridgeline.preferences.v1'))")
    assert saved['gear']=='ski' and saved['color']=='#164f9c'
    assert 'headwear' not in saved and 'headwearColour' not in saved
    close()
    open_home('environment')
    choose('artEnabled','on')
    assert panel.locator('[data-choice=artScene]').count()>0
    assert panel.locator('[data-choice=artScene][data-value=woodblock]').inner_text()=='浮世雪国'
    assert '关注' not in page.locator('#toast').text_content()
    page.screenshot(path=out/'native-art-styles.png')
    close()
    page.locator('#home-companion:enabled').tap()
    choose('companionId','husky')
    assert panel.locator('[data-value=husky][aria-pressed=true]').count()==1
    assert '关注' not in page.locator('#toast').text_content()
    close()
    page.reload()
    page.locator('#home-rider:enabled').tap()
    assert panel.locator('[data-choice=gear][aria-pressed=true]').get_attribute('data-value')=='ski'
    assert panel.locator('[data-choice=color][aria-pressed=true]').get_attribute('data-value')=='#164f9c'
    assert not errors,errors
    page.close()
    print('PASS packaged read-only leaderboards, finish-only scores, denied permission, fitting room and native art styles without an author hint',flush=True)

def check_runout_settlements(browser,origin):
    for route, mode in [('genting-piste-3a','board'),('genting-venue-moguls','continue')]:
        page=browser.new_page(viewport={'width':844,'height':390},has_touch=True,is_mobile=True)
        page.add_init_script(platform.INIT+'\n'+NATIVE)

        def observe_world(req):
            response=req.fetch()
            req.fulfill(response=response,body=response.text()+platform.WORLD_HOOK)

        page.route('**/world.js',observe_world)
        try:
            page.goto(origin)
            page.locator('#home [data-act=map]:enabled').tap(timeout=25000)
            panel=page.locator('#panel')
            panel.locator('.route-choice[data-value='+route+']').tap(timeout=25000)
            panel.locator('[data-act=apply-route]:enabled').tap()
            page.locator('#station-card [data-act=launch-trail]').tap(timeout=90000)
            page.wait_for_function("window.testWorld?.sim.mode==='run'")
            page.evaluate('''mode=>{
              const world=window.testWorld,s=world.sim,r=s.route,along=r.length-(mode==='board'?24:20);
              const f=r.glideFrame(along),y=s.data.height(f.x,f.z);
              const split=s.pisteName(r.resort+'/'+r.name);
              if(split)s.splits.add(split,620,60);
              Object.assign(s,{along,x:f.x,z:f.z,y,ground:y,speed:mode==='board'?0:9,travel:620,
                elapsed:60,heading:f.angle,travelHeading:f.angle});
              s.surface();
              if(mode==='continue')world.input.boost=true;
            }''',mode)
            if mode=='board':
                lift=page.locator('#near-lift')
                lift.wait_for()
                assert page.evaluate('window.testWorld.sim.mode')=='run'
                assert not rank_submits(page)
                lift.tap()
                page.locator('#lift-strip:not([hidden])').wait_for()
            else:
                page.wait_for_function("window.testWorld.sim.route.approach?.target==='芍药花'")
                page.evaluate('window.testWorld.input.boost=false')
                assert page.evaluate('window.testWorld.sim.mode')=='run'
            page.wait_for_function("window.testRanks.some(([kind,board])=>kind==='submit'&&board===1)",timeout=7000)
            assert sum(call[1]==1 for call in rank_submits(page))==1
            assert page.locator('#base-summary').is_hidden()
            print('PASS XHS ranking auto-submit from runout '+mode,flush=True)
        finally:
            page.close()


def check_preview(browser,html):
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
    page.add_init_script("localStorage.setItem('ridgeline.preferences.v1',JSON.stringify("+CONFIG+"));")
    # The single-file build has enabled markup before its inline script runs.
    page.goto(html.as_uri(),wait_until='load')
    panel=page.locator('#panel')
    page.locator('#home [data-act=records]:enabled').tap(timeout=30000)
    panel.get_by_role('heading',name='滑行记录').wait_for()
    assert panel.locator('.ski-board-own strong').is_visible()
    assert panel.locator('.ski-board-empty, .ski-board-caption b').count()==0
    panel.locator('[data-act=close-panel]').tap()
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
    parser.add_argument('--settlement-only',action='store_true')
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        with ZipFile(args.zip) as archive:archive.extractall(temp)
        browser=playwright.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        with platform.served(temp) as origin:
            check_runout_settlements(browser,origin)
            if not args.settlement_only:check_native(browser,origin,args.out)
        if not args.settlement_only:check_preview(browser,args.html.resolve())
        browser.close()

if __name__=='__main__':main()
