"""Render a complete campaign's batch and sector diagnostics without embedding imagery."""
from pathlib import Path

from regional_world import encoded, require


def coverage(plan, observations, before, after):
    """Distinguish source wall matches from tints that survived the front geometry checks."""
    sources = {row["tile"]: row for row in observations["tiles"]}
    first = {t["id"]: t for t in before["tiles"]}
    final = {t["id"]: t for t in after["tiles"]}
    table = []
    for batch in plan["batches"]:
        sectors = []
        for sid in batch["pending"] + batch["retained"]:
            current, old = final[sid], first[sid]
            row = sources[sid]
            retained = sid in batch["retained"]
            gain = current["measuredTints"]-old["measuredTints"]
            require(current["fronts"] == old["fronts"] and gain >= 0 and (not retained or gain == 0),
                    "Unexpected change to an owner sector")
            sectors.append({"id": sid, "retained": retained, "truncated": row["truncated"],
                            "selected": 0 if retained else row["selected"],
                            "analyzed": 0 if retained else row["analyzed"],
                            "fronts": current["fronts"], "tints": current["measuredTints"], "gain": gain})
        table.append({"batch": batch["batch"], "sectors": sectors})
    return table


def render(folder, report, observations, before, after):
    rows = coverage(report["campaign"], observations, before, after)
    current = [s for row in rows for s in row["sectors"] if not s["retained"]]
    gain = after["totals"]["measuredTints"] - before["totals"]["measuredTints"]
    require(sum(s["gain"] for s in current) == gain and len(current) == report["completed"],
            "Mismatched campaign totals")
    review = {"batches": rows, "before": before["totals"], "after": after["totals"],
              "new": report["new"], "completed": len(current), "retained": report["retained"],
              "noNewTint": sum(not s["gain"] for s in current)}
    payload = encoded(review).decode().replace("<", "\\u003c")
    template = Path(__file__).with_name("regional_campaign_report.html").read_text(encoding="utf-8")
    (folder/"campaign.html").write_text(template.replace("/*DATA*/", payload), encoding="utf-8")
    return review["noNewTint"]
