"""Exercise both reported finishes through the real HUD and simulation events."""
import json
import math


def check_runouts(browser, base):
    for flat in (False, True):
        page = browser.new_page(viewport={'width': 844, 'height': 390}, has_touch=True)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))

        def serve_main(req):
            response = req.fetch()
            # Move only the test skier to the last metre. The game detects
            # the finish on its own frame and handles all later input.
            probe = """
            window.approachFinish = name => {
              launch(data.pisteRoutes.find(r=>r.name===name));
              const s=world.sim,r=s.route,along=r.length-.18,f=r.frame(along),y=data.height(f.x,f.z);
              Object.assign(s,{along,x:f.x,z:f.z,ground:y,y,speed:1,heading:f.angle,travelHeading:f.angle,travel:650,elapsed:60});
              s.surface();
            };
            window.runoutState = () => ({screen, flat:!!world?.flat, distance:world.sim.travel,
              free:world.sim.freeSnowfront, target:world.sim.route.approach?.target,
              heading:world.sim.travelHeading, facing:world.facing, brake:world.input.brake, speed:world.sim.speed});
            window.faceOutlet = name => {
              const outlet=world.sim.navigation.nearbyChoices(world.sim).options.find(o=>o.name===name);
              const d=outlet.heading-world.facing;
              const scale=world.flat?.008:-Math.PI/Math.max(170,Math.min(document.querySelector('#world').clientWidth*.46,390));
              world.orbit(Math.atan2(Math.sin(d),Math.cos(d))/scale,0);
            };
            """
            req.fulfill(response=response, body=response.text()+'\n'+probe)

        def force_lightweight(req):
            response = req.fetch()
            req.fulfill(response=response, body=response.text().replace('isMiniTool = false','isMiniTool = true'))

        def mini_entry(req):
            response = req.fetch()
            # This status element is supplied by build-xiaohongshu.mjs.
            html = response.text().replace('<div class="departure-resort">','<p id="boot-status"></p><div class="departure-resort">')
            req.fulfill(response=response, body=html)

        try:
            prefs = dict(resort='genting', gear='ski', quality='lite', sound=False, music=False,
                         assist=True, variedMoves=False, time='night', weather='clear')
            page.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(prefs))+');')
            page.route('**/src/main.js*', serve_main)
            if flat:
                page.route(base+'/', mini_entry)
                page.route('**/src/platform.js*', force_lightweight)
                page.route('**/src/world.js*', lambda req: req.abort())
            page.goto(base)
            page.locator('#home [data-act=start]').tap()
            page.locator('#station-card').wait_for(timeout=90000)
            assert page.evaluate('runoutState().flat') == flat
            mode = 'lightweight' if flat else 'WebGL'
            summary = page.locator('#base-summary')
            exits = page.locator('#direction-pad .has-exit')
            page.evaluate("approachFinish('雪上技巧')")
            summary.wait_for()
            assert '本趟成绩' in summary.inner_text() and '1′ 00″' in summary.inner_text()
            assert not page.locator('#base-actions').is_visible()
            assert not page.locator('#steering').is_visible()
            toggle = page.locator('#base-media #tray-toggle')
            toggle.wait_for()
            photo = page.locator('#base-media #tray-photo')
            record = page.locator('#base-media #tray-record')
            pad = page.locator('#direction-pad').bounding_box()
            lift = page.locator('#base-lift').bounding_box()
            assert abs(lift['x']-pad['x'])<1 and lift['y']+lift['height']<=pad['y']
            assert summary.bounding_box()['x']<844/2<toggle.bounding_box()['x']
            assert not photo.is_visible() and not record.is_visible()
            toggle.tap()
            photo.wait_for()
            record.wait_for()
            assert toggle.get_attribute('aria-expanded') == 'true'
            assert not page.locator('#base-media #tray-tools [data-act=view]').is_visible()
            toggle.tap()
            page.get_by_role('button', name='芍药花', exact=False).and_(exits).tap()
            page.wait_for_function("runoutState().screen==='run' && runoutState().distance>653")
            assert page.evaluate('runoutState().target') == '芍药花'

            page.evaluate("approachFinish('太浩岩壁')")
            one = page.get_by_role('button', name='一索下站', exact=False).and_(exits)
            alternate = page.get_by_role('button', name='风铃草', exact=False).and_(exits)
            one.wait_for()
            heading = alternate.get_attribute('data-drive')
            page.evaluate("faceOutlet('风铃草')")
            page.locator('.has-exit[data-drive=up]').and_(alternate).wait_for()
            assert heading != 'up' and one.is_visible()
            alternate.tap()
            page.wait_for_function("runoutState().screen==='run' && runoutState().target==='风铃草'")

            page.set_viewport_size({'width': 393, 'height': 760})
            page.evaluate("approachFinish('风铃草')")
            summary.wait_for()
            assert exits.count() == 0
            records = "()=>JSON.parse(localStorage.getItem('ridgeline.descents.v1'))"
            before = page.evaluate(records)
            parked = page.evaluate('runoutState()')
            page.keyboard.down('ArrowDown')
            try:
                page.wait_for_function("d=>runoutState().screen==='run' && runoutState().free && runoutState().distance>d+.25",
                                       arg=parked['distance'],timeout=7500)
                started = page.evaluate('runoutState()')
                turn=math.remainder(started['heading']-parked['facing'],math.tau)
                assert not started['brake'] and abs(turn)>2.6, started
            except Exception as error:
                raise AssertionError((mode, parked, page.evaluate('runoutState()'), errors)) from error
            finally:
                page.keyboard.up('ArrowDown')
            # The attached run can still use the normal nearby station entry.
            page.locator('#near-lift').tap()
            page.locator('#lift-strip').wait_for()
            assert '22索' in page.locator('#lift-text').inner_text()
            after = page.evaluate(records)
            assert len(after) == len(before) and after[-1]['sessionId'] == before[-1]['sessionId']
            assert after[-1]['dist'] >= before[-1]['dist']
            assert not errors, errors
            print(f'PASS · base HUD, direction-key outlets and 22-chair boarding ({mode})', flush=True)
        finally:
            page.close()
