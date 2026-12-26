"""Check matched game states before publishing Rivera stills and clips."""

import argparse
import json
import shutil
import subprocess
from pathlib import Path

from block_capture import crossing, solano, walk
from rivera_pairs import check, comparison, preview

RATE = 12
HOMES = [*solano(51, 6), *solano(38, -14), 5.4]
STILLS = {
    'turn': (0, None),
    'avenue': (210, None),
    'shop': (0, walk(0.5)),
    'canopy': (0, [-98, 194, -75, 192, 1.76]),
    'bins': (0, [-119, 198, -112, 199, 1.68]),
    'homes': (0, HOMES),
    'east': (0, [*solano(24, -6), *solano(30, 14), 3.6]),
    'sunset': (0, HOMES),
    'night': (0, walk(0.5)),
    'wet': (0, [-92, 189, -74, 192, 1.74]),
}
EXTRA = {
    'brick': (0, [*solano(104, -71), *solano(126, -80), 10.6]),
    'exit': (305, None),
    'access': (460, None),
}


def verify(path, count):
    info = subprocess.check_output(
        [
            'ffprobe',
            '-v',
            'error',
            '-select_streams',
            'v:0',
            '-count_frames',
            '-show_streams',
            '-of',
            'json',
            str(path),
        ]
    )
    stream = json.loads(info)['streams'][0]
    if (stream['codec_name'], stream['width'], stream['height']) != ('h264', 1280, 720):
        raise ValueError(f'{path} is not 720p H.264')
    if (
        int(stream['nb_read_frames']) != count
        or abs(float(stream['duration']) - count / RATE) > 0.001
    ):
        raise ValueError(f'{path} has a dropped frame or the wrong cadence')


def pair(root, name, tick, pose, size):
    hour = {'night': 21.5, 'sunset': 18.5}.get(name, 16)
    result = check(
        root, name, tick, hour, 'wet' if name == 'wet' else 'clear', size, pose, fitted_trees=2
    )
    state = json.loads((root / 'after' / (name + '.json')).read_text())['state']
    if state.get('fitted', {}).get('sites') != 19 or state['storefront'].get('room') != 'cafe':
        raise ValueError(f'{name} missing block or interior')
    result['fitted'] = state['fitted']
    result['storefront'] = state['storefront']
    return result


def publish(root, dest, extra):
    rows = []
    for name, (tick, pose) in (STILLS | EXTRA if extra else STILLS).items():
        rows.append(pair(root, name, tick, pose, (1920, 1080)))
        for revision in ('before', 'after'):
            (dest / revision).mkdir(exist_ok=True, parents=True)
            shutil.copyfile(root / revision / (name + '.jpg'), dest / revision / (name + '.jpg'))
    for action, count in [('walk', 36), ('drive', 40)]:
        for i in range(count):
            pose = crossing(i / 35) if action == 'walk' else None
            rows.append(
                pair(root, f'{action}{i:03}', (0 if pose else 90) + 5 * i, pose, (1280, 720))
            )
        folder = dest / action
        folder.mkdir(exist_ok=True)
        for revision in ('before', 'after'):
            clip = folder / (revision + '.mp4')
            subprocess.run(
                [
                    'ffmpeg',
                    '-y',
                    '-loglevel',
                    'error',
                    '-framerate',
                    str(RATE),
                    '-i',
                    str(root / revision / (action + '%03d.jpg')),
                    '-frames:v',
                    str(count),
                    '-vf',
                    'scale=in_range=full:out_range=tv',
                    '-color_range',
                    'tv',
                    '-c:v',
                    'libx264',
                    '-crf',
                    '20',
                    '-threads',
                    '2',
                    '-pix_fmt',
                    'yuv420p',
                    '-movflags',
                    '+faststart',
                    str(clip),
                ],
                check=True,
            )
            verify(clip, count)
        comparison(folder)
        verify(folder / 'compare.mp4', 3 * count)
        preview(folder, RATE, count)
    (dest / 'frames.json').write_text(json.dumps(rows, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--elevations', action='store_true')
    args = parser.parse_args()
    publish(args.root, args.dest, args.elevations)
