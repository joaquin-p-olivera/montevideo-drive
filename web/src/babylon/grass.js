// The low frequency colour is shared with the dune underlay. Use municipal
// east and south metres, so crossing an instance bucket never recolours it.
export function strawAt(east, south) {
  const a = Math.sin(0.34 * east + 0.19 * south);
  const b = Math.sin(0.61 * south - 0.23 * east);
  return 0.5 + 0.29 * a + 0.21 * b;
}

export function grassTint(buffer, j, east, south) {
  const straw = strawAt(east, south);
  buffer[j] = 0.82 + 0.78 * straw;
  buffer[j + 1] = 0.96 + 0.19 * straw;
  buffer[j + 2] = 0.86 + 0.23 * straw;
  buffer[j + 3] = 1;
}
