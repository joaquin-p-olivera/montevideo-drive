import { TaxiService } from './taxi-service.mjs';
import { createTaxiRoutes } from './taxi-routes.mjs';
import { createTaxiPassenger } from './taxi-passenger.mjs';
import { createTaxiHud } from './taxi-hud.mjs';
import { createTaxiDialogue } from './taxi-dialogue.mjs';
import { roadSampler } from './wheel-contact.js';

export function gameTaxi({ scene, ground, city, parked, car, navigation, getMode, saved, checkpoint, door }) {
  let selector, actor;
  function routes() {
    if (!selector) {
      ground.sidewalkAt ??= roadSampler({
        road_pos: city.arrays.sidewalk_pos,
        road_idx: city.arrays.sidewalk_idx,
      });
      selector = createTaxiRoutes({ ground, parked, route: navigation.route, places: navigation.places });
    }
    return selector;
  }
  const taxi = new TaxiService({ routes, navigate: navigation.select, checkpoint, door, saved });
  const dialogue = createTaxiDialogue();
  const hud = createTaxiHud({ onAction: action });

  function update(dt, collided = false) {
    const view = taxi.update(getMode(), car, dt, collided, navigation.state);
    if (view.job && !actor) actor = createTaxiPassenger({ scene, ground, car });
    actor?.update(view, dt);
    dialogue.update(view, dt);
    view.passenger = dialogue.name;
    hud.update(view);
    return view;
  }

  function action(key) {
    if (getMode() !== 'car' || navigation.open || document.getElementById('loading')) return;
    taxi.action(key, car.pos);
    update(0);
  }

  function key(code) {
    if (code === 'KeyK') action(taxi.active ? 'cancel' : 'dismiss');
    if (code === 'KeyT') action(taxi.mission.phase === 'cancelled' ? 'retry' : 'start');
  }

  return {
    key,
    update,
    get active() {
      return taxi.active;
    },
    snapshot: () => taxi.snapshot(),
    restore: () => taxi.restore(saved?.taxiTrip),
  };
}
