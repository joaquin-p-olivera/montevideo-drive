import json
import unittest

import config
from road_directions import Lines, annotate, decide, pilot
from road_directions_sources import checked


def way(key, tag, y=0, **extra):
    return dict(id=key, name="Avenida General Rivera", points=[[0,y],[40,y]], date="2026-12-01",
                tags=dict(highway="primary", oneway=tag, **extra))


class DirectionTests(unittest.TestCase):
    def run_match(self, ways, reverse=False, **extra):
        im = dict(way(7, None), doble_via="S")
        row = dict(id=9, name="AV GRAL RIVERA", pts=[[0,0],[40,0]][::-1 if reverse else 1], **extra)
        annotate([row], Lines([im]), Lines(ways))
        return row

    def test_orientation(self):
        for tag, forward, reverse in [("yes","forward","reverse"), ("-1","reverse","forward"),
                                      ("no","both","both")]:
            for flipped, expected in enumerate((forward, reverse)):
                row = self.run_match([way(1, tag)], flipped)
                self.assertEqual(row["direction"], expected)
                self.assertEqual(row.get("previewArrow", {}).get("bearing"),
                                 {"yes":90,"-1":270,"no":None}[tag])
                self.assertEqual(row["inventory"][0]["id"], 7)

    def test_ambiguous_or_unmarked(self):
        for ways in [[way(1, None)], [way(1,"yes"), way(2,"-1",.6)], [way(3,"yes",7)],
                     [way(4,"reversible")], [way(5,"yes",junction="roundabout")],
                     [dict(way(6,"yes"), name="Otra calle")]]:
            self.assertEqual(self.run_match(ways)["direction"], "unknown")

    def test_restrictions(self):
        for k in ("motorcar", "vehicle", "access", "oneway:conditional", "motor_vehicle:forward"):
            row = self.run_match([way(1,"yes", **{k:"no"})])
            self.assertEqual(row["reason"], "restricted")
            self.assertEqual(row["osm"][0]["restrictions"][k],"no")

    def test_tied_split_and_conflict(self):
        a = dict(way(1, "yes"), points=[[0,0],[20,0]])
        b = dict(way(2, "-1"), points=[[40,0],[20,0]])
        self.assertEqual(self.run_match([a,b])["direction"], "forward")
        self.assertEqual(self.run_match([a,b], previous="reverse")["reason"], "previous-conflict")
        b["tags"]["oneway"] = "yes"
        self.assertEqual(self.run_match([a,b])["reason"], "conflict")

    def test_snapped_endpoints_only(self):
        g = [(0,1,True)]
        ways = {1:way(1,"yes")}
        for groups, snapped, expected in [([[]]+[g]*6, True,"forward"), ([[]]+[g]*6,False,"unknown"),
                                          ([g]*4+[[]]+[g]*4,True,"unknown"),
                                          ([[]]+[g]*9+[[]],True,"unknown"), ([[]]+[g]*5,True,"unknown")]:
            self.assertEqual(decide(groups, ways, snapped)[0],expected)

    def test_inventory_uniqueness(self):
        data = dict(type="FeatureCollection", crs={"properties":{"name":config.CRS}},
                    numberMatched=2, numberReturned=2,
                    features=[dict(id="duplicate",properties=dict(arco_id=i)) for i in (1,2)])
        self.assertEqual(len(checked("road_inventory", data)),2)
        data["features"][0]["properties"]["arco_id"] = 2
        with self.assertRaises(ValueError):
            checked("road_inventory", data)
        data["features"].pop()
        with self.assertRaises(ValueError):
            checked("road_inventory", data)

    def test_buceo_snapshot(self):
        network = json.loads((config.WEB_ASSETS_DIR/"props.json").read_bytes())["network"]
        rows = list(pilot(network))
        self.assertEqual(len(set(r["id"] for r in rows)),154)
        for i,r in enumerate(rows):
            flipped = dict(network[i], pts=network[i]["pts"][::-1])
            self.assertEqual(next(pilot([flipped]))["id"],r["id"])
        self.assertEqual(rows[0]["pts"][0],[580029.91,6137522.81])

    def test_reviewed_examples(self):
        snapshot = json.loads((config.REPO_ROOT/"pipeline/reference/buceo_directions.json").read_bytes())
        rows = snapshot["segments"]
        current = list(pilot(json.loads((config.WEB_ASSETS_DIR/"props.json").read_bytes())["network"]))
        self.assertEqual(snapshot["crs"], config.CRS)
        self.assertEqual(len(rows), len(current))
        for row, ref in zip(rows, current):
            for key in ("id", "pts", "networkIndex", "name"):
                self.assertEqual(row[key], ref[key])
            if row["direction"] != "unknown":
                self.assertTrue(row["osm"])
                self.assertTrue(all(x["oneway"] for x in row["osm"]))
        self.assertEqual(rows[0]["direction"], "forward")
        self.assertEqual(rows[38]["direction"], "reverse")
        self.assertEqual(rows[8]["direction"], "both")
        self.assertEqual(rows[62]["direction"], "unknown")

    def test_additions_preserve_existing_labels_and_refuse_reversal(self):
        from road_directions_patch import additions
        snapshot = json.loads((config.REPO_ROOT/"pipeline/reference/buceo_directions.json").read_bytes())
        network = json.loads((config.WEB_ASSETS_DIR/"props.json").read_bytes())["network"]
        patched = additions(network, snapshot)
        self.assertEqual(sum(r != s for r, s in zip(network, patched)), 10)
        for old, new in zip(network, patched):
            if old.get("direction"):
                self.assertEqual(old, new)
        self.assertEqual(patched[34]["direction"], "forward")
        network[34]["pts"].reverse()
        with self.assertRaises(ValueError):
            additions(network, snapshot)
