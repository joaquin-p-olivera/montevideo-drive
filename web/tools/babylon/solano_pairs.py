"""Check paired WebGPU renders, then encode each 720p sample exactly once."""

import argparse
import json
from pathlib import Path
import shutil
import subprocess

from rivera_pairs import check, comparison, preview
from solano_capture import threshold, walk


def paired(root, name, tick, camera=None, width=1280, hour=16, candidate='after'):
    record = check(root, name, tick, hour, 'clear', (width, width * 9 // 16), camera, candidate)
    a, b = [
        json.loads((root / version / (name + '.json')).read_text())['state']
        for version in ('before', candidate)
    ]
    if camera and a['pose'] != b['pose']:
        raise ValueError(f'{name}: mismatched eye elevation')
    store = b['storefront']
    if a.get('storefront') or store['tenant'] != ('books' if candidate == 'books' else 'coffee'):
        raise ValueError(f'{name}: wrong tenant or control')
    mirror = (b.get('shopReflection') or {}).get('storefront', False)
    if camera and (not mirror or store['tier'] != 0):
        raise ValueError(f'{name}: inactive window or unexpected tier')
    if hour == 21.5 and store['lamps'] < 0.95:
        raise ValueError('Missing night lighting')
    return dict(record, mirror=mirror, store=store, clock=b['clock'])


def inspect_clip(path, count):
    info = subprocess.check_output(
        [
            'ffprobe',
            '-v',
            'error',
            '-select_streams',
            'v:0',
            '-count_frames',
            '-show_entries',
            'stream=codec_name,width,height,r_frame_rate,nb_read_frames,duration',
            '-of',
            'json',
            str(path),
        ]
    )
    video = json.loads(info)['streams'][0]
    if (video['codec_name'], video['width'], video['height'], video['r_frame_rate']) != (
        'h264',
        1280,
        720,
        '30/1',
    ):
        raise ValueError(f'{path}: expected H.264 720p30')
    if int(video['nb_read_frames']) != count or abs(float(video['duration']) - count / 30) > 0.001:
        raise ValueError(f'{path}: missing frames')


def movie(root, dest, shot):
    driving = shot == 'drive'
    count = 60 if driving else 90
    path = dest / shot
    path.mkdir(parents=True, exist_ok=True)
    frames = [
        paired(
            root,
            f'{shot}{i:03}',
            (104 if driving else 0) + i * 2,
            None if driving else walk(i / (count - 1)),
        )
        for i in range(count)
    ]
    for version in ('before', 'after'):
        if len({f['sha256'][version] for f in frames}) != count:
            raise ValueError(f'{shot}: repeated {version} image')
        file = path / (version + '.mp4')
        subprocess.run(
            [
                'ffmpeg',
                '-v',
                'error',
                '-y',
                '-framerate',
                '30',
                '-i',
                str(root / version / (shot + '%03d.jpg')),
                '-frames:v',
                str(count),
                '-vf',
                'scale=in_range=full:out_range=tv',
                '-color_range',
                'tv',
                '-c:v',
                'libx264',
                '-threads',
                '2',
                '-crf',
                '23',
                '-pix_fmt',
                'yuv420p',
                '-movflags',
                '+faststart',
                str(file),
            ],
            check=True,
        )
        inspect_clip(file, count)
    comparison(path)
    inspect_clip(path / 'compare.mp4', count * 3)
    preview(path, rate=10, count=count // 3)
    (path / 'audit.json').write_text(json.dumps(frames, indent=2) + '\n')


def stills(root, dest):
    frames = []
    for name, tick, position, hour in [
        ('corner', 0, None, 16),
        ('turn', 166, None, 16),
        ('gt34', 34, None, 16),
        ('gt108', 108, None, 16),
        ('gt170', 170, None, 16),
        ('approach', 0, 0, 16),
        ('front', 0, 0.5, 16),
        ('departure', 0, 1, 16),
        ('night', 0, 0.5, 21.5),
        ('threshold', 0, None, 16),
    ]:
        pose = walk(position) if position is not None else None
        if name == 'threshold':
            pose = threshold()
        candidates = ('after', 'books') if pose else ('after',)
        for version in candidates:
            frames.append(paired(root, name, tick, pose, 1920, hour, version))
        for version in ('before', *candidates):
            (dest / version).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / version / (name + '.jpg'), dest / version / (name + '.jpg'))
    (dest / 'stills.json').write_text(json.dumps(frames, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('shot', choices=['drive', 'walk', 'stills'])
    args = parser.parse_args()
    if args.shot == 'stills':
        stills(args.root, args.dest)
    else:
        movie(args.root, args.dest, args.shot)
