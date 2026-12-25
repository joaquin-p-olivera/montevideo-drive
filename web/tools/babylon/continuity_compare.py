"""Audit matched inputs and encode two full camera tracks and a fixed split."""
import argparse
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from block_review import check_pair, encode
from continuity_review import tracks


def compare(root, output):
    output.mkdir(exist_ok=True, parents=True)
    results = {}
    for mode in ['stills', 'motion']:
        motion = mode == 'motion'
        folders = [root / (prefix + mode) for prefix in ('b-', 'a-')]
        results[mode] = []
        for sample, start in tracks(motion):
            name = sample[0]
            row = check_pair(*folders, sample, motion, district=True, start=start,
                             profiles=('volume', 'volume'), compare_residency=True)
            # The new reveal distance changes the requested sectors. Both
            # streams must still be complete and point at the same city.
            row.pop('network')
            states = [json.loads((path / (name + '.json')).read_text())['state'] for path in folders]
            for side, state, folder in zip(('before', 'after'), states, folders):
                if not state['volume'] or not state['districtReady'] or not all(state['film'].values()):
                    raise ValueError(f'{name}: missing Volume assets or effects')
                for key in ['network', 'activeTiles', 'nearbyBodies', 'districtSedans', 'districtVans']:
                    row[side][key] = state[key]
                if not motion:
                    (output / side).mkdir(exist_ok=True)
                    image = name + '.jpg'
                    shutil.copyfile(folder / image, output / side / image)
            after = states[1]
            if after['sunMaps'] != 2 or not after['facades']['layeredBays']:
                raise ValueError(f'{name}: missing cascades or layered windows')
            row['after']['sunMaps'] = after['sunMaps']
            row['after']['sunMapSize'] = after['sunMapSize']
            results[mode].append(row)
    results['facades'] = after['facades']
    (output / 'audit.json').write_text(json.dumps(results, indent=2) + '\n')
    credit = ('Mapillary 948623405680440 and 815500779350938 adaptations (CC BY-SA 4.0). '
              'Cesium models (CC BY 4.0). See docs/buceo/rivera-trial/continuity for credits.')
    with TemporaryDirectory(dir=root) as temp:
        inputs = []
        for folder in folders:
            side = Path(temp) / folder.name
            side.mkdir()
            for i, row in enumerate(results['motion']):
                (side / f'f{i:03}.jpg').symlink_to((folder / (row['name'] + '.jpg')).resolve())
            inputs.append(side)
        for sources, name in [([inputs[0]], 'before'), ([inputs[1]], 'after'), (inputs, 'split')]:
            encode(sources, output / (name + '.mp4'), count=len(results['motion']), rate=4,
                   labels=('Before', 'After'), credit=credit, crf=25)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(output / 'split.mp4'),
                    '-filter_complex', 'scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];'
                    '[b][p]paletteuse=dither=bayer:bayer_scale=3', '-loop', '0',
                    str(output / 'drive.gif')], check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    compare(args.root, args.output)
