// The cap is a display preference, independent of the current save and quality.
const key = 'montevideo-drive:fps:v1';
const choices = ['0', '30', '45', '60'];

export function frameLimit(params, storage) {
  const override = params.get('fps');
  if (choices.includes(override)) return Number(override);
  try {
    const saved = (storage ?? localStorage).getItem(key);
    if (choices.includes(saved)) return Number(saved);
  } catch { /* Storage disabled. */ }
  return 0;
}

export class FramePacer {
  constructor(limit = 0) {
    this.reset(limit);
  }

  reset(limit = this.limit) {
    this.limit = limit;
    this.last = undefined;
    this.next = undefined;
  }

  // Keep fractional deadlines across vsync boundaries (e.g. 45 FPS at 60 Hz).
  // Dropped frames never create a catch-up queue. Simulation and F3 both get
  // the actual interval since the previous rendered frame, in seconds.
  sample(t) {
    const dt = this.last === undefined ? 0 : (t - this.last) / 1000;
    if (this.limit) {
      if (t + 0.5 < this.next) return null; // allow sub-ms clock rounding
      const period = 1000 / this.limit;
      if (this.next === undefined || t - this.next >= period) this.next = t;
      this.next += period;
    }
    this.last = t;
    return dt;
  }
}

export function setupFrameLimit(menu, params, pacer, onChange) {
  pacer.reset(frameLimit(params));
  menu.value = String(pacer.limit);
  menu.hidden = false;
  // Keyboard navigation of the control must not steer the car.
  menu.addEventListener('keydown', e => {
    if (e.code !== 'F3') e.stopPropagation();
  });
  menu.addEventListener('change', () => {
    pacer.reset(Number(menu.value));
    onChange();
    try { localStorage.setItem(key, menu.value); } catch { /* Session only. */ }
    const url = new URL(location.href);
    url.searchParams.set('fps', menu.value);
    history.replaceState(history.state, '', url);
    if (!menu.matches(':focus-visible')) menu.blur();
  });
}
