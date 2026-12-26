"""Local read-only inventory. Preserve source arrays and their original indices."""

import ast
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]


def main():
    config = ast.parse((ROOT / "pipeline/config.py").read_text())
    xmin, ymin, xmax, ymax = next(
        ast.literal_eval(n.value)
        for n in config.body
        if isinstance(n, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "BBOX" for t in n.targets)
    )
    cx, cy = json.loads((ROOT / "pipeline/reference/rivera/rivera.json").read_text())[
        "audit"
    ]["center"]
    x, y = round(cx - (xmin + xmax) / 2, 3), round(cy - (ymin + ymax) / 2, 3)
    data = json.loads((ROOT / "web/public/assets/props.json").read_text())

    def inside(a, b):
        return abs(a - x) <= 150 and abs(b - y) <= 150

    result = {
        "center": [x, y],
        "side": 300,
        "lamps": {i: r for i, r in enumerate(data["lamps"]) if inside(*r[:2])},
    }
    # DE, M-412-DE. The municipal layer identifies the light source, not the pole.
    legacy = {
        (-233.54, 106.14): "sodium-250W",
        (-198.28, 128.73): "sodium-250W",
        (3.08, 251.37): "sodium-250W",
        (-114.16, 79.58): "mercury-125W",
    }
    result["source"] = {
        i: legacy.get(tuple(r[:2]), "LED") for i, r in result["lamps"].items()
    }
    assert (
        list(result["source"].values()).count("LED") == 54
        and len(result["lamps"]) == 58
    )
    (ROOT / "docs/art/technical/rivera/lamps/inventory.json").write_text(
        json.dumps(result, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
