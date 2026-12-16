from pathlib import Path
import tempfile
import unittest

import numpy as np

from check_details import check
from regional_pbr_context import resolve
import regional_pbr_details as details
from regional_world import digest, encoded
from test_pbr import p, wall, INFO, sample
from world_grid import tile_bounds


def seal(doc):
    doc["revision"] = digest(encoded({k:v for k,v in doc.items() if k != "revision"}))
    return doc


def fixture():
    w = wall()
    m = p.module(w, (np.array([0.,0.]), np.array([6.,0.]), [0,-1]), [0,0,0], 12, INFO, True)
    bounds = tile_bounds(0,0)
    tile = {"walls":[m], "id":"x0_y0", "bounds":bounds, "origin":[*bounds[:2],0]}
    common = {"crs":"EPSG:5382", "schemaVersion":1, "worldRevision":"world", "observationRevision":"obs"}
    lab = seal({**common, "kind":"regional-facade-lab", "tiles":[tile]})
    context = seal({**common, "kind":"regional-facade-context", "wallSet":digest(encoded([w["wallId"]])),
                    "hints":{"owner":{"commercePermit":True, "access":{"wallId":w["wallId"],
                                                                       "alongM":4.6, "distanceM":.8}}}})
    return lab, context


class Details(unittest.TestCase):
    def test_ambiguous_access(self):
        w = wall()
        another = dict(w, wallId="other", endpoints=[[6,0],[6,8]])
        point = {"properties":{"padron":8}, "geometry":{"type":"Point", "coordinates":[6,0]}}
        for xy in ([6,0], [4,-4]):
            point["geometry"]["coordinates"] = xy
            self.assertFalse(resolve([w,another], {"owner":"8"}, [point], []))
        point["geometry"]["coordinates"] = [4,1]
        permit = {"properties":{"padron":8, "dsc_destino":"Vivienda,Comercio"}}
        self.assertFalse(resolve([w], {"owner":"8", "other":"8"}, [point], [permit]))
        row = resolve([w], {"owner":"8"}, [point], [permit])["owner"]
        self.assertTrue(row["commercePermit"])
        self.assertEqual(row["access"], {"wallId":w["wallId"], "distanceM":1., "alongM":4.})

    def test_access_layout(self):
        lab, context = fixture()
        tiles, counts = details.prepare(lab, context)
        self.assertEqual(counts["municipalEntries"], 1)
        self.assertEqual(counts["commercialModules"], 1)
        item = tiles[0]["walls"][0]
        self.assertEqual(item["architecture"]["profile"], "neutral")
        self.assertEqual(item["architecture"]["cutLocal"], [[0,12,0],[6,12,0],[6,18,0],[0,18,0]])
        door, = [x for x in item["openings"] if x["kind"] == "door"]
        self.assertAlmostEqual(door["rectM"][0]+.52, 4.6)
        self.assertEqual(door["placement"], "municipal-access")
        self.assertEqual((tiles, counts), details.prepare(lab, context))

    def test_protect_observations(self):
        lab, context = fixture()
        items = lab["tiles"][0]["walls"][0]["openings"]
        items[1] = sample("window", [4.,.9,1.1,1.4])
        tiles, counts = details.prepare(seal(lab), context)
        self.assertEqual(tiles[0]["walls"][0]["openings"][1], items[1])
        self.assertNotIn("municipalEntries", counts)
        self.assertEqual(counts["commercialModules"], 0)

    def test_reject_stale_data(self):
        lab, context = fixture()
        for key in ("observationRevision", "worldRevision", "wallSet"):
            with self.assertRaises(ValueError):
                details.prepare(lab, seal({**context, key:"other"}))
        context["hints"] = {}
        with self.assertRaises(ValueError):
            details.prepare(lab, context)
        lab["tiles"][0]["id"] = "../escape"
        with self.assertRaises(ValueError):
            details.prepare(seal(lab), seal(context))

    def test_no_commercial_guess(self):
        lab, context = fixture()
        tiles, counts = details.prepare(lab, seal({**context,"hints":{}}))
        self.assertEqual(counts["commercialModules"], 0)
        self.assertEqual(counts["grille"], 1)

    def test_reproducible_lods(self):
        lab, context = fixture()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tile = lab["tiles"][0]
            lab["tiles"] = [p.export_tile(root, tile, tile["walls"])]
            (root/"facades.json").write_bytes(encoded(seal(lab)))
            a = details.build(lab, context, root/"a")
            b = details.build(lab, context, root/"b")
            self.assertEqual(a, b)
            check(root, root/"a")
            with self.assertRaises(ValueError):
                details.build(lab, context, root/"b")
