"""Check the complete reviewed inventory and exercise its standalone map in Chromium."""
import logging
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

from regional_world import digest, encoded, read, require


def check(folder):
    report = read(folder/"plan.json")
    revision = report.pop("revision")
    require(digest(encoded(report)) == revision, "Changed plan")
    department = report["department"]
    require(department["sectors"] == 8520 and department["certified"] == 300 and
            abs(department["areaM2"]-528704722.48) < .05, "Review changed department coverage")
    urban = report["zones"]["urban"]
    require(urban["sectors"] == 3221 and urban["pending"] == 2921 and
            abs(urban["areaM2"]-175647559.01) < .05, "Review changed urban footprint")
    require(len(report["neighborhoods"]) == 62 and report["workload"]["status"]["candidate"] == 4,
            "Missing district or reviewed survey")
    sectors = {t["id"]:t for t in report["tiles"]}
    require(len(sectors) == len(report["tiles"]) == department["sectors"], "Repeated sector")
    pending = {k for k,t in sectors.items() if t["status"] == "survey"}
    for rank, job in enumerate(report["surveyJobs"], 1):
        x,y,r,b = job["indices"]
        require(0 < (r-x)*(b-y) <= 256, "Invalid survey budget")
        for key in job["targets"]:
            tile = sectors[key]
            i,j = tile["index"]
            require(x <= i < r and y <= j < b and tile["surveyJob"] == rank and key in pending,
                    "Repeated or misplaced target")
            pending.remove(key)
    require(not pending, "Unscheduled survey")
    logging.info("Verified %s", revision)


def browser_check(browser, html, width):
    page = browser.new_page(viewport=dict(width=width, height=920))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: errors.append(request.url))
    page.set_content(html)
    require(page.evaluate("document.body.scrollWidth <= innerWidth"), "Horizontal overflow")
    page.select_option("#scope", value="urban")
    require(page.inner_text("#left") == "2.921", "Incorrect urban filter")
    page.select_option("#scope", value="2")
    require(page.inner_text("#total") == "30", "Incorrect Centro filter")
    for control in ("plus","minus","reset"):
        page.click("#"+control)
    for key,expected in (("x-27_y2","Candidato"),("x-25_y-4","Revisar"),("x-23_y-12","Certificado")):
        page.fill("#code",key)
        page.click(".go")
        require(page.inner_text("#flag").startswith(expected) and page.inner_text("#detail h2") == key,
                "Incorrect sector details")
    page.fill("#code","x500_y0")
    page.click(".go")
    require(page.inner_text("#error") and not errors, f"Map errors {errors}")
    page.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    root = Path(sys.argv[1])
    check(root)
    with sync_playwright() as api:
        chromium = api.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (1340,390):
            browser_check(chromium, (root/"index.html").read_text(encoding="utf8"), width)
        chromium.close()
