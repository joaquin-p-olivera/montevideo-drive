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

// Both passes need WebGPU. Older retries can leave a WebGL or compatibility
// URL behind, including on the second pass of a comparison.
export function solanoURL(current) {
  const url = new URL(current);
  const p = url.searchParams;
  if (!p.has('test') || (p.get('pair') !== 'solano' && p.get('solano') !== '1')) return null;
  for (const key of ['renderer', 'stability', 'temporal']) p.delete(key);
  return url.href;
}

export async function boot(current, gpu, load, redirect, fail) {
  const solano = solanoURL(current);
  if (solano && !gpu) return fail(Error('WebGPU no está disponible en esta pestaña.'));
  if (solano && solano !== new URL(current).href) return redirect(solano);
  const useGPU = !!gpu && !['webgl', 'three'].includes(new URL(current).searchParams.get('renderer'));
  try {
    const game = await load();
    await game.startGame(!useGPU);
  } catch (error) {
    if (error?.name === 'TrafficLoadError') return fail(error);
    if (useGPU && !solano) {
      console.warn('WebGPU startup failed', error);
      return redirect(gameURL(current, false));
    }
    fail(error);
  }
}

export function compatibleURL(current, webgl) {
  const url = new URL(current);
  if (webgl) url.searchParams.set('renderer', 'webgl');
  else url.searchParams.delete('renderer');
  url.searchParams.set('stability', '0');
  url.searchParams.set('temporal', '0');
  return url.href;
}

// Empty frames can recover on the same adapter. If the device is lost
// or unavailable, skip that attempt. Never bounce back from WebGL.
export function recoveryURL(current, webgl, lost = false) {
  const params = new URL(current).searchParams;
  const basic = params.get('stability') === '0' && params.get('temporal') === '0';
  if (webgl && basic) return null;
  return compatibleURL(current, webgl || basic || lost);
}
