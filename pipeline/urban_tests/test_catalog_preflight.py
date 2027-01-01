"""No municipal access, LAZ, workflow or campaign. Exercise producer and consumer."""

import json
import unittest
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock, patch

import regional_catalog_preflight as pf
from regional_world import digest, encoded
from test_lidar_catalog import feature, page
from test_offline_regional_plan import synthetic_pages

NOW = datetime(2027, 1, 1, tzinfo=UTC)
CONTEXT = {
    "repository": "joaquin-p-olivera/montevideo-drive",
    "sha": "a" * 40,
    "runId": 31,
    "attempt": 1,
}


def pages(west=579900):
    fixture = synthetic_pages(west)
    rows = fixture[0]["features"] + fixture[2]["features"]
    rows.extend(
        feature(f"D{i:04}", [590000, 6140000, 590100, 6140100]) for i in range(867)
    )
    for i, row in enumerate(rows):
        row.update(type="Feature", id=f"fa_sig_lidar2024_v4.{i}")
        props = row["properties"]
        props["enlace_lid"] = (
            "https://imnube.montevideo.gub.uy/share/s/synthetic/content/"
            + pf.lc.filename(props["HOJA"])
        )
    return {
        pf.lc.page_url(i): dict(
            page(rows[i : i + 250], 870), timeStamp="2027-01-01T00:00:00Z"
        )
        for i in range(0, 870, 250)
    }


class Preflight(unittest.TestCase):
    def setUp(self):
        for target in (
            "socket.getaddrinfo",
            "socket.socket.connect",
            "lidar_catalog.urlopen",
        ):
            self.enterContext(
                patch(target, side_effect=AssertionError("Network forbidden"))
            )
        self.clock = self.enterContext(patch.object(pf, "datetime", wraps=datetime))
        self.clock.now.return_value = NOW
        self.data = pages()

    def capture(self):
        self.raw = {url: encoded(data) for url, data in self.data.items()}
        read = Mock(side_effect=self.raw.__getitem__)
        manifest, sha = pf.capture(read, CONTEXT)
        self.assertEqual([c.args[0] for c in read.call_args_list], list(self.data))
        return manifest, sha

    def test_three_consumers(self):
        manifest, sha = self.capture()
        self.clock.now.return_value = NOW + timedelta(minutes=30)
        for region, count in (("buceo", 2), ("centro", 4), ("centro-east", 2)):
            catalog, plans = pf.consume(manifest, sha, self.raw, CONTEXT)
            self.assertEqual(len(catalog["sheets"]), 870)
            self.assertEqual(len(plans[region]["tiles"]), count)
            self.assertEqual(
                digest(encoded(plans[region])),
                json.loads(manifest)["planSHA256"][region],
            )

    def test_acquisition(self):
        for reason, change in (
            ("CRS", lambda p: p.update(crs={"properties": {"name": "EPSG:4326"}})),
            ("page count", lambda p: p.update(numberMatched=869)),
            ("totals", lambda p: p.update(totalFeatures=869)),
            ("page count", lambda p: p["features"].pop()),
            ("unordered", lambda p: p["features"].reverse()),
            ("unordered", lambda p: p["features"][0]["properties"].update(HOJA="A")),
            ("sheet bounds", lambda p: p["features"][0].update(bbox=[1, 2, 3, 4])),
            ("layer", lambda p: p["features"][0].update(id="other.250")),
            (
                "duplicate feature",
                lambda p: p["features"][0].update(id="fa_sig_lidar2024_v4.0"),
            ),
            (
                "Bounds",
                lambda p: p["features"][0].update(
                    geometry=feature("X", [1, 2, 3, 4])["geometry"]
                ),
            ),
            ("timestamp", lambda p: p.update(timeStamp="2026-12-31T23:29:59Z")),
        ):
            with self.subTest(reason=reason):
                self.data = pages()
                change(self.data[pf.lc.page_url(250)])
                with self.assertRaisesRegex(ValueError, reason):
                    self.capture()

    def test_incomplete_capture_or_changed_catalog(self):
        read = Mock(
            side_effect=[encoded(next(iter(self.data.values()))), TimeoutError()]
        )
        with self.assertRaises(TimeoutError):
            pf.capture(read, CONTEXT)
        self.assertEqual(read.call_count, 2)
        fetch = pf.lc.fetch_catalog

        def changed(page):
            return dict(fetch(page), source="unexpected:other")

        with (
            patch.object(pf.lc, "fetch_catalog", changed),
            self.assertRaisesRegex(ValueError, "catalog identity"),
        ):
            self.capture()

    def test_cannot_refresh_old_pages_by_redating_manifest(self):
        manifest, _ = self.capture()
        self.clock.now.return_value = NOW + timedelta(minutes=31)
        altered = encoded(
            {**json.loads(manifest), "capturedAt": "2027-01-01T00:31:00Z"}
        )
        with self.assertRaisesRegex(ValueError, "timestamp"):
            pf.consume(altered, digest(altered), self.raw, CONTEXT)

    def test_invalid_topology_with_unchanged_envelope(self):
        original, _ = self.capture()
        first = self.data[pf.lc.page_url(0)]["features"][0]
        geometry = first["geometry"]
        bounds = pf.lc.geometry_bounds(geometry)
        a, b, c, d, _ = geometry["coordinates"][0]
        ring = [a, b, c, d, a]
        for kind, coordinates in (
            ("Polygon", [[a, c]]),
            ("Polygon", [[a, b, d, c, a]]),
            ("Polygon", [[a, b, c, d]]),
            ("Polygon", [[a, b, c, d, [a[0], a[1] + 1]]]),
            ("Polygon", [ring, ring]),
            ("MultiPolygon", [[ring], [ring]]),
            ("MultiPolygon", [[ring], [[]]]),
        ):
            with self.subTest(kind=kind, coordinates=coordinates):
                geometry.update(type=kind, coordinates=coordinates)
                self.assertEqual(pf.lc.geometry_bounds(geometry), bounds)
                with self.assertRaisesRegex(ValueError, "ring|topology"):
                    self.capture()
                # Even a matching receipt for the altered page cannot legitimize
                # invalid topology. The normalized envelope is unchanged.
                manifest = json.loads(original)
                manifest["pages"][0]["sha256"] = digest(self.raw[pf.lc.page_url(0)])
                raw = encoded(manifest)
                with self.assertRaisesRegex(ValueError, "ring|topology"):
                    pf.consume(raw, digest(raw), self.raw, CONTEXT)

    def test_query_before_read_and_on_replay(self):
        manifest, sha = self.capture()
        page_url = pf.lc.page_url
        good = page_url(250)
        for part, replacement in (
            ("fa_sig_lidar2024_v4", "another_layer"),
            ("5382", "4326"),
            ("sortBy=HOJA", "sortBy=fid"),
            ("count=250", "count=100"),
            ("startIndex=250", "startIndex=251"),
            ("service=WFS", "service=WFS&service=other"),
            ("GetFeature", "GetCapabilities"),
            ("2.0.0", "1.1.0"),
            ("application%2Fjson", "text%2Fxml"),
        ):
            bad = good.replace(part, replacement)
            self.assertNotEqual(good, bad)

            def altered(offset, url=bad):
                return url if offset == 250 else page_url(offset)

            pages = {**self.raw, bad: self.raw[good]}
            read = Mock(side_effect=pages.__getitem__)
            with self.subTest(part=part), patch.object(pf.lc, "page_url", altered):
                with self.assertRaisesRegex(ValueError, "query"):
                    pf.capture(read, CONTEXT)
                self.assertEqual(read.call_count, 1)
                del pages[good]
                with self.assertRaisesRegex(ValueError, "query"):
                    pf.consume(manifest, sha, pages, CONTEXT)

    def test_links(self):
        props = self.data[pf.lc.page_url(0)]["features"][0]["properties"]
        link = props["enlace_lid"]
        for bad in (
            None,
            link.replace("https:", "http:"),
            link.replace(".uy/", ".uy.invalid/"),
            link.replace("_A.laz", "_B.laz"),
            link + "?stale",
        ):
            props["enlace_lid"] = bad
            with (
                self.subTest(url=bad),
                self.assertRaisesRegex(ValueError, "Unauthorized"),
            ):
                self.capture()

    def test_identity_and_age(self):
        manifest, sha = self.capture()
        for key, value in (
            ("runId", 32),
            ("attempt", 2),
            ("repository", "other/repo"),
            ("sha", "b" * 40),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "CI"):
                pf.consume(manifest, sha, self.raw, {**CONTEXT, key: value})
        for seconds in (-1, 1801):
            self.clock.now.return_value = NOW + timedelta(seconds=seconds)
            with (
                self.subTest(seconds=seconds),
                self.assertRaisesRegex(ValueError, "timestamp"),
            ):
                pf.consume(manifest, sha, self.raw, CONTEXT)

    def test_tampering(self):
        manifest, sha = self.capture()
        with self.assertRaisesRegex(ValueError, "digest"):
            pf.consume(manifest, "0" * 64, self.raw, CONTEXT)
        for field, value in (
            ("source", "other"),
            ("planSHA256", {}),
            ("catalogSHA256", "0" * 64),
            ("pages", []),
            ("capturedAt", "2027-01-01T00:00:00+01:00"),
        ):
            altered = encoded({**json.loads(manifest), field: value})
            with (
                self.subTest(field=field),
                self.assertRaisesRegex(ValueError, "Inconsistent|UTC"),
            ):
                pf.consume(altered, digest(altered), self.raw, CONTEXT)
        self.raw[pf.lc.page_url(0)] += b" "
        with self.assertRaisesRegex(ValueError, "Inconsistent"):
            pf.consume(manifest, sha, self.raw, CONTEXT)

    def test_partial_and_malformed_plans(self):
        self.data = pages(west=580000)
        with self.assertRaisesRegex(ValueError, "Incomplete halo"):
            self.capture()
        self.data = pages()
        source_plan = pf.lc.source_plan
        for reason, change in (
            ("repeated", lambda p: p["tiles"].append(p["tiles"][0])),
            (
                "effective halo",
                lambda p: p["tiles"][0]["processingBounds"].__setitem__(0, 579941),
            ),
            ("assignments", lambda p: p["tiles"][0].update(sourceSheets=[])),
            ("descriptor", lambda p: p["sources"][0].update(filename="other.laz")),
        ):

            def broken(*args, mutate=change, **kwargs):
                result = source_plan(*args, **kwargs)
                mutate(result)
                return result

            with (
                self.subTest(reason=reason),
                patch.object(pf.lc, "source_plan", broken),
                self.assertRaisesRegex(ValueError, reason),
            ):
                self.capture()
