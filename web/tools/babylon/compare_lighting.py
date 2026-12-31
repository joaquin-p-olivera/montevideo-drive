"""Check the lighting review against matching Play samples and encode native 720p passes."""

import argparse
import json
import math
import shutil
import statistics
import subprocess
from pathlib import Path

from PIL import Image

STILLS = {
    'noon': (12, 'clear'),
    'sunset': (18.5, 'clear'),
    'night': (22, 'clear'),
    'cloudy': (16, 'cloudy'),
    'wet': (16, 'wet'),
    'walk': (12, 'clear'),
    'drive': (18.5, 'clear'),
}
ROUTES = ('walk', 'drive')
SAMPLES = 20


def luma(image, x0, y0, x1, y1):
    # F0-119 uses half-open 1280 x 720 boxes. Round scaled edges to
    # the closest native pixel without resampling the 1080p capture.
    region = image.crop(tuple(round(v * 1.5) for v in (x0, y0, x1, y1)))
    pixels = region.get_flattened_data() if hasattr(region, "get_flattened_data") else region.getdata()
    return statistics.median(0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in pixels)


def sample(folder, name, width):
    data = json.loads((folder / (name + '.json')).read_text())
    state = data['state']
    observer = data['observer']
    network = state['network']
    size = (width, width * 9 // 16)
    if (state['width'], state['height']) != size or not all(
        state[k] for k in ('webgpu', 'playDetails', 'motionAA', 'districtReady')
    ) or network['errors'] or network['pending']:
        raise ValueError(f'Incomplete Play pass at {folder}/{name}')
    if (data['hour'], data['weather']) != STILLS[name.rstrip('0123456789')]:
        raise ValueError(f'Unexpected lighting preset at {folder}/{name}')
    if observer['mode'] != ('walk' if name.startswith('walk') else 'drive'):
        raise ValueError(f'Unexpected player mode at {folder}/{name}')
    with Image.open(folder / (name + '.jpg')) as image:
        if image.size != size:
            raise ValueError(f'Invalid capture size at {folder}/{name}')
        values = None
        if name in STILLS and name not in ROUTES:
            line = luma(image, 350, 382, 420, 384)
            road = luma(image, 350, 386, 420, 393)
            glass = luma(image, 615, 431, 662, 441)
            values = [round(v, 1) for v in (line, road, line - road, glass)]
    pose = [observer[k] for k in ('x', 'y', 'z', 'heading', 'speed')]
    return (data['hour'], data['weather'], observer['mode'], state['clock'], pose), values


def check_video(path, samples=SAMPLES, hold=4):
    info = subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-of', 'json',
        '-show_entries', 'stream=width,height,avg_frame_rate,nb_frames', str(path)
    ])
    stream = json.loads(info)['streams'][0]
    # The half-speed split lasts as long as both normal passes together.
    if (stream['width'], stream['height'], stream['avg_frame_rate']) != (1280, 720, '30/1') or (
        int(stream['nb_frames']) != 4 * hold * samples
    ):
        raise ValueError(f'Unexpected comparison format at {path}: {stream}')


def film(before, after, route, target, replay=False, *, samples=SAMPLES, hold=4, crf=None):
    args = ['ffmpeg', '-y', '-loglevel', 'error', '-filter_complex_threads', '1']
    filters = []
    for i, (folder, title) in enumerate([(before, 'Before'), (after, 'After')]):
        if replay and i == 0:
            # Reuse the full-frame candidate segment of the published comparison.
            clip = folder / (route + '.mp4')
            check_video(clip, samples, hold)
            args.extend(['-threads', '2', '-i', str(clip)])
            source = f'trim=start_frame={hold * samples}:end_frame={2 * hold * samples},setpts=PTS-STARTPTS,fps=30'
        else:
            args.extend(['-framerate', f'30/{hold}', '-i', str(folder / (route + '%03d.jpg'))])
            source = f'trim=end_frame={samples},fps=30'
        box = 'drawbox=x=12:y=12:w=120:h=46:color=black:t=fill,' if replay else ''
        filters.append(
            f'[{i}:v]{source},format=yuv420p,{box}split=2[full{i}][detail{i}];'
            f"[full{i}]drawtext=text='{title}':x=24:y=24:fontsize=24:fontcolor=white:"
            f"box=1:boxcolor=black@0.72:boxborderw=10[pass{i}];"
            f"[detail{i}]crop=640:720:320:0,drawtext=text='{title}  /  0.5x':x=24:y=24:fontsize=22:"
            f"fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=10[crop{i}]"
        )
    filters.append('[crop0][crop1]hstack=inputs=2,setpts=2*PTS,fps=30[splitview]')
    filters.append('[pass0][pass1][splitview]concat=n=3:v=1:a=0[out]')
    subprocess.run(args + [
        '-filter_complex', ';'.join(filters), '-map', '[out]', '-an', '-c:v', 'libx264',
        '-threads', '2', '-crf', str(crf) if crf is not None else ('23' if replay else '18'), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(target)
    ], check=True)
    check_video(target, samples, hold)


def preview(video, *, samples=SAMPLES, hold=4):
    # Embed the split replay in the PR for clients that cannot play a linked MP4.
    start = 2 * samples * hold / 30
    subprocess.run([
        'ffmpeg', '-y', '-loglevel', 'error', '-threads', '2', '-ss', str(start), '-i', str(video),
        '-vf', f'fps=15/{hold},scale=768:432:flags=lanczos', '-an', '-c:v', 'libwebp_anim',
        '-quality', '78', '-loop', '0', str(video.with_suffix('.webp'))
    ], check=True)


def compare(before, after, target, replay=False):
    previous = json.loads((before / 'capture.json').read_text()) if replay else {}
    report = {}
    names = [*STILLS, *(f'{route}{i:03}' for route in ROUTES for i in range(SAMPLES))]
    for name in names:
        width = 1920 if name in STILLS else 1280
        if replay:
            ref = previous[name]
            first = (ref['hour'], ref['weather'], ref['mode'], ref['seconds'], ref['pose'])
            a = ref.get('after')
        else:
            first, a = sample(before, name, width)
        second, b = sample(after, name, width)
        if first[:3] != second[:3] or not math.isclose(first[3], second[3], abs_tol=5.1e-5 if replay else 1e-6) or any(
            not math.isclose(x, y, abs_tol=1e-4) for x, y in zip(first[4], second[4])
        ):
            raise ValueError(f'Input mismatch for {name}: {first} vs {second}')
        report[name] = dict(hour=first[0], weather=first[1], mode=first[2], seconds=round(first[3], 4),
                            pose=[round(p, 5) for p in first[4]])
        if a:
            report[name].update(before=a, after=b)
    for route in ROUTES:
        distance = math.dist(report[route+'000']['pose'][:2], report[f'{route}{SAMPLES - 1:03}']['pose'][:2])
        if distance < (2 if route == 'walk' else 10):
            raise ValueError(f'Insufficient {route} travel: {distance}')
    for folder, label in [(before, 'before'), (after, 'after')]:
        if replay and label == 'before':
            continue
        out = target / label
        out.mkdir(parents=True, exist_ok=True)
        for name in STILLS:
            shutil.copyfile(folder / (name + '.jpg'), out / (name + '.jpg'))
    for route in ROUTES:
        video = target / (route + '.mp4')
        film(before, after, route, video, replay)
        preview(video)
    (target / 'capture.json').write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('before', 'after', 'target'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--replay', action='store_true', help='Compare against a published candidate pass')
    compare(**vars(parser.parse_args()))
