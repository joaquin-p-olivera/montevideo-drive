"""Record accelerated clock and weather changes without resetting the GT during a take."""

import argparse
import json
import math
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageStat
from solano_capture import capture

# Hold more samples around the shop and lamp thresholds. Each entry is a real
# menu time in minutes and advances the simulation by four 30 Hz steps.
FORWARD = [720, 840, 960, 1020, 1050, 1080, 1110, 1125, 1140, 1155, 1170, 1185, 1200, 1230, 1260, 1320]
CLOCK = FORWARD + FORWARD[-2::-1]
WEATHER = ['clear'] * 3 + ['cloudy'] * 5 + ['clear'] * 4
RAMBLA = dict(x=130, y=-25.5, heading=0.547)
FPS = 4


def record(folder):
    def review(page, resize, snap, set_hour):
        rows = []

        def save(name, state, pose=None):
            network = state['network']
            if network['pending'] and pose is None:
                state = page.evaluate('study.settle()')
                network = state['network']
            if (state['width'], state['height']) != (1280, 720) or state['level'] != 1 or (
                not state['webgpu'] or not state['playDetails'] or not state['districtReady']
                or state.get('showcase') or network['errors'] or network['pending']
            ):
                raise RuntimeError((name, state))
            path = folder / (name + '.jpg')
            page.screenshot(path=path, quality=94)
            with Image.open(path) as image:
                stats = ImageStat.Stat(image.convert('L'))
                if image.size != (1280, 720) or stats.stddev[0] < 10:
                    raise ValueError(path)
            minute, weather = page.evaluate("""() => [
                +document.getElementById('hour').value, document.getElementById('weather').value
            ]""")
            car = page.evaluate('study.observer()')
            row = dict(frame=name, minute=minute, weather=weather, seconds=round(state['clock'], 4),
                       x=round(car['x'], 4), y=round(car['y'], 4), luma=round(stats.mean[0], 2))
            if pose:
                row['camera'] = pose
            rows.append(row)
            (folder / 'timeline.json').write_text(json.dumps(rows, indent=2) + '\n')
            print(*row.values(), flush=True)

        def take(name, controls, lead):
            resize(480)
            set_hour(12)
            page.keyboard.press('r')
            page.evaluate('study.settle()')
            resize(1280)
            page.keyboard.down('w')
            start = len(rows)
            try:
                for i, (minute, weather) in enumerate(controls):
                    # The native controls already draw. Do not reset exposure or
                    # run extra warm-up frames after a change.
                    state = page.evaluate("""([steps, minute, weather]) => {
                        for (let i = 0; i < steps; i++) study.tick(1 / 30);
                        const hour = document.getElementById('hour');
                        const sky = document.getElementById('weather');
                        if (sky.value !== weather) {
                            sky.value = weather;
                            sky.dispatchEvent(new Event('change'));
                        } else if (+hour.value !== minute) {
                            hour.value = minute;
                            hour.dispatchEvent(new Event('input'));
                        } else {
                            return study.settle();
                        }
                        return study.stats();
                    }""", [4 if i else lead, minute, weather])
                    save(f'{name}{i:03}', state)
                    if (rows[-1]['minute'], rows[-1]['weather']) != (minute, weather):
                        raise ValueError(rows[-1])
            finally:
                page.keyboard.up('w')
            a, b = rows[start], rows[-1]
            if math.dist((a['x'], a['y']), (b['x'], b['y'])) < 10:
                raise ValueError(f'Insufficient travel in {name}')
            for a, b in zip(rows[start:], rows[start+1:]):
                if abs(b['seconds'] - a['seconds'] - 4 / 30) > 0.00011:
                    raise ValueError(f'Unexpected time step in {name}')

        set_hour(12)
        resize(1280)
        save('high', page.evaluate('study.settle()'))
        take('clock', [(m, 'clear') for m in CLOCK], 0)
        take('weather', [(720, w) for w in WEATHER], 55)

        # Move the review camera across the near Rivera signal with fixed sun.
        page.keyboard.press('r')
        for i in range(6):
            pose = [-110.3, 188.1 + 0.22 * i, 19.4, -106.9, 189.9, 14.8]
            save(f'pole{i:03}', page.evaluate('pose => study.view(pose)', pose), pose)

        resize(480)
        set_hour(16)
        page.evaluate('p => study.frame(-1, 0, 1, p)', RAMBLA)
        page.evaluate('study.keyframe(0)')
        resize(1280)
        save('rambla', page.evaluate('study.settle()'))
        if math.dist((rows[-1]['x'], rows[-1]['y']), (RAMBLA['x'], RAMBLA['y'])) > 0.05:
            raise ValueError('Rambla pose mismatch')

    capture(folder, None, 'play', review, play=True, fixed_exposure=False, quality='high')


def encode(folder, target):
    rows = json.loads((folder / 'timeline.json').read_text())
    target.mkdir(exist_ok=True, parents=True)
    for name in ('high', 'rambla'):
        shutil.copyfile(folder / (name + '.jpg'), target / (name + '.jpg'))
    for name, count in [('clock', len(CLOCK)), ('weather', len(WEATHER)), ('pole', 6)]:
        frames = [r for r in rows if r['frame'].startswith(name)]
        if [r['frame'] for r in frames] != [f'{name}{i:03}' for i in range(count)]:
            raise ValueError(f'Incomplete {name} take')
        filters = []
        for i, frame in enumerate(frames):
            h, m = divmod(frame['minute'], 60)
            label = f"{h:02}h{m:02}   {frame['weather'].upper()}   /   {i / FPS:.2f} s"
            filters.append(
                f"drawtext=text='{label}':enable='eq(n,{i})':x=24:y=24:fontcolor=white:fontsize=21:"
                "box=1:boxcolor=black@0.74:boxborderw=9"
            )
        video = target / (name + '.mp4')
        subprocess.run([
            'ffmpeg', '-v', 'error', '-y', '-threads', '2', '-framerate', str(FPS), '-i',
            str(folder / (name + '%03d.jpg')), '-vf', ','.join(filters), '-frames:v', str(count),
            '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-threads', '2', '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart', str(video)
        ], check=True)
    shutil.copyfile(folder / 'timeline.json', target / 'timeline.json')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--encode', type=Path, help='Encode an existing capture into this directory')
    args = parser.parse_args()
    if args.encode:
        encode(args.folder, args.encode)
    else:
        record(args.folder)
