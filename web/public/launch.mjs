// Keep diagnostics, archived experiments and test URLs on the legacy entry.
const supported = new Set(['vehicle', 'weather', 'quality', 'hour', 'renderer', 'fps']);
export function chooseGame(params, gpu, mobile) {
  const renderer = params.get('renderer');
  if (!gpu || params.has('test') || renderer === 'three' || renderer === 'webgl') return false;
  if (renderer === 'babylon') return true;
  return (
    !mobile &&
    !renderer &&
    [...params.keys()].every((key) => supported.has(key)) &&
    (!params.has('quality') || ['high', 'ultra'].includes(params.get('quality'))) &&
    (!params.has('weather') || ['clear', 'cloudy', 'wet', 'rain'].includes(params.get('weather')))
  );
}

export function gameURL(current, babylon) {
  const next = new URL(babylon ? './play.html' : './', current);
  next.search = current.search;
  if (babylon) next.searchParams.delete('renderer');
  else next.searchParams.set('renderer', 'three');
  return next.href;
}

if (typeof document !== 'undefined') {
  const legacy = document.querySelector('script[data-legacy]');
  if (legacy) {
    const mobile = matchMedia('(pointer: coarse)').matches;
    if (chooseGame(new URLSearchParams(location.search), navigator.gpu, mobile)) {
      location.replace(gameURL(location, true));
    } else {
      const script = document.createElement('script');
      script.src = legacy.dataset.legacy;
      document.body.append(script);
    }
  }
}
