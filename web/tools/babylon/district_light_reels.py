"""Encode three mobile comparison reels from matched, full-resolution game frames."""
import argparse
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat

SHOTS = {'rivera': 'Rivera & Solano López', 'verdi': 'Verdi',
         'pereyra': 'Juana Pereyra', 'roofs': 'Buceo rooftops'}
LIGHTS = {'day': 'Clear  /  16:00', 'wet': 'After rain  /  16:00', 'night': 'Clear  /  22:00'}
SIZE = (1280, 720)
FPS = 30
INK = '#101b26'
MINT = '#79ead3'
LABEL = ImageFont.truetype('DejaVuSans-Bold.ttf', 22)
BODY = ImageFont.truetype('DejaVuSans.ttf', 20)


def audit(root, condition):
    report = {}
    for name in SHOTS:
        key = f'{name}-{condition}'
        paths = [root / version / key for version in ['before', 'after']]
        left, right = [json.loads(path.with_suffix('.json').read_text()) for path in paths]
        for field in ['camera', 'hour', 'weather']:
            if left[field] != right[field]:
                raise ValueError(f'{key} mismatched {field}')
        a, b = left['state'], right['state']
        for field in ['film', 'width', 'height', 'webgpu', 'level', 'moving', 'parked',
                      'people', 'volume', 'planar', 'ssr']:
            if a[field] != b[field]:
                raise ValueError(f'{key} mismatched {field}')
        if not b['volume'] or not b['webgpu'] or b['planar'] != (condition == 'wet'):
            raise ValueError(f'{key} unexpected render settings')
        row = {field: left[field] for field in ['camera', 'hour', 'weather']}
        for label, state in [('before', a), ('after', b)]:
            network = state['network']
            if network['errors'] or network['pending'] or not network['loaded']:
                raise ValueError(f'{key} sector error')
            row[label] = {k: state[k] for k in ['meshCount', 'textures', 'triangles',
                           'residentBytes', 'activeTiles', 'nearbyBodies', 'districtSedans']}
            row[label]['loadedSectors'] = network['loaded']
        with Image.open(paths[0].with_suffix('.jpg')) as old, Image.open(paths[1].with_suffix('.jpg')) as new:
            diff = ImageChops.difference(old, new)
            if not diff.getbbox():
                raise ValueError(f'{key} identical images')
            row['meanAbsoluteChannelDifference'] = round(sum(ImageStat.Stat(diff).mean) / 3, 2)
        report[key] = row
    (root / (condition+'.json')).write_text(json.dumps(report, indent=2)+'\n')


def frames(root, condition):
    for number, (name, place) in enumerate(SHOTS.items(), 1):
        paths = [root / version / f'{name}-{condition}.jpg' for version in ['before', 'after']]
        pair = []
        for path in paths:
            with Image.open(path) as still:
                if still.size != (1920, 1080):
                    raise ValueError(path)
                pair.append(still.convert('RGB').resize(SIZE, Image.Resampling.LANCZOS))
        for frame in range(4 * FPS):
            # Hold both full frames for one second. Reveal the right-hand
            # image without interpolating camera motion or lighting.
            t = min(1, max(0, (frame - FPS) / (2 * FPS)))
            split = round(SIZE[0] * (1 - t*t*(3-2*t)))
            shot = pair[0].copy()
            if split < SIZE[0]:
                shot.paste(pair[1].crop((split, 0, *SIZE)), (split, 0))
            draw = ImageDraw.Draw(shot)
            if 0 < split < SIZE[0]:
                draw.rectangle((split-2, 0, split+1, SIZE[1]), fill=MINT)
            if split > 154:
                draw.rounded_rectangle((26, 24, 155, 66), 7, INK)
                draw.text((90, 45), 'BEFORE', font=LABEL, anchor='mm', fill='white')
            if split < 1126:
                draw.rounded_rectangle((1125, 24, 1254, 66), 7, MINT)
                draw.text((1189, 45), 'AFTER', font=LABEL, anchor='mm', fill=INK)
            draw.rectangle((0, 661, 1280, 720), fill=INK)
            draw.text((26, 691), f'0{number}   /', font=LABEL, fill=MINT, anchor='lm')
            draw.text((103, 691), place, font=LABEL, fill='white', anchor='lm')
            draw.text((1253, 691), LIGHTS[condition]+'    ·    WebGPU Ultra', font=BODY,
                      fill='white', anchor='rm')
            yield shot


def encode(root, condition):
    mp4 = root / (condition+'.mp4')
    cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgb24',
           '-video_size', '1280x720', '-framerate', str(FPS), '-i', '-', '-an',
           '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '17',
           '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(mp4)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as video:
        for shot in frames(root, condition):
            video.stdin.write(shot.tobytes())
        video.stdin.close()
        if video.wait():
            raise RuntimeError(mp4)
    metadata = subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', mp4])
    stream, = json.loads(metadata)['streams']
    if (stream['width'], stream['height'], int(stream['nb_frames'])) != (*SIZE, 16*FPS):
        raise RuntimeError('Invalid video dimensions or frame count')
    # A short inline GIF remains visible in clients without embedded MP4 support.
    preview = ('fps=6,scale=480:-1:flags=lanczos,split[a][b];'
               '[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-threads', '2', '-i', mp4,
                    '-filter_complex', preview, '-loop', '0', root / (condition+'.gif')], check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('conditions', nargs='*')
    args = parser.parse_args()
    for light in args.conditions or LIGHTS:
        audit(args.folder, light)
        encode(args.folder, light)
