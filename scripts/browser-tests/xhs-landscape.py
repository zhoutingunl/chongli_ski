"""Local Chromium checks of the built XHS ZIP and offline standalone web HTML.

python3 scripts/browser-tests/xhs-landscape.py --xhs TOOL.zip --web OFFLINE.html

Either artifact can be tested independently. The ZIP is served unchanged on
loopback under the companion test's strict XHS fixture, not in the native host.
"""
import argparse
from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import re
import runpy
import sys
import tempfile
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


# Different physical insets, same logical game area (780 × 368). The
# upright map supplies known on-screen trail targets for the sideways map.
XHS_SCREENS = (
    ((844, 430), (26, 24, 36, 10), 28),
    ((390, 844), (9, 24, 9, 12), 13),
)
WEB_SCREENS = ((844, 390), (390, 844))
MAP = '#large-map'
CLOSE = '#pause-nav [data-act=close-panel]'
NO_WEBGL = '''
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
  if (['webgl', 'webgl2', 'experimental-webgl'].includes(kind)) return null;
  return getContext.call(this, kind, ...rest);
};
'''


def native_window(viewport, safe, gesture_right):
    w, h = viewport

    def rect(left, top, right, bottom):
        return dict(left=left, top=top, right=right, bottom=bottom,
                    width=right-left, height=bottom-top)

    left, top, right, bottom = safe
    capsule = rect(w-right-84, 12, w-right, 44)
    info = dict(windowWidth=w, windowHeight=h,
                safeArea=rect(left, top, w-right, h-bottom),
                menuButtons=dict(capsule=capsule),
                gestureArea=rect(0, 0, gesture_right, h))
    usable = (max(left, gesture_right), max(top, capsule['bottom']+8), w-right, h-bottom)
    return info, usable


@contextmanager
def mobile_page(browser, viewport, *, origin=None, init=''):
    w, h = viewport
    context = browser.new_context(viewport={'width': w, 'height': h},
                                  is_mobile=True, has_touch=True, device_scale_factor=2,
                                  offline=origin is None, service_workers='block')
    if init:
        context.add_init_script(init)
    errors, blocked = [], []

    def local_only(route):
        url = route.request.url
        if url.startswith(('blob:', 'data:')) or (origin and url.startswith(origin + '/')):
            route.continue_()
        else:
            blocked.append(url)
            route.abort()

    # Offline file:// navigation itself is not an HTTP request.
    context.route('http://**/*', local_only)
    context.route('https://**/*', local_only)
    page = context.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    try:
        yield page
        assert not errors and not blocked, {'pageerrors': errors, 'blocked URLs': blocked}
    finally:
        context.close()


def check_app(page, viewport, *, usable=None):
    state = page.locator('#app').evaluate('''app => {
      const r = app.getBoundingClientRect();
      const m = new DOMMatrixReadOnly(getComputedStyle(app).transform);
      return {tool: document.documentElement.hasAttribute('data-tool-landscape'),
              viewport: [innerWidth, innerHeight], physical: [r.left, r.top, r.right, r.bottom],
              logical: [app.clientWidth, app.clientHeight], basis: [m.a, m.b, m.c, m.d]};
    }''')
    w, h = viewport
    sideways = usable is not None and w < h
    assert state['tool'] == (usable is not None), state
    assert state['viewport'] == list(viewport), state
    assert math.dist(state['basis'], (0, 1, -1, 0) if sideways else (1, 0, 0, 1)) < .01, state
    bounds = usable or (0, 0, w, h)
    assert all(abs(a-b) < 1.5 for a, b in zip(bounds, state['physical'])), (bounds, state)
    logical = (bounds[2]-bounds[0], bounds[3]-bounds[1])
    if sideways:
        logical = logical[::-1]
    assert all(abs(a-b) <= 1 for a, b in zip(logical, state['logical'])), (logical, state)
    return sideways


def check_lobby(page, wide):
    start = page.locator('#home [data-act=start]')
    expect(start).to_be_enabled(timeout=20_000)
    page.locator('.lobby-picture img').evaluate('image => image.decode()')
    page.evaluate('document.fonts.ready')
    layout = page.locator('#home').evaluate('''home => {
      const img = home.querySelector('.lobby-picture img');
      const responsiveCover = home.querySelector('.lobby-picture source');
      const unclickable = [...home.querySelectorAll('button')].filter(b => {
        if (!b.offsetWidth || b.disabled) return false;
        const r = b.getBoundingClientRect();
        return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }).map(b => b.dataset.act || b.dataset.value);
      return {wideCover: img.currentSrc === new URL(responsiveCover.srcset, document.baseURI).href,
              logical: [home.clientWidth, home.clientHeight],
              scroll: [home.scrollWidth, home.scrollHeight], unclickable};
    }''')
    assert (layout['logical'][0] > layout['logical'][1]) == wide, layout
    assert layout['wideCover'] == wide, layout
    assert all(s <= c+1 for s, c in zip(layout['scroll'], layout['logical'])), layout
    assert not layout['unclickable'], layout

    resorts = page.locator('#resort-choices')
    target = resorts.locator('[data-value=genting]')
    target.tap()
    expect(target).to_have_attribute('aria-pressed', 'true')
    resorts.locator('[data-value=wanlong]').tap()
    expect(resorts.locator('[data-value=wanlong]')).to_have_attribute('aria-pressed', 'true')


def check_panel(page, wide):
    expect(page.locator('#overlay')).to_be_visible()
    layout = page.locator('.overlay-inner').evaluate('''inner => {
      const nav = inner.querySelector('#pause-nav'), panel = inner.querySelector('#panel');
      return {nav: [nav.offsetLeft, nav.offsetTop, nav.offsetWidth, nav.offsetHeight],
              panel: [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight]};
    }''')
    x, y, w, h = layout['nav']
    px, py, pw, ph = layout['panel']
    assert min(w, h, pw, ph) > 0, layout
    assert (x+w <= px+2 if wide else y+h <= py+2), layout


def locator_box(node):
    box = node.bounding_box()
    assert box, node
    return box


def physical_point(box, sideways, x, y):
    # Translate a local CSS point to CDP viewport CSS pixels. Do not query the
    # application's coordinate adapter; this is the independent test mapping.
    if sideways:
        return (round(box['x']+box['width']-y), round(box['y']+x))
    return (round(box['x']+x), round(box['y']+y))


def hits(node, point):
    return node.evaluate('(el, [x,y]) => document.elementFromPoint(x,y) === el', point)


@contextmanager
def touch_drag(cdp, start, end):
    def send(kind, point=None):
        points = [] if point is None else [{'x': point[0], 'y': point[1], 'id': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})

    send('touchStart', start)
    try:
        for i in range(1, 5):
            send('touchMove', tuple(round(a+(b-a)*i/4) for a, b in zip(start, end)))
        yield
    finally:
        send('touchEnd')


def world_point(node, sideways, dx, xs, ys):
    box = locator_box(node)
    w, h = node.evaluate('el => [el.clientWidth, el.clientHeight]')
    for fy in ys:
        for fx in xs:
            start = physical_point(box, sideways, fx*w, fy*h)
            end = physical_point(box, sideways, fx*w+dx, fy*h)
            if hits(node, start) and hits(node, end):
                return start, end
    raise AssertionError(('no usable gesture area', node, box, xs, ys))


def map_state(canvas, mode):
    return canvas.evaluate('''async (el, mode) => {
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const stage = el.parentElement;
      if (mode === '3d') return parseFloat(stage.querySelector('.map-compass-needle').style.transform.slice(7));
      return Object.fromEntries([...stage.querySelectorAll('.map-landmark:not([hidden])')].map(mark =>
        [mark.dataset.mapLandmark, [parseFloat(mark.style.left), parseFloat(mark.style.top)]]));
    }''', mode)


def check_map_drag(cdp, canvas, mode, sideways):
    base = map_state(canvas, mode)
    # Each map implements ArrowRight as a 28 CSS px local-horizontal move.
    # Compare real touch to its effect rather than pinning the camera or map data.
    canvas.press('ArrowRight')
    reference = map_state(canvas, mode)
    canvas.press('Home')
    # Focusing the canvas via keyboard can scroll its panel; re-read the box.
    start, end = world_point(canvas, sideways, 28, (.40, .33, .50), (.56, .47, .65))
    dragging = re.compile(r'\bmap-dragging\b')
    with touch_drag(cdp, start, end):
        expect(canvas).to_have_class(dragging)
        actual = map_state(canvas, mode)
    expect(canvas).not_to_have_class(dragging)
    if mode == '3d':
        assert abs(reference-base) > 5 and abs(reference-actual) < 1, (base, reference, actual)
    else:
        shared = base.keys() & reference.keys() & actual.keys()
        assert shared, ('no shared landmark to verify 2D pan', base, reference, actual)
        for name in shared:
            assert reference[name][0]-base[name][0] > 20, (base, reference)
            assert abs(reference[name][1]-base[name][1]) < 1, (base, reference)
            assert math.dist(actual[name], reference[name]) < 1.5, (base, reference, actual)
    canvas.press('Home')


def upright_map_target(page, canvas):
    """Find a visible trail via the upright renderer's real pointer hit test."""
    box = locator_box(canvas)
    w, h = canvas.evaluate('el => [el.clientWidth, el.clientHeight]')
    hover = page.locator('.map-hover')
    for fy in (.50, .58, .42, .66, .34, .74):
        for fx in (.50, .56, .44, .62, .38, .68, .32, .74, .26):
            x, y = round(fx*w), round(fy*h)
            point = physical_point(box, False, x, y)
            if hits(canvas, point):
                page.mouse.move(*point)
                if hover.is_visible():
                    return (x, y), hover.inner_text()
    raise AssertionError('no trail under the visible upright map sample points')


def check_map(page, cdp, mode, sideways, target):
    page.locator('#home [data-act=map]').tap()
    page.locator(f'.map-stage[data-map-mode="{mode}"]').wait_for(timeout=40_000)
    check_panel(page, wide=True)
    canvas = page.locator(MAP)
    canvas.scroll_into_view_if_needed()
    check_map_drag(cdp, canvas, mode, sideways)
    target = target if sideways else upright_map_target(page, canvas)
    local, name = target
    point = physical_point(locator_box(canvas), sideways, *local)
    assert hits(canvas, point), (mode, target, point, locator_box(canvas))
    page.touchscreen.tap(*point)
    expect(page.locator('.map-selected-name')).to_have_text(name)
    selected = page.locator('.route-choice[aria-pressed=true]')
    expect(selected).to_have_count(1)
    grade = selected.locator('.route-dot').evaluate("dot => [...dot.classList].find(c => c.startsWith('grade-')).slice(6)")
    legend = '.map-legend [data-choice=mapDifficulty]'
    another = page.locator(f'{legend}:not([data-value="all"]):not([data-value="{grade}"])').first
    active = another.get_attribute('data-value')
    another.tap()
    expect(another).to_have_attribute('aria-pressed', 'false')
    expect(page.locator(f'.route-choice .route-dot.grade-{active}')).to_have_count(0)
    expect(selected).to_have_count(1)
    own = page.locator(f'{legend}[data-value="{grade}"]')
    own.tap()
    expect(selected).to_have_count(0)
    another.tap()
    expect(selected).to_have_count(0)
    own.tap()
    expect(selected).to_have_count(1)
    expect(page.locator('.map-selected-name')).to_have_text(name)
    page.locator(CLOSE).tap()
    expect(page.locator('#overlay')).to_be_hidden()
    return target


def check_ski(page, cdp):
    page.locator('#home [data-act=start]').tap()
    expect(page.locator('#station-card')).to_be_visible(timeout=90_000)
    expect(page.locator('#flat-view')).to_be_hidden()
    page.locator('#hud [data-act=pause]').tap()
    check_panel(page, wide=True)
    page.locator(CLOSE).tap()
    expect(page.locator('#station-card')).to_be_visible()
    page.locator('#direction-pad [data-drive=up]').tap()
    expect(page.locator('#station-card')).to_be_hidden(timeout=20_000)
    expect(page.locator('#hud')).to_be_visible()

    canvas = page.locator('#gl')
    steering = page.locator('#steering')

    def drag_value():
        return steering.evaluate("el => parseFloat(el.style.getPropertyValue('--drag'))")

    # At this point the physical x is too far right for steering if the game
    # uses the old physical viewport threshold. Use the snow, not the HUD pad.
    start, end = world_point(canvas, True, 44, (.27, .32), (.45, .38))
    assert start[0] > page.evaluate('innerWidth')*.44, start
    with touch_drag(cdp, start, end):
        steer = drag_value()
        assert steer > 10, ('local right drag did not steer right', start, end, steer)
    assert abs(drag_value()) < .1, 'steering stuck after touch release'

    # Conversely the logical right should orbit, even at a physical x where
    # the old viewport-based threshold would classify the touch as steering.
    start, end = world_point(canvas, True, 36, (.62, .69), (.66, .63))
    assert start[0] < page.evaluate('innerWidth')*.44, start
    look_reset = page.locator('#look-reset')
    expect(look_reset).to_be_hidden()
    with touch_drag(cdp, start, end):
        assert abs(drag_value()) < .1, ('right-hand look drag steered', start, end)
        expect(look_reset).to_be_visible()


def check_xhs_resize(page):
    resort = page.locator('#resort-choices [data-value=genting]')
    resort.tap()
    for viewport, safe, gesture_right in reversed(XHS_SCREENS):
        info, usable = native_window(viewport, safe, gesture_right)
        page.evaluate('info => window.__setNativeWindowInfo(info)', info)
        w, h = viewport
        page.set_viewport_size({'width': w, 'height': h})
        # The mock SDK's fresh dimensions are read after the resize debounce.
        # Wait for the new reserved space, then check rotation and all edges.
        page.wait_for_function('''left =>
            Math.abs(document.querySelector('#app').getBoundingClientRect().left - left) < 1
        ''', arg=usable[0])
        check_app(page, viewport, usable=usable)
        expect(resort).to_have_attribute('aria-pressed', 'true')


def assert_first_screen(panel, selector, count):
    buttons = panel.locator(selector)
    expect(buttons).to_have_count(count)
    result = buttons.evaluate_all("""nodes => {
      const clip = nodes[0].closest('.overlay-inner').getBoundingClientRect();
      const panel = nodes[0].closest('#panel');
      const clipped = nodes.filter(node => {
        const box = node.getBoundingClientRect(), x = (box.left+box.right)/2, y = (box.top+box.bottom)/2;
        return box.width < 1 || box.height < 1 || box.left < clip.left-.5 || box.top < clip.top-.5 ||
          box.right > clip.right+.5 || box.bottom > clip.bottom+.5 || !node.contains(document.elementFromPoint(x,y));
      }).map(node => node.dataset.value || node.dataset.act);
      return {clipped, scroll: [panel.scrollTop, panel.closest('.overlay-inner').scrollTop]};
    }""")
    assert result == {'clipped': [], 'scroll': [0, 0]}, (selector, result)


def tap_without_scroll(page, button):
    box = locator_box(button)
    page.touchscreen.tap(round(box['x']+box['width']/2), round(box['y']+box['height']/2))


def check_config_sheets(page, out=None):
    panel=page.locator('#panel')
    close=panel.locator('[data-act=close-panel]')

    page.locator('#home-rider').tap()
    assert_first_screen(panel, '[data-choice=gear], [data-choice=gender], [data-choice=color], [data-act=close-panel]', 19)
    tap_without_scroll(page, panel.locator('[data-choice=gear][data-value=board]'))
    expect(panel.locator('[data-choice=gear][data-value=board]')).to_have_attribute('aria-pressed','true')
    tap_without_scroll(page, panel.locator('[data-choice=gender][data-value=girl]'))
    palette=panel.locator('[data-choice=color]')
    assert all(not text.strip() for text in palette.all_text_contents())
    last=palette.last
    tap_without_scroll(page, last)
    expect(last).to_have_attribute('aria-pressed','true')
    portrait=panel.locator('[data-preview=girl] .fitting-model')
    assert portrait.evaluate('async el => {const image=new Image(); image.src=el.style.backgroundImage.slice(5,-2); await image.decode(); return image.naturalWidth===924 && image.naturalHeight===1320 && getComputedStyle(el).backgroundSize==="1200% 1200%" && el.style.backgroundPosition.startsWith("100%");}')

    assert_first_screen(panel, '[data-choice=gear], [data-choice=gender], [data-choice=color], [data-act=close-panel]', 19)
    if out: page.screenshot(path=out/'wardrobe.png')
    tap_without_scroll(page, close)

    page.locator('#home-companion').tap()
    assert_first_screen(panel, '[data-choice=companionId], [data-act=close-panel]', 6)
    tap_without_scroll(page, panel.locator('[data-choice=companionId][data-value=bengal]'))
    expect(panel.locator('[data-choice=companionId][data-value=bengal]')).to_have_attribute('aria-pressed','true')
    expect(page.locator('#toast.show')).to_have_count(0)
    if out: page.screenshot(path=out/'companion.png')
    tap_without_scroll(page, close)

    page.locator('#home [data-act=environment]').tap()
    assert_first_screen(panel, '[data-choice=time], [data-choice=weather], [data-choice=artEnabled], [data-act=close-panel]', 16)
    tap_without_scroll(page, panel.locator('[data-choice=artEnabled][data-value=on]'))
    assert_first_screen(panel, '[data-choice=artScene]', 7)
    expect(panel.locator('[data-choice=artScene][data-value=woodblock]')).to_have_text('浮世雪国')
    expect(page.locator('#toast.show')).to_have_count(0)
    scene=panel.locator('[data-choice=artScene][data-value=ink]')
    tap_without_scroll(page, scene)
    expect(scene).to_have_attribute('aria-pressed','true')
    if out: page.screenshot(path=out/'environment.png')
    tap_without_scroll(page, close)


def native_init(init, info, no_webgl=False):
    return init + '\n(() => {\n' + f'''
      const freeze = value => {{
        for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child);
        return Object.freeze(value);
      }};
      let info = freeze({json.dumps(info)});
      Object.defineProperty(window.xhs.launchOptions.miniToolEnv, 'windowInfo', {{value: info}});
      window.xhs.miniTool.getWindowInfo = async () => info;
      window.__setNativeWindowInfo = next => {{ info = freeze(next); }};
    ''' + (NO_WEBGL if no_webgl else '') + '\n})();'


def check_xhs(browser, artifact, out=None):
    # This helper owns the offline CSP, browser API restrictions, and SDK
    # storage stub. Add only the read-only native window data for this test.
    fixture = runpy.run_path(str(Path(__file__).with_name('xhs-companions.py')))
    with tempfile.TemporaryDirectory() as folder:
        with ZipFile(artifact) as archive:
            archive.extractall(folder)
        with fixture['serve'](folder) as origin:
            for mode in ('3d', '2d'):
                target = None
                for viewport, safe, gesture_right in XHS_SCREENS:
                    info, usable = native_window(viewport, safe, gesture_right)
                    init = native_init(fixture['INIT'], info, mode == '2d')
                    with mobile_page(browser, viewport, origin=origin, init=init) as page:
                        page.goto(origin, wait_until='domcontentloaded')
                        expect(page.locator('#boot-status')).to_be_hidden(timeout=20_000)
                        sideways = check_app(page, viewport, usable=usable)
                        if mode == '3d':
                            check_lobby(page, wide=True)
                            check_config_sheets(page, out if sideways else None)
                        cdp = page.context.new_cdp_session(page)
                        target = check_map(page, cdp, mode, sideways, target)
                        if mode == '3d':
                            if sideways:
                                check_ski(page, cdp)
                            else:
                                check_xhs_resize(page)
                        assert page.evaluate('window.__banned') == []
                    details = ''
                    if mode == '3d':
                        details = ', first-screen options, pause and ski' if sideways else ', first-screen options and same-session resize'
                    print(f'PASS XHS {viewport[0]}×{viewport[1]}: safe bounds, {mode} map swipe and trail tap{details}',
                          flush=True)

            # A taller host bar makes the usable sideways sheet shorter and narrower.
            viewport=(360, 780)
            info, usable=native_window(viewport, (9, 86, 9, 28), 13)
            with mobile_page(browser, viewport, origin=origin, init=native_init(fixture['INIT'], info, True)) as page:
                page.goto(origin, wait_until='domcontentloaded')
                expect(page.locator('#boot-status')).to_be_hidden(timeout=20_000)
                assert check_app(page, viewport, usable=usable)
                check_config_sheets(page, out)
                assert page.evaluate('window.__banned') == []
            print('PASS XHS 360×780 with tall host bar: all fitting, companion and environment options clickable without scrolling', flush=True)


def check_web(browser, artifact):
    for viewport in WEB_SCREENS:
        with mobile_page(browser, viewport) as page:
            page.goto(artifact.resolve().as_uri(), wait_until='domcontentloaded')
            wide = viewport[0] > viewport[1]
            check_app(page, viewport)
            check_lobby(page, wide)
            page.locator('#home [data-act=help]').tap()
            check_panel(page, wide)
            page.locator(CLOSE).tap()
            expect(page.locator('#overlay')).to_be_hidden()
        print(f'PASS offline web {viewport[0]}×{viewport[1]}: upright responsive lobby, help layout and touch', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--xhs', type=Path, metavar='ZIP', help='XHS package (not its HTML preview)')
    parser.add_argument('--web', type=Path, metavar='HTML', help='fully embedded standalone web release')
    parser.add_argument('--channel', default=os.getenv('CHROME_CHANNEL', 'chrome'),
                        help='Playwright Chromium channel (default: chrome)')
    parser.add_argument('--out', type=Path, help='Save screenshots of the rotated sheets')
    args = parser.parse_args()
    if args.out: args.out.mkdir(parents=True,exist_ok=True)
    if not (args.xhs or args.web):
        parser.error('supply --xhs, --web, or both')
    for artifact in filter(None, (args.xhs, args.web)):
        if not artifact.is_file():
            parser.error(f'artifact not found: {artifact}')
    angle = '--use-angle=metal' if sys.platform == 'darwin' else '--enable-unsafe-swiftshader'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, args=[angle, '--ignore-gpu-blocklist', '--mute-audio'])
        try:
            if args.xhs:
                check_xhs(browser, args.xhs, args.out)
            if args.web:
                check_web(browser, args.web)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
