"""Focused Chromium regression: python3 scripts/browser-tests/trail-map.py."""

import base64
from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import re
import socket
import subprocess
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]
PREFS = 'ridgeline.preferences.v1'
PISTES = 'ridgeline.pistes.v1'
MARK = 'wanlong/长龙道'
LONG_DRAGON = 'wanlong-piste-1'
RAINBOW_DRAGON = 'wanlong-piste-30'
PEONY = 'genting-piste-6a'
LILAC = 'genting-piste-6c'
CROSSING = 'wanlong-to-genting'
CANVAS = '#panel canvas#large-map'
SELECTED = '#panel .route-choice[aria-pressed=true]'


def observe_map(page):
    """Return the real Vite factory and observe only its inputs and returned API."""
    def instrument(route):
        url = route.request.url
        if 'trail-map-original=1' in url:
            return route.continue_()
        original = json.dumps(url + ('&' if '?' in url else '?') + 'trail-map-original=1')
        route.fulfill(content_type='application/javascript', body=f'''
            export * from {original};
            import {{ createMountainMap as create }} from {original};
            import {{ mapTrailColors, mapSkiedStyle }} from '/src/piste-map-data.js';
            export function createMountainMap(canvas, data, progress, options) {{
                const api = create(canvas, data, progress, options);
                const mounts = (window.__trailMap?.mounts || 0) + 1;
                window.__trailMap = {{canvas, data, api, mounts, mapTrailColors, mapSkiedStyle}};
                return api;
            }}
        ''')

    page.route(re.compile(r'/src/mountain-map\.js(?:\?.*)?$'), instrument)


def setup(page, pref_resort, fallback=False):
    prefs = dict(resort=pref_resort, gender='female', gear='ski', quality='lite',
                 language='zh', sound=False, music=False)
    page.add_init_script(f'''
        localStorage.setItem({json.dumps(PREFS)}, {json.dumps(json.dumps(prefs))});
        localStorage.setItem({json.dumps(PISTES)}, {json.dumps(json.dumps({'pistes': [MARK]}))});
    ''')
    if fallback:
        page.add_init_script('''
            const original = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(type, ...args) {
                if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
                return original.call(this, type, ...args);
            };
        ''')
    else:
        observe_map(page)


def region(page, side):
    return page.locator(f'.map-regions [data-choice=mapRegion][data-value={side}]')


def choice(page, route_id):
    return page.locator(f'#panel .route-choice[data-value={route_id}]')


def grade_button(page, grade):
    return page.locator(f'.map-legend [data-choice=mapDifficulty][data-value={grade}]')


def assert_difficulty(page, *hidden):
    grades = page.locator('.map-legend [data-choice=mapDifficulty]')
    assert grades.count() >= 3
    for grade in grades.all():
        value = grade.get_attribute('data-value')
        expect(grade).to_have_attribute('aria-pressed', str(value not in hidden).lower())
        if value in hidden:
            expect(page.locator(f'.route-choice .route-dot.grade-{value}')).to_have_count(0)


def assert_skied_toggle(page):
    marked = choice(page, LONG_DRAGON)
    badge = marked.locator('.piste-badge')
    toggle = page.locator('[data-act=map-skied]')
    expect(toggle).to_have_attribute('aria-pressed', 'true')
    expect(badge).to_have_text('已滑过')
    toggle.click()
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    expect(badge).to_have_count(0)
    expect(marked).to_be_visible()
    assert page.evaluate('key => JSON.parse(localStorage.getItem(key)).pistes', PISTES) == [MARK]
    toggle.click()
    expect(badge).to_have_text('已滑过')

def assert_lifts_toggle(page):
    markers=page.locator('.map-lift-pin:visible')
    lift=page.locator('[data-act=map-lifts]')
    expect(markers.first).to_be_visible()
    lift.click()
    expect(markers).to_have_count(0)
    lift.click()
    expect(markers.first).to_be_visible()


def assert_filter(page, active):
    for side in ('all', 'wanlong', 'genting'):
        expect(region(page, side)).to_have_attribute('aria-pressed', str(side == active).lower())
    expect(choice(page, LONG_DRAGON)).to_have_count(int(active != 'genting'))
    expect(choice(page, PEONY)).to_have_count(int(active != 'wanlong'))


def assert_same_canvas(page, initial):
    assert page.locator(CANVAS).evaluate('''(canvas, initial) => {
        const map = window.__trailMap;
        return canvas === initial && (!map || (map.canvas === canvas && map.mounts === 1));
    }''', initial), 'Shared map canvas or renderer was replaced'
    expect(page.locator('.map-stage-flag strong')).to_have_text('万龙 × 云顶')


@contextmanager
def map_page(browser, base, pref_resort, *, fallback=False, **options):
    page = browser.new_page(**options)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    try:
        setup(page, pref_resort, fallback)
        page.goto(base)
        expect(page.locator('#resort-choices button[aria-pressed=true]')).to_have_attribute('data-value', pref_resort, timeout=20000)
        page.locator('#home [data-act=map]').click(timeout=10000)
        expect(page.locator('#overlay')).to_be_visible()
        mode = '2d' if fallback else '3d'
        expect(page.locator(f'#panel .map-stage[data-map-mode="{mode}"] canvas#large-map')).to_be_visible(timeout=20000)
        assert_filter(page, 'all')
        expect(page.locator(SELECTED)).to_have_count(0)
        expect(page.locator('.map-action [data-act=apply-route]:enabled')).to_have_count(0)
        canvas = page.locator(CANVAS).element_handle()
        assert_same_canvas(page, canvas)
        yield page, canvas
        assert not errors, errors
    finally:
        page.close()


def assert_selected(page, route_id, name):
    expect(page.locator(SELECTED)).to_have_attribute('data-value', route_id)
    expect(page.locator('.map-selected-name')).to_have_text(name)
    action = page.locator('.map-action [data-act=apply-route]')
    expect(action).to_have_text('前往雪道起点')
    expect(action).to_be_enabled()


def project_route(page, route_id):
    projected = page.evaluate('''id => {
        const {data, api} = window.__trailMap;
        const route = data.allRoutes.find(r => r.id === id);
        const start = route.primaryStartIndex ?? 0;
        const end = route.primaryEndIndex ?? route.points.length - 1;
        return [start, Math.round((start + end) / 2), end].map(i => {
            const {x, y} = api.project(...route.points[i]);
            return [x, y];
        });
    }''', route_id)
    assert all(math.isfinite(v) for p in projected for v in p), projected
    return projected


def direction(points):
    return points[-1][0] - points[0][0], points[-1][1] - points[0][1]


def span(points):
    return math.hypot(*direction(points))


def shared_view(page):
    return {route: project_route(page, route) for route in (LONG_DRAGON, PEONY)}


def assert_same_view(page, baseline):
    for route_id, before in baseline.items():
        after = project_route(page, route_id)
        assert max(math.dist(a, b) for a, b in zip(after, before)) < 1, (route_id, before, after)


def assert_recentered(page, baseline):
    page.locator('.map-stage [data-act=recenter]').click()
    assert_same_view(page, baseline)


def assert_points_fit(page, points):
    width, height = page.locator(CANVAS).evaluate('canvas => [canvas.clientWidth, canvas.clientHeight]')
    assert all(0 < x < width and 0 < y < height for x, y in points), (width, height, points)


def assert_exaggerated_relief(page):
    # The ski halls bracket a known ridge: the projected rise above their
    # straight chord depends on relief, not pan, zoom or the flat map plane.
    ratio = page.evaluate('''() => {
        const {api, data} = window.__trailMap;
        const hall = side => data.landmarks.find(p => p.kind === 'hall' && p.resort === side);
        const w = hall('wanlong'), g = hall('genting');
        const lerp = (a, b) => a + .4 * (b - a);
        const x = lerp(w.x, g.x), z = lerp(w.z, g.z);
        const a = api.project(w.x, w.z), b = api.project(g.x, g.z), peak = api.project(x, z);
        const verticalPixels = lerp(a.y, b.y) - peak.y;
        const scale = Math.hypot(api.project(w.x + 100, w.z).x - a.x,
            api.project(w.x, w.z + 100).x - a.x) / 100;
        const ridgeMetres = data.height(x, z) - lerp(data.height(w.x, w.z), data.height(g.x, g.z));
        return verticalPixels / (scale * ridgeMetres);
    }''')
    # Foreshortening makes this conservative: the rendered multiplier exceeds it.
    assert ratio is not None and ratio > 1.5, ('ridge relief not visibly exaggerated', ratio)
    return ratio


def canvas_center(page):
    canvas = page.locator(CANVAS)
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    assert box and box['width'] > 150 and box['height'] > 100, box
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def painted_target(page, route_id, pointer, skied=False):
    """Find a visible, actually painted point, not a guessed canvas coordinate."""
    canvas = page.locator(CANVAS)
    canvas.scroll_into_view_if_needed()
    target = page.evaluate('''([id, pointer, skied]) => {
        const {api, data, canvas, mapTrailColors, mapSkiedStyle} = window.__trailMap;
        const r = data.allRoutes.find(r => r.id === id);
        const box = canvas.getBoundingClientRect();
        const points = r.points.slice(r.primaryStartIndex, r.primaryEndIndex + 1);
        const candidates = [];
        for (let i = 1; i < points.length; i++) {
            const [ax, az] = points[i - 1], [bx, bz] = points[i];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 14));
            for (let j = 0; j < n; j++) {
                const f = j / n, p = api.project(ax + f * (bx - ax), az + f * (bz - az));
                // Real pointer events quantize client coordinates. Test the
                // exact integer location dispatched to avoid a nearby parallel piste.
                const clientX = Math.round(box.left + p.x), clientY = Math.round(box.top + p.y);
                const x = clientX - box.left, y = clientY - box.top;
                if (x < 8 || y < 8 || x > box.width - 8 || y > box.height - 8) continue;
                if (document.elementFromPoint(clientX, clientY) !== canvas) continue;
                if (api.hitTest(x, y, pointer)?.id === id) candidates.push({x, y, clientX, clientY});
            }
        }
        return {candidates, ink: skied ? mapSkiedStyle.line : mapTrailColors[r.difficulty]};
    }''', [route_id, pointer, skied])
    assert target['candidates'], f'No unobstructed {pointer} pick for {route_id}'

    # Decode a real browser PNG: the WebGL buffer may be cleared after paint.
    # Isolate the canvas from CSS decorations only while taking the screenshot,
    # so snow/line pixels can't be mistaken for the gradient or legend.
    screenshot = canvas.screenshot(scale='css', style='''
        .map-stage { background: #132435 !important; box-shadow: none !important; }
        .map-stage > :not(canvas) { visibility: hidden !important; }
    ''')
    png = base64.b64encode(screenshot).decode('ascii')
    frame = page.evaluate('''async ({png, candidates, ink}) => {
        const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
        const {width, height} = bitmap;
        const ctx = Object.assign(document.createElement('canvas'), {width, height}).getContext('2d');
        ctx.drawImage(bitmap, 0, 0); bitmap.close();
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const rgb = ink.slice(1).match(/../g).map(channel => parseInt(channel, 16));
        const colors = new Set();
        let snow = 0, total = 0, match = null, best = Infinity;
        for (let y = 0; y < height; y += 5) for (let x = 0; x < width; x += 5) {
            const i = (y * width + x) * 4;
            const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
            colors.add(((r >> 4) << 8) + ((g >> 4) << 4) + (b >> 4));
            if (r >= 165 && g >= 175 && b >= 175) snow++;
            total++;
        }
        for (const p of candidates) {
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
                const i = ((Math.round(p.y) + dy) * width + Math.round(p.x) + dx) * 4;
                const error = Math.hypot(...rgb.map((v, n) => v - pixels[i + n]));
                if (error < best) { best = error; match = p; }
            }
        }
        return {match, best, snow: snow / total, colors: colors.size};
    }''', {'png': png, **target})
    # At the orbit stops more of the selected face is in shade, even though
    # its trail ink remains visible. Require a real terrain render at that pose.
    assert frame['snow'] > .05 and frame['colors'] > 12, (route_id, 'empty mountain render', frame)
    assert frame['best'] < 44, (route_id, 'projected pick has no visible route ink', frame)
    return frame['match']['clientX'], frame['match']['clientY']


def check_desktop(browser, base):
    with map_page(browser, base, 'wanlong', viewport={'width': 1280, 'height': 800}) as (page, canvas):
        badge = choice(page, LONG_DRAGON).locator('.piste-badge')
        expect(badge).to_have_text('已滑过')
        expect(page.locator('.piste-progress b')).to_have_text(re.compile(r'^1\s*/\s*[1-9]\d*$'))

        x, y = canvas_center(page)
        start = shared_view(page)
        relief = assert_exaggerated_relief(page)
        expect(page.locator('.map-landmark')).to_have_count(2)
        expect(page.locator('[data-map-landmark=wanlong-peak]')).to_have_text(re.compile(r'^21\d{2} m$'))
        expect(page.locator('[data-map-landmark=genting-peak]')).to_have_text(re.compile(r'^21\d{2} m$'))
        expect(page.locator('.map-resort-key')).to_be_visible()
        assert_lifts_toggle(page)
        assert_skied_toggle(page)
        for points in start.values():
            assert_points_fit(page, points)
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 95, y + 38, steps=8)
        page.mouse.up()
        orbited = project_route(page, LONG_DRAGON)
        original = start[LONG_DRAGON]
        assert min(span(original), span(orbited)) > 15, (original, orbited)
        dot = sum(a * b for a, b in zip(direction(original), direction(orbited)))
        assert dot / (span(original) * span(orbited)) < .99, ('drag did not orbit', original, orbited)
        expect(page.locator(SELECTED)).to_have_count(0)

        page.mouse.wheel(0, -180)
        page.wait_for_function('''([id, minimum]) => {
            const {api, data} = window.__trailMap;
            const r = data.allRoutes.find(r => r.id === id);
            const a = api.project(...r.points[r.primaryStartIndex]);
            const b = api.project(...r.points[r.primaryEndIndex]);
            return Math.hypot(a.x - b.x, a.y - b.y) > minimum;
        }''', arg=[LONG_DRAGON, span(orbited) * 1.12])

        # Test the filters while away from the default pose: a silent reset
        # would otherwise look identical even if the canvas stayed mounted.
        moved = shared_view(page)
        for side in ('genting', 'all', 'wanlong'):
            region(page, side).click()
            assert_filter(page, side)
            assert_same_canvas(page, canvas)
            assert_same_view(page, moved)

        assert_recentered(page, start)
        page.locator('.map-stage [data-act=zoom-in]').click()
        zoomed = span(project_route(page, LONG_DRAGON))
        assert zoomed > span(original) * 1.08, ('zoom-in button', span(original), zoomed)
        page.locator('.map-stage [data-act=zoom-out]').click()
        assert span(project_route(page, LONG_DRAGON)) < zoomed * .95, ('zoom-out button', zoomed)
        assert_recentered(page, start)

        # Extra input at either stop must leave the camera still. Genting must
        # retain its old angle; at Wanlong, Rainbow Dragon should face downhill
        # toward the viewer rather than project diagonally across the slope.
        for key, face in [('ArrowLeft', RAINBOW_DRAGON), ('ArrowRight', PEONY)]:
            before = project_route(page, face)
            page.locator(CANVAS).focus()
            for _ in range(10):
                page.keyboard.press(key)
            limit = {**shared_view(page), face: project_route(page, face)}
            assert math.dist(limit[face][1], before[1]) > 5, (key, 'orbit did not move')
            if face == RAINBOW_DRAGON:
                dx, dy = direction(limit[face])
                assert dy > 50 and abs(dx) < dy * .12, ('Rainbow Dragon is not front-facing', dx, dy)
            else:
                compass = page.locator('.map-compass-needle').evaluate('el => el.style.transform')
                assert abs(float(compass.removeprefix('rotate(').removesuffix('deg)')) - 66.47) < 0.1, (key, compass)
            for _ in range(4):
                page.keyboard.press(key)
            assert_same_view(page, limit)
            target = painted_target(page, face, 'mouse')
            if face == RAINBOW_DRAGON:
                page.mouse.click(*target)
                assert_selected(page, RAINBOW_DRAGON, '五彩龙道')
            assert_recentered(page, start)

        # Both resorts are painted with the Wanlong filter active. A real
        # click on the filtered-out resort brings its selected row into view.
        painted_target(page, LONG_DRAGON, 'mouse', skied=True)
        page.mouse.click(*painted_target(page, PEONY, 'mouse'))
        assert_filter(page, 'genting')
        assert_selected(page, PEONY, '芍药花')
        assert_same_canvas(page, canvas)
        assert_same_view(page, start)
        page.mouse.click(*painted_target(page, LONG_DRAGON, 'mouse', skied=True))
        assert_filter(page, 'wanlong')
        assert_selected(page, LONG_DRAGON, '长龙道')
        expect(badge).to_be_visible()
        assert_same_canvas(page, canvas)
        assert_same_view(page, start)

        region(page, 'all').click()
        assert_filter(page, 'all')
        assert_selected(page, LONG_DRAGON, '长龙道')
        # Use a painted mid-grade target and then hide it without replacing
        # the renderer. A skied easy piste must still be painted and pickable.
        px, py = painted_target(page, PEONY, 'mouse')
        page.mouse.click(px, py)
        assert_selected(page, PEONY, '芍药花')
        grade_button(page, 'intermediate').click()
        assert_difficulty(page, 'intermediate')
        expect(page.locator(SELECTED)).to_have_count(0)
        expect(page.locator('.map-action [data-act=apply-route]')).to_be_disabled()
        assert page.evaluate('''([x, y, id]) => {
            const {canvas, api} = window.__trailMap, box = canvas.getBoundingClientRect();
            return api.hitTest(x - box.left, y - box.top)?.id !== id;
        }''', [px, py, PEONY])
        painted_target(page, LONG_DRAGON, 'mouse', skied=True)
        assert_same_canvas(page, canvas)
        assert_same_view(page, start)
        grade_button(page, 'intermediate').click()
        assert_difficulty(page)
        assert_selected(page, PEONY, '芍药花')
        choice(page, CROSSING).click()
        assert_selected(page, CROSSING, '山丹丹联滑线')
        assert_same_canvas(page, canvas)
        assert_same_view(page, start)
        assert_points_fit(page, project_route(page, CROSSING))
        # Changing selection from a crossing to a skied route adds a badge
        # below the canvas; the second click must still hit the same route.
        page.mouse.dblclick(*painted_target(page, LONG_DRAGON, 'mouse', skied=True))
        expect(page.locator('#overlay')).to_be_hidden(timeout=60000)
        expect(page.locator('#station-title')).to_have_text('长龙道')
        expect(page.locator('#station-card')).to_be_visible()
        expect(page.locator('#speed')).to_have_text('0')
        page.keyboard.press('ArrowUp')
        expect(page.locator('#station-card')).to_be_hidden()
    print(f'PASS · desktop shared 3D terrain ({relief:.2f}× projected ridge relief), filter-only tabs, both resort picks, drag/zoom, crossing and trailhead', flush=True)


def pinch(page, x, y):
    """Dispatch real Chromium multi-touch; synthetic PointerEvents lack capture."""
    session = page.context.new_cdp_session(page)
    try:
        def send(kind, spread=None):
            points = [] if spread is None else [
                {'x': x - spread, 'y': y, 'id': 1}, {'x': x + spread, 'y': y, 'id': 2}
            ]
            session.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})

        send('touchStart', 28)
        for spread in (34, 40, 46):
            send('touchMove', spread)
        send('touchEnd')
    finally:
        session.detach()


def check_mobile(browser, base):
    with map_page(browser, base, 'genting', viewport={'width': 393, 'height': 760},
                  device_scale_factor=2, is_mobile=True, has_touch=True) as (page, canvas):
        grade_button(page, 'easy').tap()
        expect(choice(page, LONG_DRAGON)).to_have_count(0)
        grade_button(page, 'intermediate').tap()
        assert_difficulty(page, 'easy', 'intermediate')
        grade_button(page, 'easy').tap()
        assert_difficulty(page, 'intermediate')
        grade_button(page, 'intermediate').tap()
        assert_difficulty(page)
        choice(page, LILAC).tap()
        assert_selected(page, LILAC, '紫丁香')
        x, y = canvas_center(page)
        start = shared_view(page)
        for points in start.values():
            assert_points_fit(page, points)
        pinch(page, x, y)
        zoomed = project_route(page, PEONY)
        assert span(zoomed) > span(start[PEONY]) * 1.2, ('pinch did not zoom', start, zoomed)
        assert_selected(page, LILAC, '紫丁香')
        assert_recentered(page, start)

        region(page, 'wanlong').tap()
        assert_filter(page, 'wanlong')
        page.touchscreen.tap(*painted_target(page, PEONY, 'touch'))
        assert_filter(page, 'genting')
        assert_selected(page, PEONY, '芍药花')
        assert_same_canvas(page, canvas)
        assert_same_view(page, start)
        target=painted_target(page, LILAC, 'touch')
        page.touchscreen.tap(*target)
        page.touchscreen.tap(*target)
        expect(page.locator('#overlay')).to_be_hidden(timeout=60000)
        expect(page.locator('#station-title')).to_have_text('紫丁香')
        expect(page.locator('#speed')).to_have_text('0')
    print('PASS · mobile shared terrain, pinch, cross-filter tap and double-tap to the trailhead at DPR 2', flush=True)


def check_fallback(browser, base):
    with map_page(browser, base, 'wanlong', fallback=True, viewport={'width': 960, 'height': 720}) as (page, canvas):
        assert page.locator(CANVAS).evaluate('''canvas => {
            const {width, height} = canvas;
            const frame = canvas.getContext('2d')?.getImageData(0, 0, width, height);
            return frame?.data.some((value, i) => i % 4 === 3 && value > 0);
        }''')
        assert_lifts_toggle(page)
        assert_skied_toggle(page)
        marked = choice(page, LONG_DRAGON)
        badge = marked.locator('.piste-badge')
        expect(badge).to_have_text('已滑过')
        marked.click()
        assert_selected(page, LONG_DRAGON, '长龙道')

        clear = page.locator('[data-act=clear-marks]')
        clear.click()
        expect(badge).to_have_count(0)
        assert page.evaluate('key => JSON.parse(localStorage.getItem(key)).pistes', PISTES) == []
        clear.click()
        expect(badge).to_have_text('已滑过')
        assert page.evaluate('key => JSON.parse(localStorage.getItem(key)).pistes', PISTES) == [MARK]

        region(page, 'genting').click()
        assert_filter(page, 'genting')
        choice(page, PEONY).click()
        assert_selected(page, PEONY, '芍药花')
        assert_same_canvas(page, canvas)
        region(page, 'all').click()
        assert_filter(page, 'all')
        assert_selected(page, PEONY, '芍药花')
        assert_same_canvas(page, canvas)

        def ink_pixels():
            return page.locator(CANVAS).evaluate('''async canvas => {
                const {mapTrailColors, mapSkiedStyle} = await import('/src/piste-map-data.js');
                const keys = [mapTrailColors.intermediate, mapSkiedStyle.line, mapSkiedStyle.dash];
                const palette = keys.map(hex => hex.slice(1).match(/../g).map(n => parseInt(n, 16)));
                const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
                const hits = [0, 0, 0];
                for (let i = 0; i < pixels.length; i += 4) {
                    if (pixels[i + 3] < 250) continue;
                    for (let k = 0; k < palette.length; k++) {
                        if (palette[k].every((c, channel) => Math.abs(c - pixels[i + channel]) <= 8)) hits[k]++;
                    }
                }
                return hits;
            }''')

        baseline = ink_pixels()
        page.locator('[data-act=map-skied]').click()
        ordinary = ink_pixels()
        assert ordinary[1] < baseline[1], (baseline, ordinary)
        page.locator('[data-act=map-skied]').click()
        restored = ink_pixels()
        assert restored[1] > ordinary[1] and restored[1] > 4, (baseline, ordinary, restored)
        grade_button(page, 'intermediate').click()
        assert_difficulty(page, 'intermediate')
        expect(page.locator(SELECTED)).to_have_count(0)
        assert_same_canvas(page, canvas)
        filtered = ink_pixels()
        assert baseline[0] > 30 and filtered[0] == 0 and filtered[1] > 4 and filtered[2] > 4, (baseline, filtered)
        grade_button(page, 'intermediate').click()
        assert_difficulty(page)
        assert_selected(page, PEONY, '芍药花')
    print('PASS · WebGL-disabled 2D fallback, grade-filtered canvas ink, skied dashes, persistent progress clear/undo', flush=True)


@contextmanager
def vite_server():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    proc = subprocess.Popen(['node', 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1',
                             '--port', str(port), '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                with urlopen(base, timeout=.5):
                    break
            except OSError:
                if proc.poll() is not None:
                    raise RuntimeError('Vite could not start')
                time.sleep(.1)
        else:
            raise RuntimeError('Vite did not become ready')
        yield base
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def main():
    with vite_server() as base, sync_playwright() as pw:
        for check in (check_desktop, check_mobile, check_fallback):
            # The first two scenarios load the full software-rendered game.
            # A fresh browser also resets WebGL resources between them.
            browser = pw.chromium.launch(channel=os.environ.get('CHROME_CHANNEL') or None,
                                         args=['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'])
            try:
                check(browser, base)
            finally:
                browser.close()


if __name__ == '__main__':
    main()
