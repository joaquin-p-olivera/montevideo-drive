export function effectFlags(params) {
  const skip = new Set((params.get('skip') || '').split(','));
  const ao = !skip.has('ao'),
    aa = !skip.has('aa'),
    probe = !skip.has('reflections');
  return {
    ao,
    probe,
    aa,
    ssr: ao && probe,
    bounce: ao && !skip.has('light'),
    taa: false,
    detail: aa && !skip.has('detail'),
    grade: !skip.has('grade'),
  };
}

export async function effects17({
  renderer,
  scene,
  camera,
  measure,
  params = new URLSearchParams(location.search),
}) {
  renderer.effects(effectFlags(params));
  return {
    render() {
      measure('color', () => renderer.render(scene, camera));
    },
    resize() {
      renderer.engine.resize();
    },
    reset() {
      renderer.scene.resetCachedMaterial();
    },
    setPixelRatio(value) {
      renderer.setPixelRatio(value);
    },
  };
}
