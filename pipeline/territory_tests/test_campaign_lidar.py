"""Repeat municipal transport failures without querying live services."""
from collections import Counter
import errno
from http.client import RemoteDisconnected
from io import BytesIO
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import call, patch
from urllib.error import HTTPError, URLError

import regional_expansion_campaign as campaign
import regional_lidar_retry as retry
import regional_orchestrator as builder
from regional_campaign import atomic
from regional_world import read


def sheet(name):
    return dict(id=name, filename=name+".laz", url="https://example.org/"+name)


def response():
    data = bytearray(375)
    data[:4] = b"LASF"
    struct.pack_into("<HI", data, 94, 227, 227)
    stream = BytesIO(data)
    stream.headers = {"Content-Length": str(len(data))}
    return stream


class CampaignLidar(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_outage_then_partial_recovery_with_shared_sheets(self):
        # First batch after 750. Five disconnected sheets and a wrapped timeout.
        names = ["J-29-C-1-"+suffix for suffix in ("M-8", "M-9", "O-2", "O-3", "O-9")] + ["J-29-C-4-M-3"]
        batches = [dict(sourcePlan=dict(sources=list(map(sheet, group))))
                   for group in (names[:4], names[2:])]
        attempts = Counter()

        def fetch(url, timeout):
            self.assertEqual(timeout, 60)
            sid = url.rsplit("/", 1)[1]
            attempts[sid] += 1
            if sid == names[4] and attempts[sid] < 3:
                raise URLError(TimeoutError(errno.ETIMEDOUT, "Connection timed out"))
            if attempts[sid] == 1:
                raise RemoteDisconnected("Remote end closed connection without response")
            return response()

        with patch.object(retry, "urlopen", side_effect=fetch), patch.object(retry.time, "sleep") as wait:
            ready, errors = builder.stage_sources(batches, self.root, retry.download, delays=(30, 120, 600))
            self.assertEqual(errors, {})
            self.assertEqual(wait.call_args_list, [call(30), call(120)])
            self.assertEqual(set(ready), set(names))
            self.assertEqual(attempts, {sid: 3 if sid == names[4] else 2 for sid in names})
            for sid in names:
                marker = read(self.root/".sources"/(sid+".json"))
                self.assertEqual(marker["sha256"], builder.file_hash(self.root/(sid+".laz")))
            again, errors = builder.stage_sources(batches, self.root, retry.download, delays=(30,))
            self.assertFalse(errors)
            self.assertEqual({v["status"] for v in again.values()}, {"cached"})
            self.assertEqual(sum(attempts.values()), 13)

    def test_short_response_retries_but_invalid_header_stops(self):
        short = response()
        short.headers["Content-Length"] = "512"
        invalid = response()
        invalid.write(b"HTML")
        invalid.seek(0)
        with patch.object(retry, "urlopen", side_effect=[short, invalid]) as fetch, \
                patch.object(retry.time, "sleep") as wait:
            ready, errors = builder.stage_sources([dict(sourcePlan=dict(sources=[sheet("A")]))],
                                                  self.root, retry.download, delays=(1, 2))
        self.assertEqual(fetch.call_count, 2)
        wait.assert_called_once_with(1)
        self.assertFalse(ready)
        self.assertIn("Invalid LAS header", errors["A"])
        self.assertFalse(list(self.root.glob("*.part")))
        self.assertFalse((self.root/"A.laz").exists())

    def test_only_retry_transport_errors(self):
        for code in (408, 429, 500, 502, 503, 504):
            self.assertTrue(retry.transient(HTTPError("url", code, "", {}, None)))
        for error in (HTTPError("url", 404, "", {}, None), URLError("unsupported protocol"),
                      OSError(errno.ENOSPC, "No space"), ValueError("Invalid LAS header")):
            self.assertFalse(retry.transient(error))

    def test_permanent_outage_is_bounded_and_does_not_publish_partial_data(self):
        with patch.object(retry, "urlopen", side_effect=RemoteDisconnected("offline")) as fetch, \
                patch.object(retry.time, "sleep") as wait:
            ready, errors = builder.stage_sources([dict(sourcePlan=dict(sources=[sheet("A")]))],
                                                  self.root, retry.download, delays=(1, 2))
        self.assertEqual(fetch.call_count, 3)
        self.assertEqual(wait.call_args_list, [call(1), call(2)])
        self.assertEqual((ready, errors), ({}, {"A": "offline"}))
        self.assertFalse((self.root/"A.laz").exists())
        self.assertFalse((self.root/".sources/A.json").exists())

    def test_failed_staging_keeps_diagnostics_and_never_defers_sectors(self):
        seed = campaign.Seed(None, "frozen", None, None)
        plan = dict(groups=[[[[1, 1], [2, 1]]]], request=dict(targetTotal=800))
        result = dict(passed=False, sourceErrors={"A": "offline"}, batches=[])

        def failed(spec, state, *args, recover_sources):
            self.assertTrue(recover_sources)
            atomic(state/"result.json", result)
            return result

        with patch.object(campaign.Seed, "validate", return_value=({}, {})), \
                patch.object(campaign, "next_build", return_value={}), patch.object(builder, "seed"), \
                patch.object(builder, "execute", side_effect=failed), patch.object(campaign, "assess") as assess, \
                patch.object(campaign, "certify") as certify, self.assertRaisesRegex(RuntimeError, "LiDAR.*A"):
            campaign.execute(seed, plan, [], self.root, {}, None, None, 1)
        assess.assert_not_called()
        certify.assert_not_called()
        self.assertFalse((self.root/"latest.json").exists())
        self.assertEqual(read(self.root/"diagnostics/batch-001/result.json"), result)
