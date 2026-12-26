"""Compare the original PR recordings with the corrected take at normal speed."""

import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[3]
out = root / "docs/art/characters/live"
before = "d5de5d6e88e8c7d975affc8380a8cea483334cd1"
with tempfile.TemporaryDirectory() as tmp:
    for key in ("horn", "traffic"):
        original = Path(tmp) / f"{key}.mp4"
        movie = out / original.name
        with original.open("wb") as dst:
            subprocess.run(
                ["git", "show", f"{before}:{movie.relative_to(root)}"],
                cwd=root,
                stdout=dst,
                check=True,
            )
        graph = (
            "[0:v]fps=20,scale=512:288[old];[1:v]scale=512:288[new];"
            "[old][new]hstack=inputs=2,pad=1024:324:0:36:color=0x10222e,"
            "drawtext=text='Anterior · 12 fps':fontsize=17:fontcolor=white:x=18:y=9,"
            "drawtext=text='Corrección · 20 fps':fontsize=17:fontcolor=0x95e0cf:x=530:y=9"
        )
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-i",
                str(original),
                "-i",
                str(movie),
                "-filter_complex",
                graph,
                "-an",
                "-c:v",
                "libx264",
                "-crf",
                "18",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(out / f"{key}-compare.mp4"),
            ],
            check=True,
        )
