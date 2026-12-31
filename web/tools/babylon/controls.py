"""Exercise real keyboard events on the integral test canvas before the benchmark."""


def controls(page, out):
    def observer(mode):
        value = page.evaluate('study.observer()')
        if value['mode'] != mode:
            raise RuntimeError(value)
        return value

    def key(key, mode):
        page.keyboard.press(key)
        return observer(mode)

    def snapshot(name):
        page.screenshot(path=out / (name+'.jpg'), quality=94)

    stats = page.evaluate('study.stats().network')
    if not stats or not 0 < stats['loaded'] < stats['sectors'] or stats['errors']:
        raise RuntimeError(stats)
    key('m', 'drive')
    page.wait_for_function('document.querySelector("#city-map").open')
    snapshot('map')
    key('Escape', 'drive')
    if page.evaluate('document.querySelector("#city-map").open'):
        raise RuntimeError('El mapa quedó abierto')
    # The start of the benchmark lies on a segment with unconfirmed
    # direction. Follow the production route onto Solano before requesting.
    page.evaluate('study.frame(-1,4.7,1)')
    key('t', 'drive')
    phase = page.locator('#taxi-hud').get_attribute('data-phase')
    if phase not in ('pickup', 'boarding'):
        raise RuntimeError((phase,page.locator("#taxi-hud").inner_text()))
    snapshot('taxi')
    # A fare locks vehicle switching and the drone, but not the lights.
    lamps = page.locator('#lamps')
    if lamps.count():
        for code, label in [('q', '◀'), ('e', '▶'), ('b', 'Balizas'),
                            ('l', 'baja'), ('l', 'alta'), ('l', 'apagada'), ('l', 'auto')]:
            key(code, 'drive')
            assert label in lamps.text_content(), (code, lamps.text_content())
    key('c', 'drive')
    key('k', 'drive')
    key('k', 'drive')
    key('r', 'drive')
    key('f', 'walk')
    page.evaluate('study.keyframe(.05)')
    snapshot('walk')
    start = key('c', 'drone')
    page.keyboard.down('w')
    page.evaluate('study.keyframe(.1)')
    page.keyboard.up('w')
    end = observer('drone')
    if (start['x'],start['y']) == (end['x'],end['y']):
        raise RuntimeError(end)
    snapshot('drone')
    key('c', 'walk')
    key('f', 'drive')
    key('r', 'drive')
    print('Verified observer, map, taxi and HTTP sectors', stats, flush=True)


def resume_controls(page):
    """Use Play's actual dialog and input handlers, with deterministic simulation steps."""
    page.evaluate("""async () => {
        const menu = document.querySelector('#options');
        const world = document.querySelector('#world');
        const key = (type, target = world, repeat = false) =>
            target.dispatchEvent(new KeyboardEvent(type, {code: 'KeyW', bubbles: true, repeat}));
        const visibility = hidden => {
            if (hidden) Object.defineProperty(document, 'hidden', {value: true, configurable: true});
            else delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
        };
        const moved = () => {
            const {x, y} = study.observer();
            study.tick(.1);
            const end = study.observer();
            return Math.hypot(end.x - x, end.y - y) > .001;
        };
        // The drone has no coasting distance, so a single stale tick is visible.
        document.querySelector('#camera').click();
        if (study.observer().mode !== 'drone') throw Error('Expected drone');
        for (const scenario of ['before', 'after', 'keyup', 'stale', 'input', 'blur', 'hidden', 'escape']) {
            if (scenario === 'stale') key('keydown');
            document.querySelector('#menu').click();
            if (!menu.open) throw Error('Expected pause');
            key('keydown', document.querySelector('#hour'));
            if (moved()) throw Error('Moved while paused');
            const closed = new Promise(resolve => menu.addEventListener('close', resolve, {once: true}));
            document.querySelector('#resume').click();
            // close() returns synchronously. The close event arrives later.
            if (scenario === 'input') key('keydown', document.querySelector('#hour'));
            else if (scenario !== 'after') key('keydown', world, scenario === 'stale');
            if (scenario === 'keyup') key('keyup');
            if (scenario === 'blur') window.dispatchEvent(new Event('blur'));
            if (scenario === 'hidden') {
                visibility(true);
                key('keydown');
            }
            if (scenario === 'escape')
                world.dispatchEvent(new KeyboardEvent('keydown', {code: 'Escape', bubbles: true}));
            await closed;
            if (scenario === 'escape') {
                if (!menu.open || moved()) throw Error('Reopened pause was lost');
                const reopened = new Promise(resolve => menu.addEventListener('close', resolve, {once: true}));
                document.querySelector('#resume').click();
                await reopened;
            }
            if (scenario === 'hidden') visibility(false);
            if (scenario === 'after') key('keydown');
            const active = moved();
            key('keyup');
            if (active !== ['before', 'after'].includes(scenario) || moved())
                throw Error('Unexpected movement after resume: ' + scenario);
        }
        document.querySelector('#camera').click();
        if (study.observer().mode !== 'drive') throw Error('Expected drive');
    }""")
