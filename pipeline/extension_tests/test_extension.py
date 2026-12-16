from copy import deepcopy
import unittest

from shapely.geometry import box
import regional_front_extension as ext
from regional_world import GRID, digest, encoded


class Extension(unittest.TestCase):
    def setUp(self):
        first = dict(id="x0_y0", index=[0, 0], bounds=[], origin=[], assets={}, metadata={},
                     buildingIds=["b"], coverage={})
        self.old = dict(revision="a"*64, tiles=[first], regions=[dict(id="seed", revision="r")])
        self.new = deepcopy(self.old)
        self.new.update(revision="b"*64)
        self.new["tiles"].append({"id": "x1_y0"})
        self.owners = {"b": (dict(owner="x0_y0", parcel="parcel"), box(0, 0, 6, 6))}
        ends = [[0., 0.], [6., 0.]]
        self.data = ext.campaign.seal(dict(
            kind="regional-wall-observations", schemaVersion=1, worldRevision=self.old["revision"],
            crs=GRID["crs"], revisitHistory=["123"],
            tiles=[dict(tile="x0_y0", acceptedSegments=1, matchedBuildings=1)],
            walls=[dict(buildingId="b", endpoints=ends, wallId=digest(encoded(["b", ends]))[:24])],
            buildings=[dict(buildingId="b", footprint="b", padron="parcel", x=3., y=3.)]))

    def migrate(self):
        return ext.migrate(self.old, self.new, self.data, self.owners)

    def test_additive_history_and_queue(self):
        before = deepcopy(self.data)
        result = self.migrate()
        self.assertEqual(self.data, before)
        self.assertEqual(self.migrate(), result)
        for key in ("walls", "tiles", "buildings", "revisitHistory"):
            self.assertEqual(result[key], before[key])
        self.assertEqual(result["extension"]["newTiles"], ["x1_y0"])
        self.assertEqual(result["priorRevision"], before["revision"])
        self.assertEqual(result["worldRevision"], self.new["revision"])
        ext.survey.previous(result, self.new["revision"], self.owners)
        tiles = [dict(id=t["id"], surveyed=i == 0, missingPhotos=1)
                 for i, t in enumerate(self.new["tiles"])]
        index = ext.campaign.seal(dict(kind="regional-front-index", crs=GRID["crs"], schemaVersion=1,
                worldRevision=self.new["revision"], observationRevision=result["revision"], tiles=tiles,
                surveyJobs=ext.regional_fronts.plan(tiles, result["revision"])))
        plan = ext.campaign.campaign(index, result, {r["id"]: r for r in tiles}, self.new["revision"], 24)
        self.assertEqual(ext.campaign.pending(plan), ["x1_y0"])

    def test_changed_world(self):
        self.new["tiles"][0]["assets"]["changed"] = True
        with self.assertRaisesRegex(ValueError, "assets"):
            self.migrate()
        self.new["regions"][0]["revision"] = "other"
        with self.assertRaisesRegex(ValueError, "region"):
            self.migrate()

    def test_wrong_measurement_digest(self):
        self.data["walls"][0]["endpoints"][0][0] = 1
        with self.assertRaisesRegex(ValueError, "Incompatible"):
            self.migrate()

    def test_rehashed_wall_outside_footprint(self):
        wall = self.data["walls"][0]
        wall["endpoints"][0][0] = 1
        wall["wallId"] = digest(encoded(["b", wall["endpoints"]]))[:24]
        self.data.pop("revision")
        self.data = ext.campaign.seal(self.data)
        with self.assertRaisesRegex(ValueError, "Wall absent"):
            self.migrate()

    def test_changed_owner_and_parcel(self):
        self.owners["b"][0]["owner"] = "x1_y0"
        with self.assertRaisesRegex(ValueError, "owner"):
            self.migrate()
        self.owners["b"][0].update(owner="x0_y0", parcel="new")
        with self.assertRaisesRegex(ValueError, "parcel"):
            self.migrate()

    def test_wrong_source_revision(self):
        self.old["revision"] = "c"*64
        with self.assertRaisesRegex(ValueError, "Incompatible"):
            self.migrate()
