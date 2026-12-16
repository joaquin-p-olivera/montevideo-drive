"""Fit removable near-only equipment inside an existing facade's local frame."""
import math
import numpy as np


def reserved(wall):
    width, _ = wall["sizeM"]
    for o in wall["openings"]:
        x,y,w,h = o.get("nearRectM", o["rectM"])
        if wall["reverseAlong"]:
            x = width-x-w
        margin = .21 if o.get("feature") == "balcony" else .10
        extra = .8 if o.get("feature") == "shopfront" else .05
        yield (x-margin, y-.18, w+2*margin, h+.18+extra)


def overlaps(a,b):
    x,y,w,h = a
    u,v,s,t = b
    return x < u+s and u < x+w and y < v+t and v < y+h


def fit(wall, cues, primary, fraction):
    """Prefer plausible multi-view placements. Never move an opening to make space."""
    width,height = wall["sizeM"]
    wid = wall["wallId"]
    blocked = list(reserved(wall))
    design = wall["architecture"]
    results = []
    def add(kind, rect, cue=None):
        x,y,w,h = rect
        if (x < .015 or x+w > width-.015 or y < 0 or y+h > height-.28
                or any(overlaps(rect, other) for other in blocked)):
            return False
        row = {"kind":kind, "rectM":list(rect), "source":"procedural"}
        if cue:
            row.update(source="photo-candidate", imageIds=cue["imageIds"])
        results.append(row)
        blocked.append(rect)
        return True

    # The string course is at most 10 cm deep. Stand the downpipe clear of it.
    def pipe(x, cue=None):
        return height > 3.7 and add("downpipe", (x-.09,.12,.18,height-.41), cue)

    def unit(x,y,cue=None):
        return y >= 2.35 and not 2.8 < y < 3.74 and add("condenser", (x-.49,y-.39,.98,.78), cue)

    pipe_fit = ac_fit = False
    for cue in cues:
        if cue["kind"] == "verticalRun":
            pipe_fit = pipe(cue["centerM"][0], cue)
        elif cue["kind"] == "condenser":
            ac_fit = unit(*cue["centerM"], cue)
    if not pipe_fit and primary:
        for x in (.13, width-.13):
            if pipe(x):
                break
    if not ac_fit and fraction(wid, "hvac") < .48:
        # Search the masonry between bays, then the spandrel above a window.
        options = [(width*f, y) for y in (2.55, 4.75, 6.56, 9.46)
                   for f in (.5, .33, .67, .15, .85)]
        for x,y in options:
            if unit(x,y):
                break
    if any(o["kind"] == "door" for o in wall["openings"]):
        for x in np.arange(.05, width-.37, .07):
            if add("meter", (float(x),.37,.33,1.18)):
                break
    if fraction(wid,"line") < .53:
        for y in (2.83, 3.50, 5.98):
            if add("cable", (.04,y,width-.08,.20)):
                break
    # No roof survey is available. Keep the return and scupper attached to
    # the top of the owning wall without placing a free-standing roof asset.
    return {"fixtures":results, "roofEdge":height > 3.7, "roofOutlet":any(
        row["kind"]=="downpipe" for row in results), "profile":design["profile"]}


def draw(front, quad, item):
    """Local X right, Y up, Z outward. All offsets are metres."""
    fixtures = item["finish"]["fixtures"]
    width,height = item["sizeM"]
    zinc = ("metal", [.52,.54,.53])
    dark = ("metal", [.16,.17,.19])
    enamel = ("metal", [.82,.81,.75])
    if item["finish"]["roofEdge"]:
        # Folded coping, upper roof return and drip lip.
        front(zinc, 0, height-.045, width, .045, .23, .35)
        front(dark, 0, height-.059, width, .014, .233, .018)
    for row in fixtures:
        x,y,w,h = row["rectM"]
        kind = row["kind"]
        if kind == "downpipe":
            center = x+w/2
            front(zinc, x+.005, y+h-.04, w-.01, .29, .228, .23)
            front(dark, x+.03, y+h+.04, w-.06, .10, .231, .003)
            for a,b in zip(np.linspace(-math.pi/2,math.pi/2,7)[:-1], np.linspace(-math.pi/2,math.pi/2,7)[1:]):
                def at(t):
                    return np.array([center+.055*math.sin(t), y, .135+.055*math.cos(t)])
                quad(zinc, at(a), at(b)-at(a), (0,h,0))
            for level in np.arange(y+.25,y+h-.12,3.15):
                front(dark, x+.019, level, w-.038, .042, .197, .197)
            front(zinc, x+.023, y, w-.046, .15, .23, .15)
        elif kind == "meter":
            front(zinc, x+.13, y, .035, .80, .04, .04)
            front(zinc, x+.02, y+.74, w-.04, .42, .13, .13)
            front(dark, x+.06, y+.93, w-.12, .13, .138, .008)
            front(enamel, x+.095, y+.97, w-.19, .048, .142, .004)
            front(dark, x+.20, y+.79, .04, .04, .145, .015)
        elif kind == "cable":
            # Tensioned wire with a shallow parabolic sag between clips.
            def point(t):
                return np.array([x+t*w, y+.16-.48*t*(1-t), .04])
            for t in (0,1):
                front(zinc, point(t)[0]-.02, y+.125, .04, .075, .043, .043)
            for j in range(8):
                a = point(j/8)
                d = point((j+1)/8)-a
                quad(dark, a, d, np.array([-d[1],d[0],0])*.019/np.linalg.norm(d))
        elif kind == "condenser":
            front(enamel, x+.04, y+.09, .90, .64, .35, .35)
            for xx in (x+.16,x+.76):
                front(zinc, xx, y+.04, .065, .05, .36, .36)
            # Circular fan opening approximated by horizontal chords.
            for j in range(-7,8):
                r = math.sqrt(.242**2-(j*.032)**2)
                front(dark, x+.37-r, y+.39+j*.032, 2*r, .026, .355)
            for j in range(6):
                front(zinc, x+.70, y+.28+j*.05, .17, .015, .356)
            front(zinc, x+.335, y+.37, .07, .07, .36, .006)


def patina(corners, height, tint, weather, fixtures):
    """Separate low-frequency vertex staining from the repeatable PBR microtexture."""
    x,y = corners.T
    age = weather["wear"]
    noise = .67+.18*np.cos(6.7*x+11*age)+.12*np.sin(3.3*x)
    base = np.maximum(0, 1-y/.65)
    darkness = 1-weather["ratio"] if "ratio" in weather else .16+.37*age
    stain = base*noise*darkness + np.maximum(0,1-(height-y)/.72)*age*noise*.29
    for f in fixtures:
        if f["kind"] == "downpipe":
            center = f["rectM"][0]+.09
            stain += .18*age*np.exp(-((x-center)/.32)**2)
    return np.clip(np.asarray(tint)*(1-stain[:,None]*[.96,.95,1.08]), 0, 1)
