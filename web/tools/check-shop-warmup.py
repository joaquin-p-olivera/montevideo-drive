"""Compare the first Solano shop mirror draw with and without draw warmup."""
import os
from pathlib import Path

from visual import serve, sync_playwright

MEASURE = """() => {
  const scene = window.__scene;
  let start, sample, gl;
  const firstUse = {getUniformLocation: 0, createVertexArray: 0};
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  scene.onBeforeRender = function(renderer, world, camera) {
    before.apply(this, arguments);
    if (camera.layers.mask !== 4 || sample) return;
    // Linking alone can still leave hundreds of synchronous lookups and
    // new vertex bindings in the first visible pass. Count, don't time.
    gl = renderer.getContext();
    for (const method of Object.keys(firstUse)) {
      const original = gl[method].bind(gl);
      gl[method] = (...args) => {
        if (!sample) firstUse[method]++;
        return original(...args);
      };
    }
    start = [renderer.info.programs.length, renderer.info.render.calls];
  };
  scene.onAfterRender = function(renderer, world, camera) {
    after.apply(this, arguments);
    if (camera.layers.mask !== 4 || sample) return;
    sample = {...firstUse, programs: renderer.info.programs.length - start[0],
              draws: renderer.info.render.calls - start[1]};
  };
  try {
    app.drive(-66.66, 162.64, Math.atan2(.8, -.6), 1);
    if (!sample?.draws) throw Error('No shop mirror at Solano and Rivera');
    return sample;
  } finally {
    if (gl) for (const method of Object.keys(firstUse)) delete gl[method];
    scene.onBeforeRender = before;
    scene.onAfterRender = after;
  }
}"""


def measure(pw, url, warm):
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':512, 'height':288}, screen={'width':1920, 'height':1080})
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.goto(f'{url}?test=1&quality=ultra&physics=rapier&hour=12&weather=clear&vehicle=suv&stats=1&shopWarmup={warm}',
              wait_until='commit')
    page.wait_for_function('window.appReady', timeout=240000)
    result = page.evaluate(MEASURE)
    browser.close()
    assert not errors, errors
    return result


with serve(Path(__file__).resolve().parents[1] / 'public') as url, sync_playwright() as pw:
    cold, warm = [measure(pw, url, mode) for mode in (0, 1)]
    print('First reflected view', cold, 'after warmup', warm)
    assert cold['draws'] == warm['draws']
    assert cold['programs'] > warm['programs'] == 0
    assert cold['getUniformLocation'] > warm['getUniformLocation'] == 0
    assert cold['createVertexArray'] > warm['createVertexArray'] == 0
