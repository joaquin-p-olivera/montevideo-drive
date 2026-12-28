"""Count WebGPU pipeline creation across sector changes. Never a frame-rate test."""
import argparse
import json
import math
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from migration import WEB, serve, STILLS, RESIDENTIAL, STREETSCAPE


# Fixed eye and target in survey coordinates, independent of store selection.
STORES = [
    (-70.5, 158.5, 17, -79, 164, 15.5),
    (231.387825, 386.568199, 15.080063, 234.183938, 381.25955, 15.080063),
    (-130.964607, 195.121704, 15.909388, -134.520918, 199.954162, 15.909388),
    (-170.892423, 304.167883, 12.786971, -166.02004, 307.669295, 12.786971),
    (-69.289739, 157.4115, 16.41, -74.122197, 153.855189, 16.41),
    (-40.794813, 136.129747, 16.957796, -35.962355, 139.686058, 16.957796),
    (-105.662805, 222.236907, 17.165, -100.830346, 225.793218, 17.165),
    (-91.39459, 186.301201, 16.476441, -96.227048, 182.74489, 16.476441),
    (-131.438995, 239.905316, 15.705, -136.271453, 236.349005, 15.705),
]
GRID = [(x, y, x + 10 * math.cos(a), y + 10 * math.sin(a), 1.7)
        for x in range(-400, 401, 200) for y in range(-300, 401, 175) for a in (0, 2.1, 4.2)]
LOOP = STORES + GRID + ['bus', 'drive']
EXTRA = list(STILLS.values()) + list(RESIDENTIAL.values()) + [s[1] for s in STREETSCAPE.values()]

# Count all submissions in a step, including intermediate readiness frames.
COUNT = """
window.created = 0;
for (const method of ['createRenderPipeline','createRenderPipelineAsync']) {
  const original = GPUDevice.prototype[method];
  GPUDevice.prototype[method] = function(...args) {
    window.created++;
    return original.apply(this,args);
  };
}
"""
# Isolated Playwright page only. Skip rasterization and the blank canvas
# check together. Use real submission by default to catch validation errors.
ENCODE_ONLY = """
GPUQueue.prototype.submit = () => {};
GPUCanvasContext.prototype.getConfiguration = () => null;
"""
STEP = """async p => {
  const before = window.created;
  if (p === 'bus') {
    const [x,y,,h] = study.busPose();
    await study.passage(2,[x+Math.cos(h)*12,y+Math.sin(h)*12,x,y,1.8]);
  } else if (p === 'drive') await study.frame(-1,6,2);
  else if (p.length === 5) await study.passage(2,p);
  else await study.view(p);
  const {reflectedMeshes, activeIndices, uploadedTiles, evictedTiles} = study.work();
  if (study.stats().network?.errors) throw Error('Sector download failed');
  return {created:window.created-before,reflectedMeshes,activeIndices,uploadedTiles,evictedTiles};
}"""


def memory_loop(page, laps, errors):
    # Return to the same storefront before sampling. Force GC only in this
    # external diagnostic so unreachable allocations do not hide retention.
    cdp = page.context.new_cdp_session(page)
    poses = [STORES[1], STORES[2], STORES[6], GRID[0], GRID[9], GRID[30],
             GRID[39], GRID[60], GRID[72], EXTRA[4], EXTRA[5], 'bus', STORES[0]]
    rows = []
    for lap in range(laps):
        created = 0
        for pose in poses:
            step = page.evaluate(STEP, pose)
            if errors or not step['activeIndices']:
                raise RuntimeError((lap, pose, step, errors))
            created += step['created']
        page.evaluate("""async () => {
          await new Promise(r => setTimeout(r, 40));
          const context = document.querySelector('#world').getContext('webgpu');
          await context.getConfiguration?.()?.device.queue.onSubmittedWorkDone();
        }""")
        cdp.send('HeapProfiler.collectGarbage')
        usage = cdp.send('Runtime.getHeapUsage')
        work = page.evaluate('study.work()')
        rows.append(dict(lap=lap+1, created=created, heapBytes=usage['usedSize'],
                         backingBytes=usage.get('backingStorageSize'), **work))
    if errors:
        raise RuntimeError(errors)
    return rows


def sweep(root, profile, encode_only, laps=0):
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-webgpu', '--use-angle=swiftshader',
                  '--enable-unsafe-swiftshader', '--enable-features=Vulkan',
                  '--use-vulkan=swiftshader'])
        page = browser.new_page(viewport={'width': 1080, 'height': 660})
        page.set_default_timeout(420000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('console', lambda m: errors.append(m.text[:300])
                if m.type == 'error' or 'GPUValidationError' in m.text else None)
        page.add_init_script(COUNT + (ENCODE_ONLY if encode_only else ''))
        url = root + 'play.html?test=1&route=rivera&pair=solano'
        page.goto(url + ('&solano=1' if profile == 'solano' else ''), wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or not page.evaluate('!!window.ready'):
            raise RuntimeError((page.locator('#status').inner_text(), errors))
        if laps:
            rows = memory_loop(page, laps, errors)
            browser.close()
            return rows
        rows = []
        for stage, poses in [('out', LOOP), ('repeat', LOOP), ('landmarks', EXTRA)]:
            for i, pose in enumerate(poses):
                sample = page.evaluate(STEP, pose)
                shop = poses is LOOP and i < len(STORES)
                if errors or not sample['activeIndices'] or (shop and not sample['reflectedMeshes']):
                    raise RuntimeError((stage, i, sample, errors))
                rows.append(dict(stage=stage, index=i, pose=pose, **sample))
        browser.close()
        return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--encode-only', action='store_true', help='skip GPU execution and image validation')
    parser.add_argument('--memory-laps', type=int, default=0, help='repeat a shorter route with forced GC')
    args = parser.parse_args()
    if args.memory_laps < 0:
        parser.error('--memory-laps must be non-negative')
    result = {'encodeOnly': args.encode_only, 'memoryLaps': args.memory_laps}
    with serve(WEB / 'public') as root:
        for name in ('solano', 'play'):
            result[name] = sweep(root, name, args.encode_only, args.memory_laps)
            print(name, sum(row['created'] for row in result[name]), flush=True)
            args.output.write_text(json.dumps(result, indent=2))
