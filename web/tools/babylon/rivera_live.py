"""Record the browser compositor with the native Play clock, GT, HUD and weather controls."""

import argparse
import base64
import json
import math
import subprocess
import time
from pathlib import Path

from solano_capture import capture


def record(folder, native):
    def scene(page, resize, *_):
        resize(1280)
        state = page.evaluate('study.settle()')
        if (state['width'], state['height']) != (1280, 720) or not (
            state['webgpu'] and state['playDetails'] and state['districtReady']
        ) or state.get('showcase') or state['network']['errors']:
            raise RuntimeError('Expected regular WebGPU Play at 720p')
        page.locator('#start').wait_for(state='visible')
        page.screenshot()
        client = page.context.new_cdp_session(page)
        frames = []

        def save(frame):
            # Presentation timestamps, not callback arrival or simulation time.
            timestamp = frame['metadata']['timestamp']
            name = f'live{len(frames):06}.jpg'
            (folder / name).write_bytes(base64.b64decode(frame['data']))
            frames.append([timestamp, name])
            client.send('Page.screencastFrameAck', {'sessionId': frame['sessionId']})
            if len(frames) % 5 == 1:
                print(name, round(timestamp - frames[0][0], 3), flush=True)

        client.on('Page.screencastFrame', save)
        client.send('Page.startScreencast', dict(format='jpeg', quality=91, everyNthFrame=1,
                                                maxWidth=1280, maxHeight=720))
        start = time.monotonic()
        page.wait_for_timeout(250)
        page.locator('#start').click()
        page.wait_for_function('study.reviewWeather.done', timeout=3600000)
        events = page.evaluate('study.reviewWeather.events')
        page.screenshot()
        page.locator('#speed').wait_for(state='visible')
        page.wait_for_timeout(250)
        client.send('Page.stopScreencast')
        elapsed = time.monotonic() - start
        (folder / 'stream.json').write_text(json.dumps(dict(
            events=events, frames=frames, elapsed=elapsed, native=native), indent=2))
        print(len(frames), 'compositor frames in', elapsed, 'seconds', events)

    capture(
        folder, None, 'play', scene, query='&route=weather', play=True,
        fixed_exposure=False, defer_start=True, native=native,
    )


def encode(folder, target, crf):
    data = json.loads((folder / 'stream.json').read_text())
    frames, events = data['frames'], data['events']
    if [e['action'] for e in events] != ['start', 'rain', 'clear', 'end'] or any(
        e['mode'] != 'drive' for e in events
    ) or math.dist([events[0][k] for k in 'xy'], [events[-1][k] for k in 'xy']) < 3:
        raise ValueError('Incomplete GT run')
    if len(frames) < 4 or frames[-1][0] < events[2]['stamp'] / 1000:
        raise ValueError('Incomplete screencast')
    manifest = folder / 'live.ffconcat'
    lines = ['ffconcat version 1.0']
    for i, (stamp, name) in enumerate(frames):
        lines.extend([f'file {name}', 'option framerate 1000'])
        if i + 1 < len(frames):
            duration = frames[i + 1][0] - stamp
            if duration < 0:
                raise ValueError('Non-monotonic presentation timestamps')
            lines.append(f'duration {duration:.6f}')
    manifest.write_text('\n'.join(lines) + '\n')
    subprocess.run([
        'ffmpeg', '-y', '-loglevel', 'error', '-safe', '0', '-f', 'concat', '-i', str(manifest),
        '-an', '-threads', '2', '-fps_mode', 'vfr', '-c:v', 'libx264', '-bf', '0',
        '-pix_fmt', 'yuv420p', '-crf', str(crf), '-movflags', '+faststart', str(target)
    ], check=True)
    probe = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-of', 'json', '-show_entries', 'stream=width,height,duration,nb_frames',
        str(target)
    ]))['streams'][0]
    if (probe['width'], probe['height']) != (1280, 720) or abs(
        float(probe['duration']) - (frames[-1][0] - frames[0][0])
    ) > 0.05:
        raise ValueError(probe)
    print(probe)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('target', type=Path)
    parser.add_argument('--native', action='store_true', help='Use the local Chromium GPU backend')
    parser.add_argument('--encode-only', action='store_true')
    parser.add_argument('--crf', type=int, default=24)
    args = parser.parse_args()
    if not args.encode_only:
        record(args.folder, args.native)
    encode(args.folder, args.target, args.crf)
