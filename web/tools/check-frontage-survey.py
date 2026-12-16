"""Local fixtures for the gallery selector. No token or network needed."""
from pathlib import Path
from runpy import run_path

from pyproj import Transformer


select = run_path(str(Path(__file__).with_name("verdi-survey.py")))["select"]
project = Transformer.from_crs(5382, 4326, always_xy=True)


def photo(key, x=110.99, y=224.29, date=2026, angle=0, pano=False):
    gps = project.transform(580350+x, 6137950+y)
    return dict(id=key, computed_geometry={"coordinates": gps},
                computed_compass_angle=angle, captured_at=date, is_pano=pano)


# Overlapping segments at Verdi, same bin on both sides of north.
frames = [photo(2, date=2022, angle=359), photo(1), photo(1),
          photo(3, angle=180), photo(4, pano=True), photo(5, angle=None),
          photo(6, x=550), photo(7, x=116, y=217)]
for images in [frames, reversed(frames)]:
    selected = select(images, "arrascaeta")
    assert sorted(item["id"] for item in selected) == [1, 3, 7]
    assert next(item for item in selected if item["id"] == 7)["street"] == "verdi-mahoma"
assert len(select([photo(42, x=0, y=142)])) == 1
print("Frontage photos by date, bearing and closest segment OK")
for key, x, y, expected in [(8,-209,4,"verdi-oeste"),(9,-219,190,"espinosa-centro"),(10,-340,285,"ramos-oeste")]:
    frame, = select([photo(key,x,y)], "buceo-oeste")
    assert frame["street"] == expected
