"""Match the same 2.8 seconds of each controlled take at half speed."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[3]
MEDIA = Path("docs/art/characters/fisica-v1")
BEFORE = "379fe10a3dd5cab1a7dd852db7c59ba42f4cb33f"


def compare(site):
    inputs = []
    filters = []
    for take, name in enumerate(["roce", "frontal", "lateral"]):
        relative = MEDIA / f"{name}.mp4"
        old = site / relative.name
        with old.open("wb") as output:
            subprocess.run(["git", "show", f"{BEFORE}:{relative}"], stdout=output, cwd=ROOT, check=True)
        for side, path in enumerate([old, ROOT / relative]):
            inputs.extend(["-i", path])
            label, color = [("ANTES", "white"), ("AJUSTE ARTICULAR", "0x9decd9")][side]
            filters.append(
                f"[{take*2+side}:v]trim=start_frame=19:end_frame=75,setpts=2*(PTS-STARTPTS),"
                "fps=20,pad=736:464:0:50:0x122731,"
                f"drawtext=text='{label}     /     0.5x':fontsize=19:x=18:y=15:fontcolor={color}"
                f"[t{take}s{side}]"
            )
        filters.append(f"[t{take}s0][t{take}s1]hstack=inputs=2[pair{take}]")
    filters.append("[pair0][pair1][pair2]concat=n=3:v=1:a=0")
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(filters),
        "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        ROOT / MEDIA / "comparativa.mp4"
    ], check=True)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        compare(Path(tmp))
