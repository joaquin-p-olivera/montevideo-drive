import assert from 'node:assert/strict';
import test from 'node:test';
import { DynamicResolution } from '../src/frame-budget.js';

function replay(initial=.55, ultra=true, max=2) {
  let ratio=initial;
  const changes=[];
  const budget=new DynamicResolution({
    getPixelRatio:()=>ratio,
    setPixelRatio:r=>{ ratio=r; },
  }, {
    setPixelRatio:r=>{
      assert.equal(r,ratio);
      changes.push(r);
    },
  },max,ultra);
  return {
    budget, changes,
    scale:()=>ratio,
    // Use the actual animation intervals, including slow frames above 50 ms.
    run(seconds,fps) {
      for (let i=0; i<seconds*fps; i++) budget.update(1/fps);
    },
  };
}

test('Ultra recovers below CSS resolution at 40 FPS and cuts promptly at 17 FPS', () => {
  const r=replay();
  r.run(8,17);
  r.run(2,40);
  assert.equal(r.changes.length,0);
  r.run(1,40);
  assert.ok(Math.abs(r.scale()-.58)<1e-6);
  r.run(5,40);
  assert.equal(r.changes.length,1);
  r.run(1,40);
  assert.ok(Math.abs(r.scale()-.61)<1e-6);
  r.run(1,17);
  assert.equal(r.scale(),.55);
  r.run(12,40);
  assert.equal(r.changes.length,3);
  r.run(3,40);
  assert.equal(r.changes.length,4);
});

test('oscillating cost or a recurrent long frame prevents upward probes', () => {
  const r=replay();
  for (let i=0; i<12; i++) {
    r.run(2,40);
    // A one-second window still averaging 40 FPS with one 64 ms stall.
    for (let n=0; n<39; n++) r.budget.update(.024);
    r.budget.update(.0641);
  }
  r.run(10,32);
  assert.equal(r.changes.length,0);
  r.run(2,40);
  r.budget.reset();
  r.run(1,40);
  assert.equal(r.changes.length,0);
});

test('a pixel-bound 40 FPS scene settles above the floor without oscillation', () => {
  const r=replay();
  for (let n=0; n<3000; n++) r.budget.update((r.scale()/.55)**2/40);
  assert.equal(r.changes.length,1);
  assert.ok(40*(.55/r.scale())**2>35);
});

test('only the fast path supersamples and non-Ultra retains its old policy', () => {
  const r=replay();
  r.run(100,40);
  assert.equal(r.scale(),1);
  r.run(3,60);
  assert.equal(r.scale(),1.05);
  const capped=replay(.55,true,.56);
  capped.run(30,40);
  assert.deepEqual(capped.changes,[.56]);
  const high=replay(.6,false);
  high.run(20,40);
  assert.equal(high.changes.length,0);
  high.run(3,60);
  assert.equal(high.scale(),.65);
});
