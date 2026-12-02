"""Check fresh summit poses and selected departures in both renderers."""
import json
import math


def angular_error(a, b):
    return abs(math.remainder(a - b, 2 * math.pi))


def check_summits(browser, base):
    for flat in (False, True):
        page = browser.new_page(viewport={'width': 844, 'height': 390}, has_touch=True)
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))

        def seed_summit(req):
            response = req.fetch()
            body = response.text().replace('function summitSpawn(side,lift,random=Math.random)',
                                           'function summitSpawn(side,lift,random=window.rollSummit)')
            req.fulfill(response=response, body=body)

        def observe_summit(req):
            response = req.fetch()
            probe = """
            window.summitProbe=()=>{
              const s=world.sim,options=s.navigation.nearbyChoices(s)?.options||[];
              const diff=o=>Math.abs(Math.atan2(Math.sin(o.heading-s.heading),Math.cos(o.heading-s.heading)));
              const outlet=options.reduce((best,o)=>!best||diff(o)<diff(best)?o:best,null);
              return {screen,flat:!!world.flat,heading:s.heading,facing:world.facing,pos:[s.x,s.z],
                name:outlet?.name,bearing:outlet?.heading,target:s.approach?.target,
                route:s.route.id,startHeading:s.route.frame(0).angle,rolls:window.summitRolls};
            };
            window.turnSummit=()=>world.orbit(34,0);
            """
            req.fulfill(response=response, body=response.text()+'\n'+probe)

        def skip_webgl_raster(req):
            response = req.fetch()
            # Exercise actual camera/navigation state and the normal frame loop;
            # this test doesn't compare pixels, so skip costly software draw calls.
            body = response.text().replace('function renderFrame(){', 'function renderFrame(){if(window.summitProbe)return;')
            req.fulfill(response=response, body=body)

        def force_lightweight(req):
            response = req.fetch()
            req.fulfill(response=response, body=response.text().replace('isMiniTool = false', 'isMiniTool = true'))

        def mini_entry(req):
            response = req.fetch()
            html = response.text().replace('<div class="departure-resort">',
                                           '<p id="boot-status"></p><div class="departure-resort">')
            req.fulfill(response=response, body=html)

        def state():
            return page.evaluate('summitProbe()')

        def facing(name, rolls):
            s = state()
            assert s['screen'] == 'summit' and s['flat'] == flat, s
            assert s['name'] == name and s['rolls'] == rolls, s
            assert angular_error(s['heading'], s['bearing']) < 1e-5, s
            assert angular_error(s['heading'], s['facing']) < 1e-5, s
            return s

        try:
            prefs = dict(resort='wanlong', gear='ski', quality='lite', sound=False, music=False,
                         assist=True, variedMoves=False, time='day', weather='clear', view='follow')
            page.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(prefs))+');'
                                 'window.summitRolls=0;window.rollSummit=()=>['
                                 '.01,.99,.99,.99][window.summitRolls++];')
            page.route('**/src/navigation.js*', seed_summit)
            page.route('**/src/main.js*', observe_summit)
            if flat:
                page.route(base+'/', mini_entry)
                page.route('**/src/platform.js*', force_lightweight)
                page.route('**/src/world.js*', lambda req: req.abort())
            else:
                page.route('**/src/world.js*', skip_webgl_raster)
            page.goto(base)
            start = page.locator('#home [data-act=start]')
            card = page.locator('#station-card')
            panel = page.locator('#panel')
            nav = page.locator('#pause-nav')
            start.tap(no_wait_after=True)
            card.wait_for(timeout=90000)
            initial = facing('金龙道', 1)
            page.evaluate('turnSummit()')
            page.locator('#look-reset').tap(no_wait_after=True)
            page.locator('.hud-tools [data-act=pause]').tap(no_wait_after=True)
            panel.locator('[data-act=close-panel]').tap(no_wait_after=True)
            page.wait_for_function('Math.abs(summitProbe().facing-summitProbe().heading)<1e-5')
            assert facing('金龙道', 1)['pos'] == initial['pos']

            # Downhill arrival doesn't roll. Riding back up to the same lodge
            # picks a new mouth, and neutral push-off follows that mouth.
            for screen, rolls in (('station', 1), ('summit', 2)):
                card.locator('[data-act=lift]').tap(no_wait_after=True)
                page.locator('[data-act=skip-lift]').tap(no_wait_after=True)
                s = state()
                assert s['screen'] == screen and s['rolls'] == rolls, s
            assert facing('海龙道', 2)['pos'] == initial['pos']
            page.keyboard.press('ArrowUp')
            page.wait_for_function("summitProbe().screen==='run'")
            assert state()['target'] == '海龙道'

            page.locator('.hud-tools [data-act=pause]').tap(no_wait_after=True)
            nav.locator('[data-act=home]').tap(no_wait_after=True)
            start.tap(no_wait_after=True)
            card.wait_for()
            facing('海龙道', 3)
            card.locator('[data-act=map]').tap(no_wait_after=True)
            panel.locator('[data-choice=route][data-value=wanlong-piste-1]').tap(no_wait_after=True)
            panel.locator('[data-act=apply-route]').tap(no_wait_after=True)
            page.wait_for_function("summitProbe().screen==='run'")
            s = state()
            assert s['target'] == '长龙道' and s['rolls'] == 3, s

            page.locator('.hud-tools [data-act=pause]').tap(no_wait_after=True)
            nav.locator('[data-act=home]').tap(no_wait_after=True)
            page.locator('#resort-choices [data-value=genting]').tap(no_wait_after=True)
            start.tap(no_wait_after=True)
            card.wait_for()
            facing('花锚', 4)
            card.locator('[data-act=map]').tap(no_wait_after=True)
            panel.locator('[data-choice=route][data-value=genting-piste-6c]').tap(no_wait_after=True)
            panel.locator('[data-act=apply-route]').tap(no_wait_after=True)
            page.wait_for_function("summitProbe().screen==='trailhead'")
            s = state()
            assert s['route'] == 'genting-piste-6c' and s['rolls'] == 4, s
            assert angular_error(s['heading'], s['startHeading']) < 1e-5, s
            assert not errors, errors
        finally:
            page.close()
    print('PASS · fresh summit and lift poses, recenter, and map override in WebGL and flat modes', flush=True)
