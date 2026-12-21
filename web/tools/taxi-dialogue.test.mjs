import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaxiDialogue } from '../src/taxi-dialogue.mjs';

function setup(index = 0, destination = 'Playa del Buceo') {
  const lines = [];
  const dialogue = createTaxiDialogue((name, text) => lines.push({ name, text }));
  const job = { pickup: { name: 'TaTa Express' }, dropoff: { name: destination } };
  function step(phase, dt = 0, change = {}) {
    dialogue.update({ index, phase, mode: 'car', incidents: 0, job, ...change }, dt);
  }
  return { lines, dialogue, step };
}

test('six passenger names repeat with the avatars, each requesting the selected destination', () => {
  const { lines, dialogue, step } = setup(0, 'Rivera y Arrascaeta');
  assert.equal(dialogue.name, '');
  for (const [index, name] of ['Lucía', 'Nico', 'Marta', 'Andrés', 'Vale', 'Bruno', 'Lucía'].entries()) {
    step('pickup', 0, { index });
    assert.equal(dialogue.name, name);
    step('boarding', 0, { index });
    assert.equal(lines.at(-1).name, name);
    assert.match(lines.at(-1).text, /Rivera y Arrascaeta/);
  }
  assert.equal(new Set(lines.filter((line) => line.text).map((line) => line.text)).size, 6);
});

test('one request and one goodbye across transfer phases at different frame rates', () => {
  for (const fps of [30, 144]) {
    const { step, lines } = setup();
    step('pickup');
    assert.equal(lines.length, 0);
    step('boarding');
    assert.match(lines[0].text, /hasta la playa del Buceo/);
    for (let frame = 0; frame < fps * 8; frame++) step(frame < fps * 2.5 ? 'boarding' : 'ride', 1 / fps);
    assert.equal(lines.length, 2);
    assert.equal(lines[1].text, '');
    step('exiting');
    step('complete', 2.5);
    assert.match(lines.at(-1).text, /gracias/);
    step('complete', 5);
    step('complete', 5);
    assert.equal(lines.length, 4);
    assert.equal(lines.at(-1).text, '');
  }
});

test('one-frame transfers and incident feedback', () => {
  const { step, lines } = setup(1, 'Parador de la rambla');
  step('pickup');
  step('ride', 3);
  assert.match(lines.at(-1).text, /en el parador de la rambla/);
  step('complete', 3, { incidents: 1 });
  assert.match(lines.at(-1).text, /más tranqui/);
});

test('interrupted transfers, drone, cancellation and retry clear stale captions', () => {
  const { step, lines, dialogue } = setup();
  step('boarding');
  step('pickup');
  assert.equal(lines.at(-1).text, '');
  step('boarding');
  step('ride', 0, { mode: 'drone' });
  step('ride', 0);
  assert.equal(lines.at(-1).text, '');
  step('exiting');
  step('ride');
  assert.equal(lines.at(-1).text, '');
  step('exiting');
  step('cancelled');
  assert.equal(lines.at(-1).text, '');
  step('pickup');
  step('boarding');
  assert.deepEqual(lines.at(-1), lines[0]);
  step('idle', 0, { job: null });
  assert.equal(dialogue.name, '');
  assert.equal(lines.at(-1).text, '');
});
