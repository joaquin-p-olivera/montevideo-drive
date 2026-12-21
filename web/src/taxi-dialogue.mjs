// Same six appearances, in order, as the passenger model.
const passengers = [
  [
    'Lucía',
    (place) => `Buenas, ¿me llevás hasta ${place}?`,
    'Acá está bárbaro. ¡Muchas gracias!',
    'Acá me bajo. ¡Qué susto me pegué!',
  ],
  [
    'Nico',
    (place) => `¿Me dejás en ${place}? Me esperan ahí.`,
    'Llegué justo. ¡Gracias, che!',
    'Ta, llegamos. La próxima, más tranqui.',
  ],
  [
    'Marta',
    (place) => `Voy hasta ${place}, por favor.`,
    'Qué lindo viaje. Que tengas buen turno.',
    'Por acá está bien. Andá con cuidado, ¿sí?',
  ],
  [
    'Andrés',
    (place) => `¿Vamos hasta ${place}? Voy medio justo de hora.`,
    'Acá nomás, gracias. ¡Que andes bien!',
    'Era por acá. Mejor llegar un poco tarde, ¿no?',
  ],
  [
    'Vale',
    (place) => `Hola, ¿me arrimás hasta ${place}?`,
    '¡Ahí está mi amiga! Me bajo acá, gracias.',
    'Acá me quedo. Preciso un poco de aire.',
  ],
  [
    'Bruno',
    (place) => `Gracias por parar. Voy hasta ${place}.`,
    'Impecable, de acá sigo a pie. ¡Gracias!',
    'Pa, qué viaje movido. Me bajo por acá.',
  ],
];

function spokenPlace(name) {
  return name
    .replace(/^(Playa|Plaza|Panadería|Heladería|Galería|Parada)\b/, (word) => 'la ' + word.toLowerCase())
    .replace(/^(Parador|Paseo)\b/, (word) => 'el ' + word.toLowerCase());
}

const CSS = `
#taxi-dialogue {
  position:fixed; left:50%; transform:translateX(-50%); bottom:80px;
  width:max-content; max-width:min(550px,100vw - 560px); padding:9px 16px;
  font:550 clamp(15px,1.1vw,18px)/1.4 system-ui,sans-serif; text-align:center;
  text-wrap:balance; overflow-wrap:anywhere; color:#fff;
  background:#08121eeb; border:1px solid #ffffff21; border-radius:10px;
  box-shadow:0 3px 14px #0003; pointer-events:none;
}
#taxi-dialogue strong {color:#ffcf33; font-weight:750; margin-right:.5em}
#diagnostics:not([hidden]) ~ #taxi-dialogue {left:calc(50% - 40px);max-width:min(550px,100vw - 630px)}
#loading ~ #taxi-dialogue, body:has(#city-map[open]) #taxi-dialogue {display:none}
@media (max-width:850px) {
  #taxi-dialogue {max-width:calc(100vw - 420px);padding:8px 10px}
  #diagnostics:not([hidden]) ~ #taxi-dialogue {left:calc(50% - 58px);max-width:calc(100vw - 540px)}
}
`;

function createCaption() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const caption = document.createElement('div');
  caption.id = 'taxi-dialogue';
  caption.setAttribute('role', 'status');
  caption.hidden = true;
  const speaker = document.createElement('strong');
  const words = document.createElement('span');
  caption.append(speaker, words);
  document.body.append(caption);

  // Keep clear of a multi-line interaction prompt without measuring each frame.
  const hint = document.getElementById('interaction');
  if (hint)
    new ResizeObserver(() => {
      caption.style.bottom = Math.max(80, 36 + hint.offsetHeight) + 'px';
    }).observe(hint);

  return (name, text) => {
    caption.hidden = !text;
    speaker.textContent = name;
    words.textContent = text;
  };
}

export function createTaxiDialogue(render = createCaption()) {
  let passenger,
    previous,
    trip,
    remaining = 0;
  function clear() {
    if (remaining > 0) render('', '');
    remaining = 0;
  }
  function say(text) {
    remaining = Math.max(3.5, text.length / 14);
    render(passenger[0], text);
  }

  return {
    get name() {
      return passenger?.[0] ?? '';
    },
    update({ phase, job, index, incidents, mode }, dt) {
      passenger = job ? passengers[index % passengers.length] : null;
      if (trip !== index) {
        clear();
        trip = index;
        previous = undefined;
      }
      const before = previous;
      previous = phase;
      if (!passenger || mode !== 'car' || phase === 'idle' || phase === 'pickup' || phase === 'cancelled') {
        clear();
        return;
      }
      // A transfer can span several frames or finish in one. Keep one
      // caption across boarding → ride and exiting → complete.
      if (phase !== before) {
        if (phase === 'boarding' || (phase === 'ride' && before === 'pickup')) {
          say(passenger[1](spokenPlace(job.dropoff.name)));
          return;
        }
        if (phase === 'exiting' || (phase === 'complete' && before === 'ride')) {
          say(passenger[incidents > 0 ? 3 : 2]);
          return;
        }
        if (phase === 'ride' && before === 'exiting') clear();
      }
      if (remaining > 0 && dt > 0) {
        if (dt >= remaining) clear();
        else remaining -= dt;
      }
    },
  };
}
