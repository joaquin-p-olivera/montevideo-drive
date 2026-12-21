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
    key('t', 'drive')
    phase = page.locator('#taxi-hud').get_attribute('data-phase')
    if phase not in ('pickup', 'boarding'):
        raise RuntimeError(phase)
    snapshot('taxi')
    key('c', 'drive')
    key('k', 'drive')
    key('k', 'drive')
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
