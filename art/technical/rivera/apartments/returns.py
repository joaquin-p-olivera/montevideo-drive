"""Generate street faces for the measured chords of the two existing blocks."""

from .apartments import ROOT, Building, add_normal


def generate(output=ROOT):
    for name, width, floors in (("plaster", 9.38, 4), ("brick", 16.14, 8)):
        for tier in range(3):
            profile = Building(name, tier, width, 14, floors, frontage=True)
            profile.output = output
            stem = f"front-{name}-{tier}"
            profile.save(stem)
            add_normal(output / f"{stem}.glb")


if __name__ == "__main__":
    generate()
