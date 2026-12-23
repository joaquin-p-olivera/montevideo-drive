"""Offline composition, geometry and policy checks for pedestrian links."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from shapely.geometry import box, mapping

import regional_archive as archive
from regional_compose import compose
from regional_pedestrian_network import build, portals
from regional_props_navigation import mesh
from regional_urban import write_glb
from regional_world import digest, encoded, read
from test_regional_compose import make_batch
from test_regional_props import X, Y, areas

LEFT, RIGHT = "x0_y0", "x1_y0"


def street(kind, x0, x1):
    return dict(id=kind, color=[1, 1, 1, 1], v=[[x0, 0, -10], [x1, 0, -10],
                                               [x1, 0, -30], [x0, 0, -30]],
                f=[[0, 1, 2], [0, 2, 3]])


class NetworkTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.owners = {LEFT: "west", RIGHT: "east"}
        self.tiles = [dict(id=s, origin=a["meta"]["origin"], assets={"streets": {"path": s+".glb"}})
                      for s, a in areas().items()]
        self.footprints = {}
        self.set_surface(box(X+240, Y+11, X+270, Y+29))

    def set_surface(self, surface):
        self.props = {sid: dict(origin=a["meta"]["origin"], instances=[], evidenceSites=[],
                                pedestrianNavigation=mesh(surface, a)) for sid, a in areas().items()}

    def network(self):
        return build(self.root, self.tiles, self.owners, self.props, self.footprints)

    def zebra(self):
        self.set_surface(box(X+240, Y+11, X+250, Y+29).union(box(X+262, Y+11, X+270, Y+29)))
        write_glb(self.root/(LEFT+".glb"), [street("road", 251, 256), street("sidewalk", 239, 251)])
        write_glb(self.root/(RIGHT+".glb"), [street("road", 0, 5), street("sidewalk", 5, 15)])
        self.props[RIGHT]["evidenceSites"].append(dict(kind="crosswalk-evidence", id="zebra", owner=RIGHT,
            worldXY=[X+256, Y+20], lengthM=10, depthM=3, axis=[1, 0]))

    def test_rebuild_undirected_links_without_mutation(self):
        self.props[LEFT]["pedestrianNavigation"]["portals"] = [["east", 500, "x9_y9", 2, 3, 4]]
        before = encoded(self.props)
        n = self.network()
        self.assertEqual(n["stats"]["crossPackagePortals"], 1)
        self.assertEqual(n["stats"]["sidewalkComponents"], 1)
        self.assertEqual(n["portals"][0]["intervalMm"], [11000, 29000])
        self.assertEqual(encoded(self.props), before)
        self.props = dict(reversed(self.props.items()))
        self.tiles.reverse()
        self.assertEqual(self.network(), n)
        self.props[RIGHT].pop("pedestrianNavigation")
        self.assertEqual(self.network()["missingSectors"], [RIGHT])
        self.assertFalse(self.network()["portals"])

    def test_partial_intervals_and_point_contacts(self):
        edges = {LEFT: {"east": [(5, 15, 0)], "north": []},
                 RIGHT: {"west": [(0, 5, 1), (5, 8, 2), (10, 20, 3)], "east": [], "north": []}}
        self.assertEqual([p["intervalMm"] for p in portals(edges)], [[5, 8], [10, 15]])
        self.set_surface(box(X+245, Y+252, X+256, Y+256).union(box(X+256, Y+245, X+261, Y+252)))
        self.assertFalse(self.network()["portals"])

    def test_neighbor_obstacles_break_the_link(self):
        self.props[RIGHT]["instances"] = [dict(kind="tree", worldPosition=[X+256.4, Y+18, 0])]
        n = self.network()
        self.assertIn(LEFT, n["blockedTriangles"])
        self.assertFalse(n["portals"])
        self.props[RIGHT]["instances"].clear()
        self.footprints["east"] = {"features": [dict(geometry=mapping(box(X+256.1, Y+15, X+259, Y+18)))]}
        self.assertFalse(self.network()["portals"])

    def test_invalid_mesh_fails_closed(self):
        m = self.props[LEFT]["pedestrianNavigation"]
        m["clearWidthM"] = .5
        with self.assertRaisesRegex(ValueError, "profile"):
            self.network()
        m["clearWidthM"] = 1.20
        m["borderEdges"] = []
        with self.assertRaisesRegex(ValueError, "border"):
            self.network()
        m["triangles"][0][0] = -1
        with self.assertRaisesRegex(ValueError, "face"):
            self.network()

    def test_reviewed_signal_crosses_packages_with_segment_evidence(self):
        self.zebra()
        self.props[LEFT]["evidenceSites"] = [dict(kind="traffic-signal-site", siteType="crossing",
                                                 id="light", worldXY=[X+255, Y+20])]
        self.props[LEFT]["pedestrianNavigation"]["rampSegments"] = [
            dict(sourceId="s", reportedRamps=2, clippedLinesXY=[[[X+250, Y+14], [X+250, Y+26]]])]
        n = self.network()
        edge, = n["crossings"]
        self.assertEqual([edge[k][0] for k in ("a", "b")], [LEFT, RIGHT])
        self.assertEqual(edge["signalId"], "light")
        self.assertEqual(edge["control"], "pedestrian-signal")
        self.assertTrue(edge["requiresTrafficGap"])
        self.assertEqual(edge["rampEvidence"], [[dict(sourceId="s", reportedRamps=2)], []])
        self.assertEqual(edge["accessibility"], "unknown")
        self.assertEqual(n["stats"]["sidewalkComponents"], 2)
        self.assertEqual(n["stats"]["reviewedComponents"], 1)
        self.props[LEFT]["evidenceSites"].append(dict(self.props[LEFT]["evidenceSites"][0], id="other"))
        self.assertFalse(self.network()["crossings"])

    def test_unsupported_or_obstructed_road_never_connects(self):
        self.zebra()
        self.props[RIGHT]["instances"].append(dict(kind="lamp", worldPosition=[X+258, Y+20]))
        self.assertEqual(self.network()["review"][0]["reason"], "obstructed")
        self.props[RIGHT]["instances"].clear()
        write_glb(self.root/(LEFT+".glb"), [street("road", 251, 253), street("sidewalk", 239, 251)])
        self.assertFalse(self.network()["crossings"])
        write_glb(self.root/(LEFT+".glb"), [street("road", 251, 256)])
        self.assertEqual(self.network()["review"][0]["reason"], "missing-landing")
        self.props[RIGHT]["evidenceSites"][0]["depthM"] = .5
        self.assertEqual(self.network()["review"][0]["reason"], "narrow-marking")

    def test_corner_inference_deduplicates_and_never_claims_signal_or_access(self):
        self.zebra()
        self.props[RIGHT]["evidenceSites"] = [dict(kind="traffic-signal-site", id="junction",
                                                  worldXY=[X+256, Y+12], siteType="junction")]
        corners = [[X+251, Y+17.5], [X+261, Y+17.5]]
        rows = [dict(sourceId=k, worldXY=[X+256, Y+12], candidateCornersXY=corners) for k in ("a", "b")]
        self.props[RIGHT]["pedestrianNavigation"]["junctions"] = rows
        n = self.network()
        edge, = n["crossings"]
        self.assertEqual(edge["junctionIds"], ["a", "b"])
        self.assertIsNone(edge["signalId"])
        self.assertEqual(edge["control"], "unknown")
        self.assertEqual(edge["nearbyJunctionSignals"], ["junction"])
        self.assertEqual(n["stats"]["reviewedComponents"], 2)
        self.assertEqual(n["stats"]["simulationComponents"], 1)
        rows[0]["candidateCornersXY"] = [[X+251, Y+7], [X+261, Y+17]]
        rows.pop()
        self.assertFalse(self.network()["crossings"])

    def test_content_addressed_archive_roundtrip_and_legacy(self):
        a = make_batch(self.root/"a", 0, "a")
        b = make_batch(self.root/"b", -25, "b")
        inputs = [("a", a), ("b", b)]
        self.assertNotIn("pedestrianNetwork", compose(inputs, self.root/"legacy"))
        for root in (a, b):
            c = read(root/"world.json")
            for t in c["tiles"]:
                p = read(root/t["metadata"]["props"]["path"])
                p["instances"][0].update(kind="lamp", worldPosition=t["origin"])
                if root == a:
                    p["pedestrianNavigation"] = mesh(box(X+240, Y-2290, X+270, Y-2280), {"meta": t})
                raw = encoded(p)
                sha = digest(raw)
                path = f"metadata/{sha}.json"
                (root/path).write_bytes(raw)
                t["metadata"]["props"] = dict(path=path, sha256=sha, bytes=len(raw))
            del c["revision"]
            c["revision"] = digest(encoded(c))
            (root/"world.json").write_bytes(encoded(c))
        dest = self.root/"city"
        c = compose(inputs, dest)
        self.assertEqual(c, compose(inputs[::-1], self.root/"second"))
        path = c["pedestrianNetwork"]["path"]
        self.assertEqual(read(dest/path)["stats"]["portals"], 1)
        archive.pack(dest, self.root/"city.zip", c["revision"])
        archive.restore(self.root/"city.zip", self.root/"restore", c["revision"])
        self.assertEqual((dest/path).read_bytes(), (self.root/"restore"/path).read_bytes())
        (dest/path).write_bytes(b"broken")
        with self.assertRaisesRegex(ValueError, "corrupt"):
            archive.verify_world(dest, c["revision"])
