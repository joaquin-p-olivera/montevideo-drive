import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseGame, gameURL } from '../../public/launch.mjs';

test('desktop uses WebGPU and explicit fallback cannot loop on Pages', () => {
  const origin = new URL('https://example.org/montevideo-drive/?quality=ultra&weather=wet');
  assert.ok(chooseGame(origin.searchParams, true, false));
  assert.ok(!chooseGame(origin.searchParams, false, false));
  assert.ok(!chooseGame(origin.searchParams, true, true));
  const play = new URL(gameURL(origin, true));
  assert.equal(play.pathname, '/montevideo-drive/play.html');
  const fallback = new URL(gameURL(play, false));
  assert.equal(fallback.pathname, '/montevideo-drive/');
  assert.equal(fallback.searchParams.get('weather'), 'wet');
  assert.ok(!chooseGame(fallback.searchParams, true, false));
  assert.ok(chooseGame(new URLSearchParams('weather=cloudy'), true, false));
  for (const query of ['test=1', 'riveraLab=all', 'renderer=three', 'quality=low', 'weather=unknown'])
    assert.ok(!chooseGame(new URLSearchParams(query), true, false));
});
