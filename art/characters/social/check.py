"""Count decoded video frames, including the whole thirty-second take."""
import json
import subprocess
from pathlib import Path

out = Path(__file__).resolve().parents[3] / "docs/art/characters/social"
for shot, seconds in (("talk", 10), ("mate", 14), ("group", 30)):
    streams = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-count_frames", "-show_streams", "-of", "json",
        str(out / f"{shot}.mp4"),
    ]))["streams"]
    video, = streams
    assert (video["codec_name"], video["width"], video["height"]) == ("h264", 800, 450)
    assert float(video["duration"]) == seconds
    assert int(video["nb_read_frames"]) == seconds * 20
    print(shot, seconds, video["nb_read_frames"])
