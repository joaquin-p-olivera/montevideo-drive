"""Check matched on-foot game frames and export lossless copies of the JPEGs."""
import json
from pathlib import Path
import shutil
from statistics import median
import sys

from PIL import Image, ImageChops, ImageStat

from block_review import encode
from volume_review import VOLUME


def compare(left, right, name, motion, street=False):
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
    if bool(a.get('volume')) != street or not b['volume'] or not b['playerTriangles'] or b['skinnedWalkers'] > 2:
        raise ValueError(f'{name} missing profile or actor overload')
    if street:
        # The streamer creates one mesh per resident tile. Report changes in
        # both, separating those tiles from the actor and lighting overhead.
        extra_meshes = b['meshCount'] - a['meshCount']
        extra_tiles = b['residentTiles'] - a['residentTiles']
        if b['playerTriangles'] >= a['playerTriangles'] or b['indices'] > 1.04*a['indices']:
            raise ValueError(f'{name} exceeded the geometry budget')
        if extra_meshes - extra_tiles > 2 or b['residentBytes'] > 1.02*a['residentBytes']:
            raise ValueError(f'{name} exceeded the actor or tile buffer budget')
        if b['meshCount'] > 1.01*a['meshCount']:
            raise ValueError(f'{name} exceeded total mesh growth of one percent')
    facades = b['facades']
    if facades['fittedWindows'] != a['facades']['streetWindows'] or not facades['slidingFrames']:
        raise ValueError(f'{name} facade coverage regression')
    if name in ('gallery', 'roof') and facades.get('setbackPanels') != 8:
        raise ValueError('Expected both upper returns')
    delta = ImageChops.difference(*images).convert('L')
    pixels = sum(delta.histogram()[10:])
    if not pixels:
        raise ValueError(f'{name} unchanged')
    result = dict(view=name, camera=poses[0], time=a['clock'], indices=[a['indices'], b['indices']],
                submittedChangePct=round(100*(b['indices']/a['indices']-1), 3),
                changedLumaPixelsAt10=pixels, meshCount=[a['meshCount'],b['meshCount']],
                residentBytes=[a['residentBytes'],b['residentBytes']], skinnedWalkers=b['skinnedWalkers'],
                loadedSectors=[a['network']['loaded'],b['network']['loaded']])

    if street:
        result.update(residentTiles=[a['residentTiles'], b['residentTiles']],
                      textures=[a['textures'], b['textures']],
                      nonTileMeshDelta=extra_meshes-extra_tiles,
                      exceedsTwoExtraMeshes=extra_meshes>2)
    return result


def export(root, street=False):
    out = root/'review'
    for side in ('before','after'):
        (out/side).mkdir(exist_ok=True, parents=True)
    photos = []
    for name in ('walk','portrait',*VOLUME):
        photos.append(compare(root/'before',root/'after',name,False,street))
        for side in ('before','after'):
            shutil.copyfile(root/side/(name+'.jpg'),out/side/(name+'.jpg'))
    if street:
        for key in ('commuter','resident'):
            photos.append(compare(root/'prior',root/'after',key,False,True))
            shutil.copyfile(root/'prior'/(key+'.jpg'),out/'before'/(key+'.jpg'))
            shutil.copyfile(root/'after'/(key+'.jpg'),out/'after'/(key+'.jpg'))
    left, right = root/'moveA',root/'moveB'
    frames = [compare(left,right,f'f{i:03}',True,street) for i in range(18)]
    if frames[-1]['camera']['speed'] <= frames[6]['camera']['speed'] or frames[-1]['camera']['mode']!='walk':
        raise ValueError('Expected a transition from walking to running')
    for folders, name in [([left],'before'),([right],'after'),([left,right],'split')]:
        encode(folders,out/(name+'.mp4'),count=len(frames),rate=11,labels=('VOLUME','STREET LIFE') if street else ('FILM','VOLUME'),center_pair=True,
               credit='Buceo skins adapted from MakeHuman CC0. Cesium Man and Milk Truck, Cesium 2017 CC BY 4.0.')
    example = json.loads((root/'after/roof.json').read_text())['state']
    audit = dict(renderer='Chromium WebGPU SwiftShader', hour=16, quality='ultra', weather='clear',
                 cars=example['cars'], people=example['people'], playerTriangles=example['playerTriangles'],
                 facades=example['facades'], photos=photos, frames=frames)
    (out/'audit.json').write_text(json.dumps(audit,indent=2)+'\n')
    for samples in (photos,frames):
        print(len(samples), 'frames, median index change (%)',median(f['submittedChangePct'] for f in samples))


if __name__ == '__main__':
    export(Path(sys.argv[1]), "--street" in sys.argv[2:])
