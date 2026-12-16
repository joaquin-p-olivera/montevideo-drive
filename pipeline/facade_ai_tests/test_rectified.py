from collections import Counter
from datetime import date
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree

from regional_facade_ai_benchmark import annotations, compare
import regional_facade_ai_rectified as rect
from regional_world import digest, encoded


def view(key, x):
    return {"id": key, "date": date(2025, 1, 1), "xy": [x, 0],
            "mask": np.ones((96, 120), bool), "rgb": np.zeros((96, 120, 3), np.uint8)}


class RectifiedTests(unittest.TestCase):
    def test_rgb_and_orientation(self):
        image = np.arange(27, dtype=np.uint8).reshape((3, 3, 3))
        uv = np.array([[[.5, .5], [1., .5]], [[1.5, 2.5], [5., 4.]]])
        rgb, mask = rect.rectify_rgb(image, (uv, np.array([[True, True], [True, False]])))
        self.assertFalse(mask[0, 1])
        np.testing.assert_array_equal(rgb[0], [[21, 22, 23], [127]*3])
        np.testing.assert_array_equal(rgb[1], [[0, 1, 2], [2, 3, 4]])

    def test_visible_area_and_position(self):
        a, b, c = view("a", 0), view("b", 1), view("c", 5)
        self.assertFalse(rect.choose_views([a, b]))
        a["mask"][:, 60:] = False
        c["mask"][:, :60] = False
        self.assertFalse(rect.choose_views([a, c]))
        self.assertEqual([v["id"] for v in rect.choose_views([c, a, b])], ["b", "c"])
        c["mask"][:] = True
        self.assertEqual([v["id"] for v in rect.choose_views([a, c, b])], ["b", "c", "a"])

    def test_atlas_bounds_and_duplicates(self):
        a, b = view("a", 0), view("b", 2)
        with self.assertRaises(ValueError):
            rect.pack([("same", a), ("same", b)])
        _, origins = rect.pack([("a", a), ("b", b)])
        x, y = origins[1]
        hit = ("window", .71, (x+24, y+24, x+48, y+72))
        seam = ("window", .75, (x-8, y+24, x+16, y+72))
        self.assertEqual(rect.unpack(a, origins[0], [hit, seam]), [])
        hits = rect.unpack(b, origins[1], [hit, hit, seam])
        self.assertEqual([h["rectM"] for h in hits], [[1., 1., 1., 2.]])
        b["mask"][24:50, :] = False
        self.assertFalse(rect.unpack(b, origins[1], [hit]))

    def test_supplement_inventory(self):
        lab = {"tiles": [{"id": "x0_y0", "walls": [1], "bounds": [0, 0, 256, 256]}]}
        walls = {"a": {"endpoints": [[12, 12], [6, 12]], "reverseAlong": True}}
        inventory = {k: {"id": k, "captured_at": 123, "computed_compass_angle": 0}
                     for k in ("1", "2")}
        stats = Counter()
        with patch.object(rect.m, "inventory", return_value=(inventory, True)), \
                patch.object(rect.m, "location", return_value=(9, 1)), \
                patch.object(rect.m.world_grid, "tile_at", return_value=(0, 0)):
            self.assertEqual(rect.supplement(lab, walls, STRtree([]), {"1"}, "", stats), ["2"])
        self.assertEqual(stats, {"supplementalRequested": 1, "saturatedInventories": 1})

    def test_rectified_survey(self):
        lab = {"worldRevision": "w", "revision": "r", "tiles": [{"id": "one", "walls": [{"wallId": "w"}]}]}
        stream = [(str(i), SimpleNamespace(c=np.array([i*3., 0., 0.])), np.zeros((1, 1, 3), np.uint8),
                   {"w": date.today()}, {"w": {}}, None) for i in range(2)]
        projection = np.zeros((96, 120, 2)), np.ones((96, 120), bool)
        def detect(image):
            return [("window", .65, (36, 36, 60, 84))]
        with patch.object(rect, "frames", return_value=stream), patch.object(rect, "projection", return_value=projection):
            result = rect.measure(None, lab, {"revision": "o"}, "", detect)
        self.assertEqual(result.pop("revision"), digest(encoded(result)))
        self.assertEqual(result["stats"]["inferences"], 2)
        self.assertEqual(result["stats"]["wallsWithSharedArea"], 1)
        self.assertEqual(result["candidates"]["w"][0]["rectM"], [1., 1., 1., 2.])

    def test_cmp_axes_and_one_to_one(self):
        xml = (b"<object><points><x>0.25</x><x>1</x><y>0.1</y><y>0.5</y></points>"
               b"<labelname>door</labelname></object>")
        truth = annotations(xml, 200, 80)
        self.assertEqual(truth["door"], [(20, 20, 80, 60)])
        box = ("door", .8, [20, 20, 100, 80])
        counts = compare(truth, [box, box, ("window", .6, box[2])])
        self.assertEqual(counts["door"], {"tp": 1, "fp": 1, "fn": 0})
        self.assertEqual(counts["window"]["fp"], 1)
        self.assertEqual(compare(truth, [])["door"]["fn"], 1)

    def test_local_labels_and_transform(self):
        from regional_facade_ai_local import REFERENCE, homography, project, score
        from regional_world import read
        samples = read(REFERENCE)
        self.assertEqual(len(samples), 5)
        totals = Counter()
        for sample in samples:
            matrix = homography(sample["size"], sample["corners"])
            w, h = sample["size"]
            corners = project(matrix, [(0, 0), (w, 0), (w, h), (0, h)])
            np.testing.assert_allclose(corners, sample["corners"], atol=1e-6)
            known = [(k, 1., box) for k, boxes in sample["boxes"].items() for box in boxes]
            for kind, row in score(sample, known, False).items():
                self.assertEqual(row["fp"] + row["fn"], 0)
                totals[kind] += row["tp"]
        self.assertEqual(totals, {"window": 20, "door": 5, "condenser": 3, "balcony": 3})
        sample = {"size": [50, 50], "corners": [[0, 0], [100, 0], [100, 100], [0, 100]],
                  "boxes": {"window": [[20, 40, 60, 80]]}}
        counts = score(sample, [("window", .7, [10, 20, 30, 40])], True)
        self.assertEqual(counts["window"], {"tp": 1, "fp": 0, "fn": 0})

    def test_local_input_hash(self):
        from io import BytesIO
        from PIL import Image
        from regional_facade_ai_local import load_photo
        image = BytesIO()
        Image.new("RGB", (20, 30)).save(image, "JPEG")
        data = image.getvalue()
        sample = {"thumbnail": "https://upload.wikimedia.org/wikipedia/commons/thumb/example.jpg",
                  "sha256": "unavailable", "alternateSha256": digest(data)}
        with patch("regional_facade_ai_local.urlopen", return_value=BytesIO(data)):
            photo, checksum = load_photo(sample)
            self.assertEqual((photo.size, checksum), ((20, 30), digest(data)))
        with patch("regional_facade_ai_local.urlopen", return_value=BytesIO(b"unexpected")):
            with self.assertRaisesRegex(ValueError, "Changed thumbnail"):
                load_photo(sample)
