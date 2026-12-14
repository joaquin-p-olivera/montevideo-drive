// On-screen controls for phones and tablets: a joystick on the left (drive / fly), buttons on the right
// (brake in the car; up and down for the drone). Dragging anywhere else still turns the camera.
// The controls press the same virtual keys as the keyboard, so the player code is unchanged.
const CSS = `
#touch { position: fixed; inset: 0; pointer-events: none; z-index: 5; }
#touch .stick { position: absolute; left: 22px; bottom: 28px; width: 132px; height: 132px; border-radius: 50%;
  background: rgba(20,24,28,0.28); border: 2px solid rgba(255,255,255,0.35); pointer-events: auto; touch-action: none; }
#touch .knob { position: absolute; left: 41px; top: 41px; width: 50px; height: 50px; border-radius: 50%;
  background: rgba(255,255,255,0.75); box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
#touch .btns { position: absolute; right: 18px; bottom: 22px; flex-direction: row-reverse; flex-wrap: wrap-reverse; max-width: 160px; display: flex; gap: 12px; pointer-events: auto; }
#touch button { width: 62px; height: 62px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.4);
  background: rgba(20,24,28,0.35); color: #fff; font: 600 14px system-ui; touch-action: none; }
#touch button.on { background: rgba(242,183,5,0.7); }
#touch [data-show] { display: none; }
#touch[data-mode="car"] [data-show~="car"], #touch[data-mode="drone"] [data-show~="drone"] { display: block; }
`;

export function setupTouch(input, getMode) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div class="stick"><div class="knob"></div></div>
    <div class="btns">
      <button data-key="KeyE" data-show="drone">▲</button>
      <button data-key="KeyQ" data-show="drone">▼</button>
      <button data-key="Space" data-show="car">Freno</button>
      <button data-key="ShiftLeft" data-show="car drone">Rápido</button>
    </div>`;
  document.body.appendChild(root);
  const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
  const held = new Set();
  const press = (code, on) => {
    if (on && !held.has(code)) { held.add(code); input.keys.add(code); }
    if (!on && held.has(code)) { held.delete(code); input.keys.delete(code); }
  };
  // joystick: forward/back and left/right, pressed beyond a third of the radius
  let id = null;
  const R = 52;
  const move = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const t = R * 0.33;
    press('KeyW', dy < -t); press('KeyS', dy > t);
    press('KeyA', dx < -t); press('KeyD', dx > t);
  };
  const release = () => {
    id = null;
    knob.style.transform = '';
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) press(k, false);
  };
  stick.addEventListener('pointerdown', (e) => { id = e.pointerId; stick.setPointerCapture(id); move(e); e.stopPropagation(); e.preventDefault(); });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  stick.addEventListener('pointerup', release);
  stick.addEventListener('pointercancel', release);
  for (const b of root.querySelectorAll('button')) {
    const code = b.dataset.key;
    const on = (e) => { press(code, true); b.classList.add('on'); b.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); };
    const off = () => { press(code, false); b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const sync = () => { root.dataset.mode = getMode(); requestAnimationFrame(sync); };
  sync();
  return root;
}

// Lower the render resolution when frames get slow and raise it back when there is headroom.
export class DynamicResolution {
  constructor(renderer, composer, max) {
    this.renderer = renderer;
    this.composer = composer;
    this.max = max;
    this.ratio = max;
    this.acc = 0;
    this.n = 0;
  }

  update(dt) {
    this.acc += dt; this.n++;
    if (this.acc < 2.0) return;
    const fps = this.n / this.acc;
    this.acc = 0; this.n = 0;
    let r = this.ratio;
    if (fps < 26) r = Math.max(0.55, r - 0.1);
    else if (fps > 48) r = Math.min(this.max, r + 0.05);
    if (Math.abs(r - this.ratio) > 1e-3) {
      this.ratio = r;
      this.renderer.setPixelRatio(r);
      this.renderer.setSize(innerWidth, innerHeight, false);
      if (this.composer) { this.composer.setPixelRatio(r); this.composer.setSize(innerWidth, innerHeight); }
      console.info('[app] render scale', r.toFixed(2), 'at', fps.toFixed(0), 'fps');
    }
  }
}
