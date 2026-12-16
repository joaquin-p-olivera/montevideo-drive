"""Synthetic public metadata only. Never issue network requests in CI."""
import unittest
from unittest.mock import patch

import regional_adaptive_sources as sources


class SourceAudit(unittest.TestCase):
    def test_bounds_duplicates_labels_and_cap(self):
        rows = [{"pageid":i, "lon":x, "lat":1} for i,x in [(1,1),(1,1),(2,2),(3,3),(4,5)]]
        pages = {"1":{"imageinfo":[{"mime":"image/jpeg","metadata":[{"name":"GPSImgDirection","value":0}],
                                    "extmetadata":{"LicenseShortName":{"value":"CC BY-SA 3.0"}}}]},
                 "2":{"imageinfo":[{"mime":"application/ogg"}]},
                 "3":{"imageinfo":[{"mime":"image/jpeg"}]}}
        responses = [{"query":{"geosearch":rows}, "continue":{}}, {"query":{"pages":pages}}]
        with patch.object(sources, "fetch", side_effect=responses) as request, \
             patch.object(sources, "PROJECT") as projection:
            projection.transform.side_effect = lambda x,y:(x,y)
            result = sources.commons((0,0,4,4), (-57,-35,-56,-34))
        self.assertEqual(request.call_args_list[0].kwargs["gsbbox"], "-34|-57|-35|-56")
        self.assertEqual(request.call_args_list[1].kwargs["pageids"], "1|2|3")
        self.assertEqual(result, dict(status="capped", photos=2, otherFiles=1, headingTags=1,
                                      labels={"CC-BY-SA-3.0":1,"otherOrUnknown":1}))

    def test_failure_is_not_empty_coverage(self):
        with patch.object(sources, "fetch", side_effect=[{"error":{}}, {"features":[], "links":[]}]), \
             self.assertLogs(level="WARNING"):
            report = sources.audit("x-24_y1")
        self.assertEqual(report["commons"], {"status":"unavailable"})
        self.assertEqual(report["panoramax"]["photos"], 0)
        self.assertEqual(report["panoramax"]["status"], "ok")

    def test_stac_does_not_export_assets_or_follow_links(self):
        item = {"id":"a", "geometry":{"type":"Point","coordinates":[-56.19,-34.876,10]},
                "properties":{"license":"CC-BY-SA-4.0","view:azimuth":0},
                "assets":{"image":{"href":"private"}}}
        page = {"features":[item,item], "links":[{"rel":"next", "href":"private"}]}
        with patch.object(sources, "fetch", side_effect=[{"query":{"geosearch":[]}}, page]) as fetch:
            report = sources.audit("x-24_y1")
        self.assertEqual(fetch.call_count, 2)
        self.assertNotIn("private", str(report))
        self.assertEqual(report["panoramax"], dict(status="capped", photos=1, otherFiles=0, headingTags=1,
                                                   labels={"CC-BY-SA-4.0":1}))
