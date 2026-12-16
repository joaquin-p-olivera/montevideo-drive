import assert from 'node:assert/strict';
import test from 'node:test';
import { DynamicResolution } from '../src/frame-budget.js';
import { FramePacer } from '../src/frame-pacer.mjs';

function replay(limit, ultra=true, ratio=1) {
  const changes=[];
  const budget=new DynamicResolution({
    getPixelRatio:()=>ratio,
    setPixelRatio:r=>{ ratio=r; },
  }, {
    setPixelRatio:r=>{
      assert.equal(r,ratio);
      changes.push(r);
    },
  },2,ultra);
  return {
    changes, budget,
    feed(frames,dt) {
      for (let i=0; i<frames; ++i) budget.update(dt,limit);
    },
  };
}

test('half-refresh on 59.94 Hz and an isolated shop hitch preserve sharpness', () => {
  for (const limit of [0,30,45,60]) {
    const r=replay(limit);
    r.feed(90,2/59.94);
    r.feed(1,.847);
    r.feed(90,2/59.94);
    assert.deepEqual(r.changes,[]);
    assert.equal(r.budget.pressure,false);
  }
});

test('Eco tolerates scheduling jitter, cuts under load and releases pressure at the cap', () => {
  const r=replay(30);
  // Fifteen minutes of synthetic 29 FPS intervals.
  r.feed(15*60*29,1/29);
  assert.deepEqual(r.changes,[]);
  assert.equal(r.budget.pressure,false);
  r.feed(17,1/17);
  assert.equal(r.budget.pressure,true);
  assert.equal(r.changes.length,1);
  assert.ok(r.changes[0]<1);
  r.feed(90,2/59.94);
  assert.equal(r.budget.pressure,false);
  // Even if the clock reports spare headroom, don't supersample in Eco.
  r.feed(600,1/60);
  assert.equal(r.changes.length,1);
});

test('one near miss uses cheaper passes first, repeated misses reduce pixels gently', () => {
  const r=replay(0);
  r.feed(29,1/29);
  assert.equal(r.budget.pressure,true);
  assert.deepEqual(r.changes,[]);
  r.feed(40,1/40);
  assert.equal(r.budget.pressure,false);
  r.feed(29,1/29);
  assert.deepEqual(r.changes,[]);
  r.budget.reset();
  r.feed(29,1/29);
  assert.deepEqual(r.changes,[]);
  r.feed(29,1/29);
  assert.equal(r.changes.length,1);
  assert.ok(r.changes[0]>.95 && r.changes[0]<1);
});

test('15 minutes of simulated vsync never cause resolution cuts from pacing alone', () => {
  for (const hz of [59.94,60,75,90,120,144,165]) {
    for (const limit of [30,45,60]) {
      const r=replay(limit,true,.98);
      const pacer=new FramePacer(limit);
      for (let i=0; i<15*60*hz; ++i) {
        const dt=pacer.sample(Math.round(i*10000/hz)/10);
        if (dt!==null) r.budget.update(dt,pacer.limit);
      }
      assert.equal(r.budget.pressure,false);
      if (limit===30) assert.deepEqual(r.changes,[]);
      if (limit===45) assert.deepEqual(r.changes,[1]);
      if (limit===60) {
        assert.ok(r.changes.every((v,i)=>v>(r.changes[i-1] ?? .98)));
        assert.equal(r.changes.at(-1),2);
      }
    }
  }
});

test('other capped tiers also ignore one hitch but react to sustained overload', () => {
  for (const limit of [30,45,60]) {
    const r=replay(limit,false);
    r.feed(29,1/29);
    r.feed(1,.847);
    r.feed(29,1/29);
    assert.deepEqual(r.changes,[]);
    r.budget.reset();
    r.feed(42,1/20);
    assert.deepEqual(r.changes,[.9]);
  }
});
