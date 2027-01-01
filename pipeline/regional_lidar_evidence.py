"""Shared envelope check independent of campaign and imagery dependencies."""

import shapely as geo


def lidar_evidence(tiles, sheets):
    """Envelope coverage can rule out full support but cannot establish point density."""
    boxes = [geo.box(*s["bounds"]) for s in sheets]
    tree = geo.STRtree(boxes)
    for tile in tiles:
        halo = geo.box(*tile["processingBounds"])
        hits = sorted(tree.query(halo, predicate="intersects"))
        tile["sourceSheets"] = sorted(sheets[i]["id"] for i in hits)
        if any(not sheets[i]["available"] for i in hits):
            tile["missingUrls"] = sorted(
                sheets[i]["id"] for i in hits if not sheets[i]["available"]
            )
        if not hits:
            status = "no-index-overlap"
        elif "missingUrls" in tile:
            status = "source-url-missing"
        elif not geo.union_all([boxes[i] for i in hits]).covers(halo):
            status = "partial-envelope"
        else:
            status = "envelope-covered"
        tile["lidar"] = status
