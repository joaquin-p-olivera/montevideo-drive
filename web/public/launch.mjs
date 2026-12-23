// Reloading on a different backend gives Babylon a fresh canvas. A canvas
// that has already accepted a WebGPU context cannot switch to WebGL.
export function gameURL(current, gpu) {
  const url = new URL(current);
  url.pathname = new URL('./play.html', url).pathname;
  const forced = ['webgl', 'three'].includes(url.searchParams.get('renderer'));
  if (forced || !gpu) url.searchParams.set('renderer', 'webgl');
  else url.searchParams.delete('renderer');
  return url.href;
}

export async function boot(current, gpu, load, redirect, fail) {
  const useGPU = !!gpu && !['webgl', 'three'].includes(new URL(current).searchParams.get('renderer'));
  try {
    const game = await load();
    await game.startGame(!useGPU);
  } catch (error) {
    if (useGPU) {
      console.warn('WebGPU startup failed', error);
      return redirect(gameURL(current, false));
    }
    fail(error);
  }
}
