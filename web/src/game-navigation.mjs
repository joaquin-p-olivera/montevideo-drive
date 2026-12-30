import { pereyraNetwork } from './pereyra-network.mjs';
import { navigationNetwork } from './navigation-network.mjs';
import { buildPlaces } from './navigation-places.mjs';
import { createRouter } from './navigation-router.mjs';
import { crossingPaths } from './pedestrian-crossings.mjs';
import { Navigation } from './navigation.mjs';
import { createNavigationHud } from './navigation-hud.mjs';
import { createCityMap } from './city-map.mjs';

// A drone over a parked car is only a spectator. Otherwise C will drop
// the driver near the drone, so preview a driving route from there.
export function gameNavigation({ ground, city, props, car, drone, foot, launch, getMode, onPick, pause }) {
  const network = navigationNetwork(pereyraNetwork(props.network ?? []));
  const places = buildPlaces(props, city, ground);
  const crossings = crossingPaths(props.lights ?? [], ground, city.arrays);
  const paths = [...(props.walkways ?? []), ...crossings.map((path) => path.pts)];
  const route = createRouter(network, paths, ground);
  const gps = new Navigation(route);
  const origin = () => (car.parked ? foot.walker : getMode() === 'car' ? car : launch());
  const travel = () => (car.parked ? 'walk' : 'car');
  let map,
    open = false,
    previous;
  const hud = createNavigationHud({ ground, network, places, onPick, onOpen: show });

  function view(mode) {
    const player = mode === 'walk' ? foot.walker : mode === 'car' ? car : drone;
    const yaw = mode === 'walk' ? foot.camera.yaw : mode === 'car' ? car.heading : drone.yaw;
    return { pos: player.pos, yaw, mode, parked: car.parked ? car.pos : null, nav: gps.state };
  }

  function mapView() {
    if (getMode() !== 'drone') return view(getMode());
    const player = origin();
    if (car.parked) return { ...view('walk'), mode: 'drone' };
    return { ...view('drone'), pos: player.pos, yaw: player.yaw };
  }

  function select(dest) {
    if (dest) gps.setDestination(dest, origin().pos, travel());
    else gps.clear();
    previous = origin();
    refresh(0);
  }

  function refresh(dt) {
    const player = origin();
    if (player !== previous && gps.state.destination) {
      gps.setDestination(gps.state.destination, player.pos, travel());
    } else gps.update(player.pos, travel(), dt);
    // Taxi owns its stop until boarding or drop-off completes.
    if (gps.state.status === 'arrived' && !gps.state.destination?.taxi) gps.clear();
    previous = player;
    hud.update(view(getMode()));
    if (open) map.update(mapView());
  }

  function show() {
    if (open || document.getElementById('loading')) return;
    map ??= createCityMap({
      ground,
      network,
      places,
      onDestination: select,
      onClear: () => select(null),
      onClose: close,
    });
    pause(true);
    refresh(0);
    open = true;
    map.open(mapView());
  }

  function close() {
    if (!open) return;
    open = false;
    map.close();
    pause(false);
  }

  return {
    show,
    close,
    select,
    refresh,
    route,
    places,
    get open() {
      return open;
    },
    get state() {
      return gps.state;
    },
  };
}
