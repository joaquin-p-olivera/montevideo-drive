"""Validate the Rivera trial and publish full-resolution frames and H.264 clips."""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

from rivera_peak import TICKS, VIEWS


def check(root, name, tick, hour, weather, size, pose=None, candidate='after', *, fitted_trees=0):
    states = []
    digest = {}
    for revision in ('before', candidate):
        folder = root/revision
        data = json.loads((folder/(name+'.json')).read_text())
        state = data['state']
        if data.get('pose') != pose or (pose is None and not state.get('chase')):
            raise ValueError(f'{revision}/{name}: different camera')
        if (data['tick'], data['hour'], data['weather']) != (tick, hour, weather):
            raise ValueError(f'{revision}/{name}: different time or driving input')
        if not state['showcase'] or not state['webgpu'] or not state['riveraModels']:
            raise ValueError(f'{revision}/{name}: incomplete renderer')
        if (state['cars'], state['people'], state['level']) != (100, 200, 2):
            raise ValueError(f'{revision}/{name}: different population or quality')
        if state['network']['pending'] or state['network']['errors']:
            raise ValueError(f'{revision}/{name}: missing sectors')
        jpg = folder/(name+'.jpg')
        with Image.open(jpg) as frame:
            if frame.size != size or (state['width'], state['height']) != size:
                raise ValueError(f'{revision}/{name}: wrong resolution')
            if ImageStat.Stat(frame.convert('L')).stddev[0] < 5:
                raise ValueError(f'{revision}/{name}: blank frame')
        digest[revision] = hashlib.sha256(jpg.read_bytes()).hexdigest()
        states.append(state)
    a, b = states
    for key in ['clock', 'chase', 'player', 'riveraModels', 'film', 'sunMaps', 'planar', 'ssr',
                'moving', 'visibleParked', 'visiblePeople', 'activeTiles', 'prePassSamples']:
        if pose is not None and key == "chase":
            continue
        if key == 'activeTiles' and fitted_trees:
            # The new fronts remove three district batches. Require the same
            # loaded sectors and distant city, and bound the active delta.
            if (a['tiles'] - b['tiles'] == 3 and 0 <= a[key] - b[key] <= 3
                    and a['backdropTiles'] == b['backdropTiles']
                    and a['network']['loaded'] == b['network']['loaded']):
                continue
            raise ValueError(f'{name}: inconsistent sector coverage')
        if key == 'riveraModels' and fitted_trees:
            old, new = a[key].copy(), b[key].copy()
            replaced = old.pop('activeTrees') - new.pop('activeTrees')
            if old == new and 0 <= replaced <= fitted_trees:
                continue
        if a[key] != b[key]:
            raise ValueError(f'{name}: mismatch in {key}')
    expected = dict(temporal=True, softSun=True, aoSamples=24, asphaltSize=4096, probes=True)
    if b.get('riveraQuality') != expected or b['sunMapSize'] != 2048:
        raise ValueError(f'{name}: incomplete quality settings')
    with Image.open(root/'before'/(name+'.jpg')) as old, Image.open(root/candidate/(name+'.jpg')) as new:
        delta = ImageStat.Stat(ImageChops.difference(old, new)).mean
    return dict(name=name, tick=tick, hour=hour, weather=weather, camera=pose or a['chase'],
                activeIndices=[a['indices'], b['indices']], textures=[a['textures'], b['textures']],
                shadowResolution=[a['sunMapSize'], b['sunMapSize']], quality=b['riveraQuality'],
                meanAbsoluteChangeRGB=[round(d, 3) for d in delta], sha256=digest)


def encode(folder, output, rate=6, count=len(TICKS)):
    # Hold each render for four output frames. Never interpolate missing frames.
    subprocess.run(['ffmpeg','-v','error','-y','-framerate',str(rate),'-i',str(folder/'f%03d.jpg'),
                    '-vf',f'fps={4*rate},format=yuv420p','-frames:v',str(4*count),
                    '-c:v','libx264','-threads','2','-crf','20','-movflags','+faststart',str(output)],check=True)


def comparison(dest):
    # Play both complete passes first. The third view reuses matching halves
    # of the two frames without reducing either side's pixel density.
    captions = ("fontsize=20:fontcolor=white:box=1:boxborderw=9:"
                "boxcolor=black@0.70:y=26")
    graph = (
        '[0:v]split=2[a][c];[1:v]split=2[b][d];'
        f'[a]drawtext=text=Before:x=26:{captions}[old];'
        f'[b]drawtext=text=After:x=26:{captions}[new];'
        '[c]crop=640:720:0:0[left];[d]crop=640:720:640:0[right];'
        '[left][right]hstack,drawbox=x=639:y=0:w=2:h=720:c=white@0.8:t=fill,'
        f'drawtext=text=Before:x=26:{captions},drawtext=text=After:x=w-tw-26:{captions}[pair];'
        '[old][new][pair]concat=n=3:v=1:a=0[out]'
    )
    subprocess.run(['ffmpeg','-v','error','-y','-i',str(dest/'before.mp4'),'-i',str(dest/'after.mp4'),
                    '-filter_complex',graph,'-map','[out]','-c:v','libx264','-pix_fmt','yuv420p',
                    '-threads','2','-crf','22','-movflags','+faststart',str(dest/'compare.mp4')],check=True)


def verify_clip(file, passes, rate=6, count=len(TICKS)):
    metadata = subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-count_frames',
        '-show_entries', 'stream=codec_name,width,height,nb_read_frames,duration',
        '-of', 'json', str(file)])
    stream = json.loads(metadata)['streams'][0]
    if (stream['codec_name'], stream['width'], stream['height']) != ('h264', 1280, 720):
        raise ValueError(f'{file}: expected 720p H.264')
    if (int(stream['nb_read_frames']) != 4*passes*count
            or abs(float(stream['duration'])-passes*count/rate) > 0.001):
        raise ValueError(f'{file}: incomplete driving clip')


def preview(dest, rate=6, count=len(TICKS)):
    # GitHub can display the split directly on a phone without a video player.
    graph = (f'[0:v]fps={rate},scale=512:-2:flags=lanczos,split[a][b];'
             '[a]palettegen=max_colors=144[p];[b][p]paletteuse=dither=bayer:bayer_scale=3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(2*count/rate),
                    '-i', str(dest/'compare.mp4'), '-filter_complex', graph, '-loop', '0',
                    str(dest/'preview.gif')], check=True)


def publish(root, dest):
    frames = [check(root, f'f{i:03}', t, 16, 'clear', (1280,720)) for i,t in enumerate(TICKS)]
    stills = [check(root, name, 108, hour, weather, (1920,1080)) for name,hour,weather in VIEWS]
    for version in ('before','after'):
        (dest/version).mkdir(parents=True, exist_ok=True)
        for name,_,_ in VIEWS:
            shutil.copyfile(root/version/(name+'.jpg'), dest/version/(name+'.jpg'))
        encode(root/version, dest/(version+'.mp4'))
        verify_clip(dest/(version+'.mp4'), 1)
    comparison(dest)
    verify_clip(dest/'compare.mp4', 3)
    preview(dest)
    result = dict(renderer='WebGPU / Chromium SwiftShader', cars=100, people=200,
                  captureHz=6, video=[1280,720], images=[1920,1080], stills=stills, frames=frames)
    (dest/'audit.json').write_text(json.dumps(result,indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    parser.add_argument('dest',type=Path)
    args = parser.parse_args()
    publish(args.root,args.dest)
