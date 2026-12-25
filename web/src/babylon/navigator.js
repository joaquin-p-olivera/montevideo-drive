import { gameNavigation } from '../game-navigation.mjs';
import { gameTaxi } from '../game-taxi.mjs';
import { navigationSave, navigationState } from './navigation-state.js';
import { renderTaxi } from './taxi-render.js';
import { vehicleShape } from './vehicles.js';

function mount() {
  const box = document.createElement('section');
  box.id = 'mapbox';
  box.setAttribute('aria-label', 'Navegación');
  box.innerHTML = '<canvas id="minimap"></canvas>';
  document.body.append(box);
  const style = document.createElement('style');
  // Isolate the navigation and taxi widgets from babylon.html's lab chrome.
  style.textContent = `
    body.integral #mapbox {position:fixed;right:20px;bottom:108px}
    #mapbox canvas {cursor:crosshair}
    #mapbox span,#taxi-hud span,#taxi-hud strong,#city-map span,#city-map small,
    #taxi-dialogue span,#taxi-dialogue strong {
      position:static;background:transparent;border:0;padding:0;color:inherit;margin-left:0
    }
    #city-map header,#city-map footer,#taxi-hud header,#taxi-hud footer {
      position:static;pointer-events:auto;max-width:none;flex-wrap:nowrap
    }
    #city-map header,#city-map footer {display:block}
    #city-map header small {display:block}
    body.integral #taxi-hud {left:20px}
    body:is(.clean,.testing) :is(#mapbox,#taxi-dialogue,#taxi-hud),
    body:has(#options[open]) #mapbox {display:none}
    @media(max-height:640px){
      body.integral #mapbox {--size:150px;bottom:100px;top:auto}
    }
  `;
  document.head.append(style);
  const header = document.querySelector('body > header');
  if (header) header.id = 'top';
}

export function createNavigator({ pilot, scene, drive, explore }) {
  const { city, ground, props } = pilot;
  const params = new URLSearchParams(location.search);
  const save = pilot.session?.save ?? navigationSave(params);
  const state = navigationState({ pilot, drive, explore });
  const { car, getMode } = state;
  mount();

  let taxi,
    suspended = false,
    render,
    lastDestination;
  const passengers = new Map();
  const stage = {
    add(...nodes) {
      for (const node of nodes) passengers.set(node.name, node);
    },
    getObjectByName(name) {
      return passengers.get(name);
    },
  };
  const navigation = gameNavigation({
    ...state,
    city,
    ground,
    props,
    onPick(x, y) {
      if (!taxi.active && !suspended) explore.pick(x, y);
    },
    // The host stops physics while navigation.open, even if already paused.
    pause(on) {
      pilot.session?.pause?.(on);
      if (!on) checkpoint();
    },
  });

  function checkpoint() {
    if (suspended || !taxi || (pilot.session && !pilot.session.started)) return;
    const destination = navigation.state.destination;
    state.sample();
    const stored = save.write({
      mode: 'car',
      car: { ...car.pos, heading: car.heading },
      vehicle: vehicleShape(pilot.start.shape),
      hour: null,
      quality: 'high',
      weather: 'wet',
      ...(pilot.session
        ? {
            ...explore.snapshot(),
            hour: pilot.session.hour,
            weather: pilot.session.weather,
            quality: pilot.session.quality,
          }
        : {}),
      destination: taxi.active ? null : destination,
      ...taxi.snapshot(),
    });
    lastDestination = destination;
    return stored;
  }
  taxi = gameTaxi({
    scene: stage,
    city,
    // Check pickup and drop-off clearance against the same solids as driving.
    ground: drive.car.ground,
    car,
    parked: pilot.actors.parkedBodies.map(({ x, y, heading }) => [x, y, ground.heightAt(x, y), heading]),
    navigation,
    getMode,
    saved: save.saved,
    checkpoint,
    door: (entering) => pilot.session?.sound?.door(entering),
  });
  if (save.saved?.taxiTrip) taxi.restore();
  else if (save.saved?.destination) navigation.select(save.saved.destination);

  function update(dt) {
    if (suspended || navigation.open) return;
    const collision = state.sample();
    navigation.refresh(dt);
    taxi.update(dt, collision);
    if (!render && passengers.size) render = renderTaxi(scene, stage);
    render?.();
    if (lastDestination !== navigation.state.destination) checkpoint();
  }

  function reset() {
    if (suspended) return;
    state.sample();
    if (navigation.state.destination) navigation.select(navigation.state.destination);
    update(0);
  }

  function key(e) {
    if (suspended || e.altKey || e.ctrlKey || e.metaKey) return false;
    const { code } = e;
    if (navigation.open) {
      if (!e.repeat && (code === 'KeyM' || code === 'Escape')) {
        e.preventDefault();
        navigation.close();
      }
      // Leave default pan, zoom, tab and button activation to the dialog.
      return true;
    }
    if (document.querySelector('#report')?.open) return false;
    if (taxi.active && (code === 'KeyF' || code === 'KeyC')) return true;
    if (!['KeyM', 'KeyT', 'KeyK'].includes(code)) return false;
    if (!e.repeat) {
      state.sample();
      if (code === 'KeyM') navigation.show();
      else taxi.key(code);
    }
    return true;
  }

  function suspend(on) {
    suspended = on;
    if (on) render?.(true);
    else reset();
  }
  update(0);
  return {
    key,
    update,
    reset,
    suspend,
    checkpoint,
    get active() {
      return taxi.active;
    },
    get open() {
      return navigation.open;
    },
    get state() {
      return navigation.state;
    },
  };
}
