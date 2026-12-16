"""Prepare an isolated canopy study from a private Mapillary preview."""
import argparse
import logging
from pathlib import Path

import cv2 as cv
import numpy as np


def canopy(image):
    # Solano looking south. Upper fork against open sky, no buildings.
    if image is None or image.shape[:2] != (1532, 2047):
        raise ValueError("Expected preview 1404437884077637")
    patch = image[333:565, 815:1267].astype(np.float32)
    blue, green, red = cv.split(patch)
    sky = np.clip((blue-np.maximum(green, red)-5)/23, 0, 1)
    y, x = np.mgrid[-1:1:232j,-1:1:452j]
    alpha = (1-sky)*np.clip((1-x*x-y*y)*7, 0, 1)
    samples = patch[alpha > .8]
    logging.info('RGB median %s, visible fraction %.3f', np.median(samples,axis=0)[::-1], (alpha>.34).mean())
    # Normalise exposure so that directional sunlight is applied in-engine.
    luma = .7*green+.2*red+.1*blue
    color = patch * (1.29 * (90/np.maximum(luma, 24))**.32)[:,:,None]
    return np.clip(np.dstack([color, 255*alpha]),0,255).astype(np.uint8)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("gallery",type=Path)
    parser.add_argument("output",type=Path)
    args = parser.parse_args()
    branch = canopy(cv.imread(str(args.gallery/'1404437884077637.jpg')))
    args.output.mkdir(exist_ok=True, parents=True)
    if not cv.imwrite(str(args.output/'branch.png'), branch):
        raise IOError('Cannot save isolated canopy')


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    main()
