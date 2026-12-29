"""Check the opt-in corridor, ordinary Play and recovery with the same inputs."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual import serve


def drive(browser, root, case):
    page = browser.new_page(viewport={"width": 800, "height": 450})
    page.set_default_timeout(240_000)
    errors, patches = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda r: patches.append(r.url) if "/sectors/rivera-" in r.url else None)
    if case == "corrupt":
        page.route("**/sectors/rivera-*.json", lambda route: route.fulfill(body="{}"))
    query = "" if case == "control" else "&corridor=rivera"
    page.goto(root + "play.html?test=1&renderer=webgl" + query, wait_until="commit")
    page.wait_for_function("window.ready || window.failed")
    assert page.evaluate("window.ready === true"), errors
    start = page.evaluate("study.stats().player.x")
    result = page.evaluate("study.frame(-1, 3, 1)")
    assert not errors, errors
    assert len(patches) == int(case != "control"), patches
    assert start < -94 < result["player"]["x"]
    page.close()
    pose = tuple(result["player"][k] for k in ("x", "y", "z"))
    print(case, pose, result["triangles"], result["facades"], flush=True)
    return pose, result["triangles"], result["facades"]


if __name__ == "__main__":
    with serve(Path(__file__).resolve().parents[2] / "public") as root, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                     args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        control = drive(browser, root, "control")
        pose, triangles, fronts = drive(browser, root, "pilot")
        assert control[0] == pose and control[1] < triangles < control[1] * 1.01
        assert fronts["regionalFronts"] > 0 and fronts["layeredBays"] > 0
        for key in ("mappedPanels", "openings", "panelTrianglesReplaced", "entrances"):
            assert fronts[key] == control[2][key], key
        assert control == drive(browser, root, "corrupt")
        browser.close()
