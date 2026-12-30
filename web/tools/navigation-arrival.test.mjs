import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { navigationState } from '../src/babylon/navigation-state.js';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';

// Capture the view passed to the HUD without requiring a browser canvas.
const hook = registerHooks({
  load(url, context, next) {
    if (!url.endsWith('/navigation-hud.mjs')) return next(url, context);
    return {
      format: 'module',
      shortCircuit: true,
      source:
        'export const streetName=null,buildTerrainLayer=null,createNavigationHud = ({onPick}) => ({update: onPick});',
    };
  },
});
const { gameNavigation } = await import('../src/game-navigation.mjs');
hook.deregister();
const asset = (name) => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);

function trip(mode) {
  const pos = { x: -67.6, y: 156.94, heading: 0 };
  let walking = mode === 'walk',
    view;
  const state = navigationState({
    pilot: { actors: { vehicles: [] }, start: { shape: 'sedan' } },
    drive: { state: () => pos },
    explore: {
      state: () => ({ mode: walking ? 'walk' : 'drive', heading: 0 }),
      walker: () => (walking ? { pos } : null),
    },
  });
  const nav = gameNavigation({
    ...state,
    city,
    ground,
    props,
    onPick: (v) => {
      view = v;
    },
  });
  function move(p) {
    Object.assign(pos, p);
    state.sample();
    nav.refresh(0.1);
  }
  const beach = nav.places.find((p) => p.id === 'playa');
  return {
    nav,
    beach,
    move,
    view: () => view,
    toggle() {
      walking = !walking;
      move(pos);
    },
  };
}

for (const mode of ['car', 'walk']) {
  test('free GPS clears at the Playa del Buceo endpoint in ' + mode, () => {
    const { nav, beach, move, view, toggle } = trip(mode);
    nav.select(beach);
    assert.equal(nav.state.status, 'active');
    const path = structuredClone(nav.state.points);
    const end = path.at(-1);
    const gap = Math.hypot(end.x - beach.x, end.y - beach.y);
    if (mode === 'car') assert.ok(gap > 9);
    else assert.ok(gap < 1.8);
    path.forEach(move);
    assert.equal(view().nav.status, 'idle');
    assert.equal(view().nav.destination, null);
    assert.deepEqual(view().nav.points, []);
    nav.select(nav.places.find((p) => p.id === 'rivera-solano'));
    assert.equal(nav.state.status, 'active');
    nav.select(beach);
    assert.equal(nav.state.status, 'idle');
    move({ x: end.x + 25 });
    toggle();
    assert.equal(nav.state.status, 'idle');
    assert.equal(nav.state.destination, null);
  });
}

test('a taxi stop stays available to the fare service after arrival', () => {
  const { nav, beach, move } = trip('car');
  nav.select({ ...beach, taxi: true });
  structuredClone(nav.state.points).forEach(move);
  assert.equal(nav.state.status, 'arrived');
  assert.equal(nav.state.destination.taxi, true);
});
