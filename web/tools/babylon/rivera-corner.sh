#!/bin/sh
# Extract only the upper window above the passerby in Mapillary 1632134304603562.
set -eu
photo="${1:?Supply the 2048x1542 March 2026 Rivera frame}"
test "$(identify -format '%wx%h' "$photo")" = 2048x1542
convert "$photo" -define distort:viewport=320x164+0+0 -distort Perspective \
 '1284,616 0,0 1530,553 319,0 1530,738 319,163 1284,749 0,163' \
 +repage -quality 95 public/textures/rivera/corner.jpg
