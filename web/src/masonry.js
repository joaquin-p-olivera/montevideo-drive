export function boundaryFinish(material) {
  material.userData.boundary = true;
  return material;
}
