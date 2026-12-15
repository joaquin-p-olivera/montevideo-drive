import tempfile
from pathlib import Path
import unittest

import numpy as np
import rasterio
from shapely.geometry import box

import regional_facades as rf
import regional_seams
import regional_urban
from regional_world import glb_json

MODEL = {"id": "house", "parcel": "123", "heightM": 6.2}
PHOTO = {"footprint": 9, "padron": 123, "x": 0, "y": 0, "rgb": [.7, .4, .3],
         "spread": .08, "photos": 2, "brick_views": 3}


class Facades(unittest.TestCase):
    def test_trusted_photo_with_multiple_walls_and_ambiguous_matches(self):
        photos = rf.observations({"buildings": [PHOTO]}, [10, 20])
        buildings = {"house": (MODEL, box(6, 16, 14, 24))}
        match = rf.match_photos(buildings, photos)["house"]
        row = rf.describe(MODEL, match, ("concrete", [.6]*3))
        self.assertEqual((row["material"], row["appearanceSource"], row["floors"]), ("brick", "street-photo", 2))
        buildings["other"] = (MODEL, box(10, 20, 12, 22))
        self.assertEqual(rf.match_photos(buildings, photos), {})
        self.assertEqual(rf.observations({"buildings": [dict(PHOTO, photos=1)]}, [0, 0]), {})
        self.assertTrue(rf.observations(rf.read(rf.REFERENCE), [0, 0]))

    def test_estimates_and_invalid_height(self):
        tower = dict(MODEL, heightM=30)
        self.assertEqual(rf.describe(tower)["style"], "tower")
        self.assertEqual(rf.describe(MODEL)["appearanceSource"], "procedural")
        self.assertEqual(rf.describe(MODEL), rf.describe(dict(MODEL, owner="another")))
        with self.assertRaises(ValueError):
            rf.describe(dict(MODEL, heightM=float("nan")))

    def test_georeferenced_parapet_and_outside(self):
        with rasterio.io.MemoryFile() as mem, mem.open(
            driver="GTiff", height=100, width=100, count=3, dtype="uint8",
            transform=rasterio.transform.from_origin(0, 10, .1, .1), crs="EPSG:5382"
        ) as ds:
            ds.write(np.full((3, 100, 100), 120, dtype="uint8"))
            roof = rf.parapet(ds, box(1, 1, 9, 9))
            self.assertEqual(rf.describe(MODEL, roof=roof)["material"], "concrete")
            self.assertIsNone(rf.parapet(ds, box(11, 11, 15, 15)))

    def test_preview_preserves_roof_and_geometry(self):
        try:
            from regional_facade_preview import texture
        except ModuleNotFoundError as error:
            if error.name == "PIL":
                self.skipTest("Preview needs Pillow")
            raise
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "buildings.glb"
            regional_urban.write_glb(path, [{"id": "house", "color": [.7, .7, .7, 1],
                "v": [[0, 0, 0], [5, 0, 0], [0, 6, 0], [0, 6, 0], [5, 6, 0], [0, 6, -5]],
                "f": [[0, 1, 2], [3, 4, 5]]}])
            data = path.read_bytes()
            meshes = regional_seams.primitives(data)
            result = texture(data, meshes, {"house": rf.describe(MODEL)})
            doc = glb_json(result)
            roof, wall = doc["meshes"][0]["primitives"]
            self.assertEqual(roof["material"], 0)
            self.assertNotIn("TEXCOORD_0", roof["attributes"])
            self.assertIn("TEXCOORD_0", wall["attributes"])
            self.assertEqual(wall["attributes"]["POSITION"], roof["attributes"]["POSITION"])
            self.assertEqual(doc["images"][0]["mimeType"], "image/png")
            self.assertEqual(path.read_bytes(), data)
