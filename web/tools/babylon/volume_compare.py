"""Check matched on-foot game frames and export lossless copies of the JPEGs."""
import json
from pathlib import Path
import shutil
from statistics import median
import sys

from PIL import Image, ImageChops, ImageStat

from block_review import encode
from volume_review import VOLUME


def compare(left, right, name, motion):
    size = (1280, 720) if motion else (1920, 1080)
    images = []
    states = []
    poses = []
    for source in (left, right):
        sample = json.loads((source/(name+'.json')).read_text())
        states.append(sample['state'])
        poses.append(sample['camera'])
        state = states[-1]
        if not state['webgpu'] or (state['width'], state['height']) != size or not state['districtReady']:
            raise ValueError(f'{source}/{name} failed the render check')
        if state['network']['errors'] or state['network']['pending'] or state['player']['collided']:
            raise ValueError(f'{source}/{name} failed the streaming check')
        with Image.open(source/(name+'.jpg')) as frame:
            if frame.size != size or ImageStat.Stat(frame.convert('L')).stddev[0] < 10:
                raise ValueError(f'{source}/{name} blank or scaled')
            images.append(frame.convert('RGB'))
    if poses[0] != poses[1]:
        raise ValueError(f'{name} camera mismatch')
    a, b = states
    for key in ('player', 'clock', 'cars', 'people', 'level', 'planar', 'ssr', 'film'):
        if a[key] != b[key]:
            raise ValueError(f'{name} differs for {key}')
    if a.get('volume') or not b['volume'] or not b['playerTriangles'] or b['skinnedWalkers'] > 2:
        raise ValueError(f'{name} missing profile or actor overload')
    facades = b['facades']
    if facades['fittedWindows'] != a['facades']['streetWindows'] or not facades['slidingFrames']:
        raise ValueError(f'{name} facade coverage regression')
    if name in ('gallery', 'roof') and facades.get('setbackPanels') != 8:
        raise ValueError('Expected both upper returns')
    delta = ImageChops.difference(*images).convert('L')
    pixels = sum(delta.histogram()[10:])
    if not pixels:
        raise ValueError(f'{name} unchanged')
    return dict(view=name, camera=poses[0], time=a['clock'], indices=[a['indices'], b['indices']],
                submittedChangePct=round(100*(b['indices']/a['indices']-1), 3),
                changedLumaPixelsAt10=pixels, meshCount=[a['meshCount'],b['meshCount']],
                residentBytes=[a['residentBytes'],b['residentBytes']], skinnedWalkers=b['skinnedWalkers'],
                loadedSectors=[a['network']['loaded'],b['network']['loaded']])


def export(root):
    out = root/'review'
    for side in ('before','after'):
        (out/side).mkdir(exist_ok=True, parents=True)
    photos = []
    for name in ('walk','portrait',*VOLUME):
        photos.append(compare(root/'before',root/'after',name,False))
        for side in ('before','after'):
            shutil.copyfile(root/side/(name+'.jpg'),out/side/(name+'.jpg'))
    left, right = root/'moveA',root/'moveB'
    frames = [compare(left,right,f'f{i:03}',True) for i in range(18)]
    if frames[-1]['camera']['speed'] <= frames[6]['camera']['speed'] or frames[-1]['camera']['mode']!='walk':
        raise ValueError('Expected a transition from walking to running')
    for folders, name in [([left],'before'),([right],'after'),([left,right],'split')]:
        encode(folders,out/(name+'.mp4'),count=len(frames),rate=11,labels=('FILM','VOLUME'),center_pair=True,
               credit='Buceo skins adapted from MakeHuman CC0. Cesium Man and Milk Truck, Cesium 2017 CC BY 4.0.')
    example = json.loads((root/'after/roof.json').read_text())['state']
    audit = dict(renderer='Chromium WebGPU SwiftShader', hour=16, quality='ultra', weather='clear',
                 cars=example['cars'], people=example['people'], playerTriangles=example['playerTriangles'],
                 facades=example['facades'], photos=photos, frames=frames)
    (out/'audit.json').write_text(json.dumps(audit,indent=2)+'\n')
    for samples in (photos,frames):
        print(len(samples), 'frames, median index change (%)',median(f['submittedChangePct'] for f in samples))


if __name__ == '__main__':
    export(Path(sys.argv[1]))
