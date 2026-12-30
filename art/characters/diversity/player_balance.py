"""Capture paired NPC responses in two built Play directories using the same in-game controls."""
from pathlib import Path
import sys

import json
import subprocess
from PIL import Image, ImageDraw, ImageFont

from player_contact import FPS, LENGTH, record, events, group_keys, metrics, nearest, rows, distance

clips = {'caida': (165, 470), 'tropiezo': (165, 340)}


def capture(name, root):
    if name == 'active-group':
        # Keep the recovering walker in view until the end of the push-off.
        keys = {i: v for i, v in group_keys.items() if i not in (240, 350, 440)}
        keys.update({345: 'w a', 455: '', 465: 's d'})
        record('group', root, group=keys)
        return
    if name == 'group':
        record(name, root)
        return
    stage, clip = name.split('-')
    assert stage in ('before', 'after')
    controls = {i: keys for i, keys in events.items() if i <= 145}
    if clip == 'tropiezo':
        controls[195] = 'a'
        controls[215] = ''
    else:
        controls[205] = ''
    record(name, root, intervals={clip: clips[clip]}, solo=controls)


codec = ['-an', '-c:v', 'libx264', '-threads', '3', '-crf', '22',
         '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
ffmpeg = ['ffmpeg', '-v', 'error', '-y']
mint = '#88f1d8'
ink = '#112633'


def reactions(records):
    by_id = {}
    for r in records:
        for p in r['crowd']:
            if p.get('actor') == 'onFoot':
                times = by_id.setdefault(p['id'], {})
                onset = (r['tick'] - records[0]['tick']) / 60
                times.setdefault(p['reason'], round(onset, 3))
    return by_id


def driven(data):
    return sum(any(p.get('ragdoll') for p in r['crowd']) for r in data)


def compare(clip, dest, active):
    start, end = clips[clip]
    ticks = list(range(start, end, 5))
    runs, report = {}, {}
    for version in ('before', 'after'):
        name = f'{version}-{clip}'
        data = rows(name)
        assert [r['tick'] for r in data] == ticks
        report[version] = dict(metrics(data), nearestM=round(min(map(nearest, data)), 3),
                               responses=reactions(data)[0])
        runs[version] = data
    for key in ('x', 'y', 'speed', 'yaw'):
        assert abs(runs['before'][0]['view'][key] - runs['after'][0]['view'][key]) < 1e-5
    fall = clip == 'caida'
    expected = 'fall-forward' if fall else 'trip'
    assert expected in report['after']['responses']
    if active:
        assert expected in report['before']['responses']
        assert not driven(runs['before'])
        report['after']['activeFrames'] = driven(runs['after'])
        assert report['after']['activeFrames'] > 10
    else:
        assert 'bump' in report['before']['responses']
    heading = 'Alcance en carrera' if fall else 'Frenada antes del contacto'
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 32)
    small = ImageFont.truetype('DejaVuSans.ttf', 27)
    clock = ImageFont.truetype('DejaVuSansMono.ttf', 26)
    cmd = ffmpeg + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1920x1080',
                    '-r', str(FPS), '-i', '-'] + codec + [str(dest / (clip + '.mp4'))]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        for replay in (False, True):
            for i, tick in enumerate(ticks):
                frame = Image.new('RGB', (1920, 1080), ink)
                layers = [('before', 0, '#eeeeee', 'ANTES   /   V1'), ('after', 960, mint, 'AHORA   /   V2')]
                if active:
                    layers = [('before', 0, '#eeeeee', 'ANTES   /   #569'), ('after', 960, mint, 'RAGDOLL ACTIVO')]
                if replay:
                    label = 'RAGDOLL ACTIVO' if active else 'V2'
                    layers = [('after', 0, mint, label + '    /    REPETICIÓN    0,5×')]
                d = ImageDraw.Draw(frame, 'RGBA')
                for version, x, color, label in layers:
                    width = 1920 if replay else 960
                    row = runs[version][i]
                    with Image.open(f'{version}-{clip}{tick//5:03d}.jpg') as src:
                        assert src.size == (1920, 1080)
                        # Same crop for both panels. The player stays at x=960.
                        frame.paste(src if replay else src.crop((155, 0, 1115, 1080)), (x, 0))
                    d.rectangle((x, 0, x+width, 82), fill=(11, 28, 39, 240))
                    d.text((x+32, 41), label, font=font, fill=color, anchor='lm')
                    speed = f"Jugadora   {row['view']['speed']:.1f} m/s".replace('.', ',')
                    d.text((x+width-32, 41), speed, font=clock, fill='white', anchor='rm')
                if not replay:
                    d.rectangle((958, 0, 961, 1080), fill=ink)
                d.rectangle((0, 995, 1920, 1080), fill=(11, 28, 39, 240))
                d.text((32, 1033), heading, font=font, fill='white', anchor='lm')
                d.text((1888, 1033), 'RIVERA    /    PLAY', font=small, fill=mint, anchor='rm')
                d.rectangle((0, 1071, 1920*(i+1)/len(ticks), 1080), fill=mint)
                if not replay and tick == ((225 if active else 260) if fall else 220):
                    frame.save(dest / (clip + '.jpg'), quality=93)
                pixels = frame.tobytes()
                encoder.stdin.write(pixels)
                if replay:
                    encoder.stdin.write(pixels)
        encoder.stdin.close()
    if encoder.returncode:
        raise RuntimeError('Comparison encode failed')
    return report


def export(dest, full, active):
    dest.mkdir(parents=True, exist_ok=True)
    stats = {clip: compare(clip, dest, active) for clip in clips}
    if full:
        group = rows('group')
        assert [r['tick'] for r in group] == list(range(0, 1800, 5))
        stats['group'] = dict(metrics(group), responses=reactions(group),
                              nearestM=round(min(distance(r, p) for r in group for p in r['crowd']), 3))
        if active:
            stats['group']['activeFrames'] = driven(group)
            assert driven(group) > 10
        subprocess.run(ffmpeg + ['-framerate', str(FPS), '-i', 'group%03d.jpg', '-frames:v', str(LENGTH)]
                       + codec + [str(dest / 'rivera-30s.mp4')], check=True)
    (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')


if __name__ == '__main__':
    name, path = sys.argv[1:]
    if name in ('compare', 'pairs', 'active-compare', 'active-pairs'):
        export(Path(path), name.endswith('compare'), name.startswith('active-'))
    else:
        capture(name, Path(path))
