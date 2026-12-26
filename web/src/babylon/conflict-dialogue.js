import lines from './conflict-lines.json' with { type: 'json' };

export function dialogue(t, choice, names) {
  for (const [start, end, role, line, branch] of lines) {
    if (t < start || t >= end || !names[role]) continue;
    if (branch === 'all' || branch === choice || (branch === 'follow' && choice !== 'leave'))
      return names[role] + ' — ' + line;
  }
  return '';
}

export function captions(scene) {
  const label = document.createElement('div');
  label.setAttribute('aria-live', 'polite');
  label.style.cssText =
    'position:fixed;bottom:17%;left:50%;transform:translateX(-50%);padding:6px 12px;background:#101418dc;color:white;border-radius:5px;text-align:center;font:600 clamp(14px,1.45vw,22px)/1.35 system-ui;pointer-events:none;z-index:4';
  label.hidden = true;
  document.body.append(label);
  scene.onDisposeObservable.addOnce(() => label.remove());
  return (text) => {
    if (label.textContent === text) return;
    label.textContent = text;
    label.hidden = !text;
  };
}
