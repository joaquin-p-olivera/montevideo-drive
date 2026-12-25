"""Capture the same driving inputs in the normal and opt-in Rivera clients."""
import argparse
import json
import os
import subprocess
from time import monotonic
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

from migration import WEB, serve

STILLS = [('noon', 12, 'clear', 72), ('turn', 12, 'clear', 183),
          ('evening', 18.5, 'clear', 132), ('night', 21.5, 'clear', 84),
          ('wet', 16, 'wet', 64)]
TRACK = [(f'f{i:03}', 12, 'clear', i * 10) for i in range(41)]


def capture(folder, motion, block, *, tracks=None, profile=None):
    folder.mkdir(exist_ok=True, parents=True)
    width, height = (1280, 720) if motion else (1920, 1080)
    with serve(WEB / 'public') as root, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader'])
        page = browser.new_page(viewport={'width': width, 'height': height})
        page.set_default_timeout(720000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        def on_message(message):
            severe = ('GPUValidationError', 'WebGPU uncaptured error', 'Invalid CommandBuffer',
                      'Error while parsing WGSL', 'GPUOutOfMemoryError', 'context lost')
            if message.type == 'error' or any(fragment in message.text for fragment in severe):
                errors.append(message.text[:600])

        page.on('console', on_message)
        page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
        query = 'test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30'
        if block:
            query += '&rivera=' + (profile or 'block')
        page.goto(root + 'play.html?' + query, wait_until='commit')
        # A failed WebGPU pipeline may never reach the first rendered frame.
        # Surface the shader diagnostics instead of waiting for the full timeout.
        deadline = monotonic() + 720
        while not errors and not page.evaluate('!!(window.ready || window.failed)'):
            if monotonic() >= deadline:
                raise TimeoutError('No first frame after 12 minutes')
            page.wait_for_timeout(300)
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        samples = tracks or [(row, None) for row in (TRACK if motion else STILLS)]
        for (name, hour, weather, tick), start in samples:
            state = page.evaluate("""async ([hour,weather,tick,start])=>{
              for(const [id,value,event] of [['weather',weather,'change'],['hour',hour*60,'input']]){
                const control=document.getElementById(id);
                if(control.value!==String(value)){
                  control.value=value;
                  control.dispatchEvent(new Event(event));
                }
              }
              return study.frame(-1,tick/60,2,start);
            }""", [hour, weather, tick, start])
            path = folder / (name + '.jpg')
            page.screenshot(path=path, quality=92 if motion else 95)
            if errors:
                raise RuntimeError(errors)
            if not state['webgpu'] or (state['width'], state['height']) != (width, height):
                raise RuntimeError(state)
            path.with_suffix('.json').write_text(json.dumps(dict(
                hour=hour, weather=weather, tick=tick, block=block, profile=profile, start=start, state=state), indent=2))
            print(name, state['player']['distance'], state['network'], flush=True)
        browser.close()



def check_pair(left, right, sample, motion, *, district=False, start=None, profiles=("block", "district"), compare_residency=False):
    name, hour, weather, tick = sample
    size = (1280, 720) if motion else (1920, 1080)
    rows = []
    frames = []
    for block, folder in enumerate((left, right)):
        row = json.loads((folder / (name + '.json')).read_text())
        state = row['state']
        if (row['block'], row['hour'], row['weather'], row['tick']) != (district or bool(block), hour, weather, tick):
            raise ValueError(f'{name}: mismatched inputs')
        if district and (row['profile'] != profiles[block] or row['start'] != start):
            raise ValueError(f'{name}: mismatched profile or location')
        if not state['webgpu'] or (state['width'], state['height']) != size:
            raise ValueError(f'{name}: wrong backend or resolution')
        if state['network']['errors'] or state['network']['pending'] or state['player']['collided']:
            raise ValueError(f'{name}: incomplete frame')
        with Image.open(folder / (name + '.jpg')) as frame:
            # A rejected GPU command buffer can leave only the sky and fog.
            # Check the roadway independently, including in night captures.
            street = frame.crop((0, size[1] * 2 // 3, *size))
            if frame.size != size or ImageStat.Stat(street).mean[0] < (10 if hour >= 20 else 24):
                raise ValueError(f'{name}: invalid image')
            frames.append(frame.convert('RGB'))
        rows.append(state)
    a, b = rows
    for key in ['player', 'clock', 'cars', 'people', 'parked', 'level', 'network', 'planar', 'ssr']:
        if key == 'network' and compare_residency:
            if a[key]['sectors'] != b[key]['sectors']:
                raise ValueError(f'{name}: mismatched sector manifest')
            continue
        if a[key] != b[key]:
            raise ValueError(f'{name}: {key} differs')
    if district:
        if profiles == ('district', 'street'):
            # The original District motion clips predate the readiness
            # counter. Retain the frame and asset checks available then.
            if not b.get('districtReady') or (not motion and not a.get('districtReady')):
                raise ValueError(f'{name}: missing district assets')
            if (a['facades'].get('streetWindows') or b['facades'].get('streetWindows', 0) < 35
                    or b['facades'].get('streetBalconies') != 8):
                raise ValueError(f'{name}: missing or mismatched street elevations')
        if not motion and not b.get('districtReady'):
            raise ValueError(f'{name}: fallback assets')
        if name == 'fleet' and not (b['districtSedans'] and b['districtVans']):
            raise ValueError('Missing vehicles in fleet comparison')
        if name == 'return' and b['facades']['verdiReturns'] != 3:
            raise ValueError('Missing Verdi survey geometry')
        if (a['heroTriangles'] != b['heroTriangles'] or a['level'] != 2 or
                a['chase'] != b['chase'] or (a['cars'], a['people']) != (100, 200) or
                not b['facades']['verdiBand'] or b['districtWalkers'] > 4):
            raise ValueError(f'{name}: district camera, workload or asset mismatch')
    elif a['heroTriangles'] >= b['heroTriangles'] or a['level'] != 2:
        raise ValueError(f'{name}: expected the upgraded GT and Ultra profile')
    diff = ImageStat.Stat(ImageChops.difference(*frames)).mean
    if max(diff) < 1:
        raise ValueError(f'{name}: profiles did not change the image')
    fields = ['indices', 'meshCount', 'textures', 'heroTriangles', 'residentBytes']
    if district:
        fields += ['triangles', 'nearTrees', 'farTrees', 'districtWalkers', 'chase']
        if not motion:
            fields += ['districtSedans', 'districtVans']
    return dict(name=name, tick=tick, hour=hour, weather=weather, player=a['player'],
                network=a['network'], cars=a['cars'], people=a['people'],
                meanAbsoluteChangeRGB=diff,
                before={k: a.get(k) for k in fields}, after={k: b[k] for k in fields})


def encode(inputs, target, *, count=len(TRACK), rate=6, labels=('BASE','BLOCK'), credit='', center_pair=False, crf=21):
    command = ['ffmpeg', '-loglevel', 'error', '-y']
    for folder in inputs:
        command += ['-framerate', str(rate), '-i', str(folder / 'f%03d.jpg')]
    if len(inputs) == 2:
        # The driving wipe preserves the horizontal field of view. For
        # on-foot comparisons, keep the same centre crop on both sides
        # to show both silhouettes at the original 720p sampling density.
        left, right = (320, 320) if center_pair else (0, 640)
        command += ['-filter_complex',
                    f'[0:v]crop=640:720:{left}:0[l];[1:v]crop=640:720:{right}:0[r];'
                    '[l][r]hstack,drawbox=x=639:y=0:w=2:h=720:c=white@0.7:t=fill,'
                    f'drawtext=text={labels[0]}:x=24:y=24:fontsize=23:fontcolor=white:box=1:boxborderw=8:boxcolor=black@0.7,'
                    f'drawtext=text={labels[1]}:x=w-tw-24:y=24:fontsize=23:fontcolor=white:box=1:boxborderw=8:boxcolor=black@0.7']
    subprocess.run(command + ['-c:v', 'libx264', '-threads', '2', '-crf', str(crf),
                   '-metadata', 'comment=Montevideo Drive. IM and OpenStreetMap contributors (ODbL). '
                   'Adapted storefront: sirgabouy, Mapillary 1632134304603562 (CC BY-SA 4.0). '
                   'CarConcept adaptation: Eric Chadwick / Darmstadt Graphics Group GmbH (CC BY 4.0). '
                   'Blouberg Sunrise 2, Poly Haven (CC0). See docs/buceo/rivera-trial/block. ' + credit,
                   '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(target)], check=True)
    result = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height,nb_frames', '-of', 'json', str(target)])
    stream = json.loads(result)['streams'][0]
    if (stream['width'], stream['height'], int(stream['nb_frames'])) != (1280, 720, count):
        raise ValueError(f'Unexpected video {stream}')


def compare(folder):
    output = folder / 'review-block'
    output.mkdir(exist_ok=True)
    results = {}
    for prefix, samples in [('static', STILLS), ('ride', TRACK)]:
        left, right = folder / (prefix + 'A'), folder / (prefix + 'B')
        results[prefix] = [check_pair(left, right, sample, prefix == 'ride') for sample in samples]
    (output / 'audit.json').write_text(json.dumps(results, indent=2) + '\n')
    for inputs, name in [([left], 'before'), ([right], 'after'), ([left, right], 'split')]:
        encode(inputs, output / (name + '.mp4'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('mode', choices=['motion', 'stills', 'compare'])
    parser.add_argument('--block', action='store_true')
    args = parser.parse_args()
    if args.mode == 'compare':
        compare(args.folder)
    else:
        capture(args.folder, args.mode == 'motion', args.block)
