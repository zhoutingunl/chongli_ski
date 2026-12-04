"""Board from the 3A runout and ski both Genting lift links through the real HUD."""
import json
from importlib import import_module
import os
from pathlib import Path
import sys
from playwright.sync_api import expect, sync_playwright

vite_server = import_module('trail-map').vite_server


def verify(browser, base, out):
    page = browser.new_page(viewport={'width': 844, 'height': 390}, has_touch=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def observe(req):
        response = req.fetch()
        # Seed from the 3A runout. Both connections afterwards run on the ordinary
        # animation clock and are entered and boarded through the visible UI.
        probe = """
        window.startFrom3A=()=>{
          launch(data.pisteRoutes.find(r=>r.id==='genting-piste-3a'));
          const s=world.sim,r=s.route,along=r.length-.18,f=r.frame(along),y=data.height(f.x,f.z);
          Object.assign(s,{along,x:f.x,z:f.z,ground:y,y,speed:1,heading:f.angle,travelHeading:f.angle,travel:650,elapsed:60});
          s.surface();
        };
        window.transferStatus=()=>({mode:screen,travel:world.sim.travel,route:world.sim.route.id,
          x:world.sim.x,z:world.sim.z,flat:!!world.flat});
        window.seekMoguls=id=>{
          launch(data.pisteRoutes.find(r=>r.id===id));
          const s=world.sim,r=s.route;
          const f=data.snowTerrain.features.find(f=>f.local&&r.primaryTrailIds.includes(f.id));
          const p=r.at(f.start+(f.end-f.start)*.46),along=r.closest(p.x,p.z).along,heading=r.frame(along).angle;
          const y=data.height(p.x,p.z);
          Object.assign(s,{along,x:p.x,z:p.z,ground:y,y,speed:0,heading,travelHeading:heading});
          s.surface();
        };
        """
        req.fulfill(response=response, body=response.text()+'\n'+probe)

    prefs = dict(resort='genting', gear='ski', quality='lite', sound=False, music=False,
                 assist=True, variedMoves=False, artOn=False, time='day', weather='clear')
    page.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(prefs))+');')
    page.route('**/src/main.js*', observe)
    try:
        page.goto(base)
        page.locator('#home [data-act=start]').tap()
        card = page.locator('#station-card')
        expect(card).to_be_visible(timeout=90_000)
        assert not page.evaluate('transferStatus().flat')
        page.evaluate('startFrom3A()')
        for current, next_lift, metres in [('3索', '5索', 80), ('5索', '6索', 53)]:
            base_lift=page.locator('#base-lift')
            expect(base_lift).to_be_visible(timeout=75_000)
            base_lift.tap()
            expect(page.locator('#lift-text')).to_contain_text(current)
            page.locator('[data-act=skip-lift]').tap()
            transfer = card.locator('[data-act=lift-transfer]')
            expect(transfer).to_have_text('滑向'+next_lift)
            expect(transfer).to_be_visible()
            transfer.tap()
            expect(page.locator('#progress')).to_contain_text(next_lift+'下站')
            expect(base_lift).to_be_visible(timeout=90_000)
            status = page.evaluate('transferStatus()')
            assert status['travel'] >= metres, status
        page.locator('#base-lift').tap()
        expect(page.locator('#lift-text')).to_contain_text('6索')
        assert not errors, errors
        print('PASS · boarding and continuous transfers 3 → 5 → 6 on the live H5', flush=True)
        if out:
            out.mkdir(parents=True,exist_ok=True)
            for id,title in [('8','dinosaur'),('10','flying'),('9','soaring'),('14','mighty')]:
                page.evaluate("seekMoguls('wanlong-piste-"+id+"')")
                expect(page.locator('#elevation')).to_contain_text('野雪蘑菇')
                page.wait_for_timeout(450)
                page.screenshot(path=str(out/(title+'.jpg')),type='jpeg',quality=91)
        assert not errors, errors
    finally:
        page.close()


if __name__=='__main__':
    with vite_server() as base, sync_playwright() as pw:
        browser=pw.chromium.launch(channel=os.environ.get('CHROME_CHANNEL','chrome'),
            args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
        try:
            verify(browser,base,Path(sys.argv[1]) if len(sys.argv)>1 else None)
        finally:
            browser.close()
