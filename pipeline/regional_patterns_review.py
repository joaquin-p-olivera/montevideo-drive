"""Standalone source-pixel overlays for inspection without downloading photographs."""
from html import escape
from urllib.parse import unquote

from regional_facade_ai_benchmark import compare
from regional_facade_ai_model import PROMPTS

HEADER = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Montevideo · Facade review</title>
<style>
*{box-sizing:border-box}
body{max-width:1240px;margin:auto;padding:2rem 3%;color:#173439;background:#f5f5ef;font:16px system-ui}
h1,h2,p{margin:0 0 .6rem} h1{letter-spacing:-.035em} h2{font-size:1.2rem} p,small{color:#49616a}
input{margin:1.2rem .4rem 1.4rem 0}label{margin-right:1.3rem;font-weight:600}
#truth:not(:checked)~main .truth,#built:not(:checked)~main .built{display:none}
main{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))}
article{background:white;border-radius:10px;padding:1.1rem;border:1px solid #d9e2de;min-width:0}
svg{width:100%;height:300px;background:#142b37;border-radius:5px}
polygon{fill:#1f3945;stroke:#54717b}rect{vector-effect:non-scaling-stroke;stroke-width:2}
.truth{stroke:#ffc77b;fill:none;stroke-dasharray:5 4}.built{stroke:#65e9d4;fill:#65e9d41a}
table{font-size:.87rem;text-align:right;width:100%;margin:.7rem 0}
td:first-child,th:first-child{text-align:left}small{display:block;overflow-wrap:anywhere}
a{color:#146365}strong{font-size:.73rem;letter-spacing:.1em;color:#417073;text-transform:uppercase}
</style><body>
<strong>Montevideo Drive · F1-17</strong>
<h1>Facade review</h1>
<p>Original image coordinates. Compare the projected near mesh layout with annotated openings.
Hover over a box for its class. Counts use a minimum overlap of 0.5 IoU.</p>
<input type="checkbox" id="truth" checked><label for="truth">Dashed amber · Reference</label>
<input type="checkbox" id="built" checked><label for="built">Solid mint · Generated</label>
<main>"""


def rectangle(layer, kind, box):
    x, y, r, b = box
    return (f'<rect class="{layer}" x="{x:.2f}" y="{y:.2f}" width="{r-x:.2f}" height="{b-y:.2f}">'
            f'<title>{layer} · {escape(kind)}</title></rect>')


def card(sample, group, targets, predictions, number):
    corners = sample["corners"]
    shapes = []
    points = list(corners)
    for kind, _, box in predictions:
        shapes.append(rectangle("built", kind, box))
        points.extend((box[:2], box[2:]))
    for kind, boxes in sample["boxes"].items():
        for box in boxes:
            shapes.append(rectangle("truth", kind, box))
            points.extend((box[:2], box[2:]))
    xs, ys = zip(*points)
    frame = f"{min(xs)-9} {min(ys)-9} {max(xs)-min(xs)+18} {max(ys)-min(ys)+18}"
    outline = " ".join(f"{x},{y}" for x, y in corners)
    counts = compare(targets, predictions, classes=PROMPTS)
    rows = "".join(f'<tr><td>{k}</td><td>{v["tp"]}</td><td>{v["fp"]}</td><td>{v["fn"]}</td></tr>'
                   for k, v in counts.items() if sum(v.values()))
    status = "Generated" if predictions else "Skipped"
    title = escape(sample.get("district", "Ciudad Vieja"))
    url = "https://commons.wikimedia.org/wiki/File:" + escape(sample["file"])
    return f"""<article><strong>{number:02} · {group} · {status}</strong><h2>{title}</h2>
<svg viewBox="{frame}" aria-label="Panel {number}"><polygon points="{outline}"/>{''.join(shapes)}</svg>
<table><tr><th>Class</th><th>Matched</th><th>Extra</th><th>Missed</th></tr>{rows}</table>
<small><a href="{url}">{escape(unquote(sample['file']).replace('_',' '))}</a>
<br>{escape(sample['author'])} · {escape(sample['license'])}</small></article>"""
