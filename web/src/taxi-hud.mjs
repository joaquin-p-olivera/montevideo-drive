// Dedicated desktop controls. The keyboard bindings stay in the game loop.
const CSS = `
#taxi-hud {
  --gold:#ffcf33; --muted:#baccdb;
  position:fixed; top:var(--taxi-top,82px); left:12px; width:fit-content;
  color:#f5f8fa; background:#101b28f5; border:1px solid #bbd9ef45;
  box-shadow:0 4px 18px #07132150; border-radius:13px; overflow:hidden;
  font:600 13px/1.3 system-ui,sans-serif; font-variant-numeric:tabular-nums;
}
#taxi-hud[hidden], #taxi-hud [hidden], #loading ~ #taxi-hud, body:has(#city-map[open]) #taxi-hud { display:none }
#taxi-hud button {
  display:flex; gap:7px; align-items:center; justify-content:center; cursor:pointer;
  background:#24374a; color:inherit; font:inherit; padding:6px 9px;
  border-radius:8px; border:1px solid #90bad13d;
}
#taxi-hud button:hover { background:#344d65 }
#taxi-hud button:focus-visible { outline:2px solid #fff; outline-offset:-3px }
#taxi-hud kbd {
  display:grid; place-items:center; min-width:18px; height:18px; border-radius:4px;
  font:700 12px/1 system-ui,sans-serif; background:#ffffff14; border:1px solid #ffffff30;
}
#taxi-hud .tx-launch { border:0; padding:8px 12px; border-radius:12px; background:transparent; font-size:14px }
#taxi-hud .tx-launch:hover { background:#263c52 }
#taxi-hud svg { width:28px; height:24px; color:var(--gold); flex:none }
#taxi-hud .tx-launch kbd, #taxi-hud .tx-primary { color:#131f2b; background:var(--gold) }
#taxi-hud .tx-primary:hover { background:#ffdc65 }
#taxi-hud .tx-primary kbd { background:#fff4; border-color:#523f1947 }
#taxi-hud .tx-card { width:266px; max-width:calc(100vw - 350px) }
#taxi-hud header, #taxi-hud footer { display:flex; align-items:center; gap:7px; padding:9px 12px }
#taxi-hud header { background:#1a2a3a; border-bottom:1px solid #ffffff1a; font-size:14px }
#taxi-hud .tx-balance { margin-left:auto; color:var(--muted); font-size:12px }
#taxi-hud .tx-balance b { color:#fff; margin-left:3px }
#taxi-hud .tx-body { padding:10px 13px 0; overflow-wrap:anywhere }
#taxi-hud .tx-step { display:block; color:var(--gold); font-size:12px; font-weight:650 }
#taxi-hud .tx-goal { display:block; font-size:16px; font-weight:700; margin-top:3px; letter-spacing:-.02em }
#taxi-hud .tx-hint { margin:5px 0 0; font-weight:500; color:var(--muted) }
#taxi-hud .tx-error { color:#ffb59e }
#taxi-hud .tx-meter { margin-top:9px; height:4px; background:#425263; border-radius:3px; overflow:hidden }
#taxi-hud .tx-meter div { height:100%; background:var(--gold); transform-origin:left }
#taxi-hud footer { font-size:12px; padding-bottom:11px; justify-content:space-between }
#taxi-hud .tx-primary { flex:1 }
#taxi-hud .tx-fare { color:var(--muted) }
#taxi-hud .tx-fare b { margin-left:4px; color:#fff; font-size:14px }
#taxi-hud[data-phase=complete] .tx-goal { color:#85e5bc; font-size:22px }
@media (max-height:670px) {
  #taxi-hud header, #taxi-hud footer { padding:6px 10px }
  #taxi-hud .tx-body { padding:7px 10px 0 }
  #taxi-hud .tx-goal { font-size:14px }
}
`;

const taxi = `<svg viewBox="0 0 32 26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
  <path d="M12 6l1-4h6l1 4M5 12l2-5q.4-1 2-1h14q1.6 0 2 1l2 5 2 3v6H3v-6l2-3H1m26 0h4M5 12h22M5 21v3h3v-3m16 0v3h3v-3M7 16l3 1m12 0 3-1"/>
  <path d="M13 15h2v2h-2zm2 2h2v2h-2zm2-2h2v2h-2z" fill="currentColor" stroke="none"/>
</svg>`;

const amount = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 0 });
const money = (n) => '$ ' + amount.format(n || 0);

export function createTaxiHud({ onAction }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const hud = document.createElement('section');
  hud.id = 'taxi-hud';
  hud.setAttribute('aria-label', 'Servicio de taxi');
  hud.hidden = true;
  hud.innerHTML = `
    <button class="tx-launch" data-action="start" type="button" aria-label="Iniciar viaje de taxi" aria-keyshortcuts="T">
      ${taxi}<kbd>T</kbd> Taxi
    </button>
    <div class="tx-card" hidden>
      <header>${taxi} Taxi <span class="tx-balance">Saldo <b></b></span></header>
      <div class="tx-body">
        <div role="status" aria-atomic="true">
          <span class="tx-step"></span><strong class="tx-goal"></strong><p class="tx-hint"></p>
        </div>
        <div class="tx-meter" hidden><div></div></div>
      </div>
      <footer>
        <span class="tx-fare">Tarifa <b></b></span>
        <button class="tx-primary" type="button" aria-keyshortcuts="T"><kbd>T</kbd><span></span></button>
        <button class="tx-secondary" type="button" aria-keyshortcuts="K"><kbd>K</kbd><span></span></button>
      </footer>
    </div>`;
  document.body.append(hud);
  // The top bar wraps after resizing or switching quality. Measure only
  // when it changes size, never in the driving loop.
  const top = document.getElementById('top');
  if (top)
    new ResizeObserver(() => {
      hud.style.setProperty('--taxi-top', Math.ceil(top.getBoundingClientRect().bottom) + 10 + 'px');
    }).observe(top);
  const get = (name) => hud.querySelector('.tx-' + name);
  const launch = get('launch'),
    card = get('card'),
    balance = get('balance b');
  const step = get('step'),
    goal = get('goal'),
    hint = get('hint');
  const meter = get('meter'),
    fare = get('fare');
  const primary = get('primary'),
    secondary = get('secondary');
  hud.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.hidden || hud.hidden) return;
    button.blur();
    onAction(button.dataset.action);
  });

  let last, percent;
  function update(view) {
    if (view.mode !== 'car') {
      if (!hud.hidden) hud.hidden = true;
      return;
    }
    if (hud.hidden) hud.hidden = false;
    const { phase, job, error, near, stopped, passenger, balance: cash, quote, reward, trips } = view;
    const waiting = phase === 'boarding' || phase === 'exiting';
    if (waiting) {
      const progress = Math.round(Math.max(0, Math.min(1, view.progress || 0)) * 100);
      if (progress !== percent) {
        percent = progress;
        meter.firstElementChild.style.transform = 'scaleX(' + progress / 100 + ')';
      }
    }
    // Snapshot primitive state rather than retaining the mutable mission.
    if (
      last &&
      last.phase === phase &&
      last.job === job &&
      last.near === near &&
      last.stopped === stopped &&
      last.error === error &&
      last.passenger === passenger &&
      last.cash === cash &&
      last.quote === quote &&
      last.reward === reward &&
      last.trips === trips
    )
      return;
    last = { phase, job, near, stopped, error, passenger, cash, quote, reward, trips };
    hud.dataset.phase = phase;
    const idle = phase === 'idle' && !error;
    launch.hidden = !idle;
    card.hidden = idle;
    if (idle) return;

    const done = phase === 'complete',
      cancelled = phase === 'cancelled';
    const ended = done || cancelled || phase === 'idle';
    const pickup = phase === 'pickup' || phase === 'boarding';
    const person = passenger || 'tu pasajero';
    balance.textContent = money(cash);
    fare.hidden = ended;
    if (!ended) fare.lastElementChild.textContent = money(quote);
    meter.hidden = !waiting || !!error;
    primary.hidden = !ended;
    primary.dataset.action = cancelled ? 'retry' : 'start';
    primary.lastElementChild.textContent = done ? 'Siguiente' : 'Reintentar';
    secondary.dataset.action = ended ? 'dismiss' : 'cancel';
    secondary.lastElementChild.textContent = ended ? 'Cerrar' : 'Cancelar';
    hint.classList.toggle('tx-error', !!error);
    if (done) {
      step.textContent = 'Viaje ' + trips + ' completado';
      goal.textContent = '+ ' + money(reward);
      hint.textContent =
        error ||
        (reward > quote
          ? 'Tarifa ' + money(quote) + ' · Extra ' + money(reward - quote)
          : 'Tarifa sin bonificación');
    } else if (ended) {
      step.textContent = 'Servicio de taxi';
      goal.textContent = cancelled ? 'Viaje cancelado' : 'Viaje no disponible';
      hint.textContent = error || 'Podés volver a intentarlo.';
    } else {
      step.textContent = pickup ? '1 de 2 · Recogé a ' + person : '2 de 2 · Llevá a ' + person;
      goal.textContent = (pickup ? job.pickup : job.dropoff).name;
      hint.textContent =
        error ||
        (waiting
          ? (pickup ? 'Subiendo' : 'Bajando') + ' · Mantené el auto quieto'
          : near
            ? stopped
              ? 'Mantené el auto quieto'
              : 'Frená hasta detenerte'
            : pickup
              ? 'Detenete en el punto de recogida'
              : 'Detenete en el destino');
    }
  }
  return { update };
}
