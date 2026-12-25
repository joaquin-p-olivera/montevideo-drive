#!/bin/sh
# Isolate the corner glazing above the palm in Mapillary 1632134304603562.
set -eu
photo="${1:?Supply the March 2026 Rivera frame}"
test "$(identify -format '%wx%h' "$photo")" = 2048x1542
convert "$photo" -define distort:viewport=64x16+0+0 -distort Perspective \
 '1,112 0,0 62,116 63,0 62,130 63,15 1,126 0,15' \
 +repage -quality 97 public/textures/rivera/diamantis-rail.jpg
