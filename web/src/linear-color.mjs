export function linear(s) {
  return s < 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function paint(hex) {
  return {
    r: linear(((hex >> 16) & 255) / 255),
    g: linear(((hex >> 8) & 255) / 255),
    b: linear((hex & 255) / 255),
  };
}
