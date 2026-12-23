export async function light17({ renderer }) {
  renderer.daylight(2048);
  return {
    attach(root) {
      root.traverse((o) => {
        if (o.isMesh) o.receiveShadow = true;
      });
    },
    follow(position) {
      renderer.sunTarget = position;
    },
  };
}
