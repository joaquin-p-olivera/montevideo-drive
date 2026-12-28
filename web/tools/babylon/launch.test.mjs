import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, gameURL, recoveryURL } from '../../public/launch.mjs';
const root = 'https://example.org/montevideo-drive/?quality=ultra&weather=wet&hour=20#camera';
test('the game preserves Pages subpaths and bookmarks on both Babylon backends', () => {
  const play = new URL(gameURL(root, true));
  assert.equal(play.pathname, '/montevideo-drive/play.html');
  assert.equal(play.searchParams.get('weather'), 'wet');
  assert.equal(play.hash, '#camera');
  assert.ok(!play.searchParams.has('renderer'));
  for (const renderer of ['webgl', 'three']) {
    play.searchParams.set('renderer', renderer);
    assert.equal(gameURL(play, true), gameURL(root, false));
  }
});
test('missing WebGPU and failed startup each choose WebGL 2 at most once', async () => {
  for (const [gpu, ok, sequence] of [
    [true, true, [false]],
    [true, false, [false, true]],
    [false, false, [true]],
    [false, true, [true]],
  ]) {
    const seen = [],
      errors = [];
    const visit = (url) =>
      boot(
        url,
        gpu,
        async () => ({
          startGame(gl) {
            seen.push(gl);
            if (!ok) throw Error('startup');
          },
        }),
        visit,
        (e) => errors.push(e)
      );
    await visit(gameURL(root, gpu));
    assert.deepEqual(seen, sequence);
    assert.equal(errors.length, +!ok);
  }
});

test('empty frames use basic WebGPU, then basic WebGL once, preserving the saved-game URL', () => {
  const play = gameURL(root, true).replace('quality=ultra', 'quality=ultra&spatial=1&fps=30');
  const retry = recoveryURL(play, false);
  assert.equal(new URL(retry).searchParams.has('renderer'), false);
  const last = recoveryURL(retry, false);
  assert.equal(recoveryURL(last, true), null);
  assert.equal(new URL(last).searchParams.get('renderer'), 'webgl');
  for (const url of [retry, last, recoveryURL(play, false, true), recoveryURL(gameURL(play, false), true)]) {
    const next = new URL(url);
    assert.equal(next.hash, '#camera');
    assert.equal(next.searchParams.get('stability'), '0');
    assert.equal(next.searchParams.get('temporal'), '0');
    for (const [key, value] of new URL(play).searchParams) assert.equal(next.searchParams.get(key), value);
  }
  assert.equal(new URL(recoveryURL(play, false, true)).searchParams.get('renderer'), 'webgl');
});

test('Solano preserves the original failure and never tries WebGL', async () => {
  for (const params of ['pair=solano', 'pair=solano&solano=1', 'solano=1&manual=1']) {
    const url = 'https://example.org/play.html?test=1&' + params;
    const error = Error('lost device');
    const load = async () => ({
      startGame(gl) {
        assert.equal(gl, false);
        throw error;
      },
    });
    await boot(url, true, load, assert.fail, (e) => assert.equal(e, error));
    await boot(url, false, assert.fail, assert.fail, (e) => assert.match(e.message, /WebGPU/));
  }
});

test('Solano repairs old compatibility links once without losing the second pass', async () => {
  const url = 'https://example.org/play.html?test=1&route=rivera&pair=solano&solano=0&resumePair=1';
  const visits = [];
  const visit = (current) =>
    boot(
      current,
      true,
      async () => ({ startGame: (gl) => visits.push(gl) }),
      (target) => {
        assert.equal(target, url);
        assert.equal(visits.length, 0);
        visits.push(target);
        return visit(target);
      },
      assert.fail
    );
  await visit(url + '&renderer=webgl&stability=0&temporal=0');
  assert.deepEqual(visits, [url, false]);
});
