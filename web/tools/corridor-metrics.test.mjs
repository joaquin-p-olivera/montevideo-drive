import assert from 'node:assert/strict';
import test from 'node:test';
import { CorridorMetrics } from '../src/corridor/metrics.mjs';

function sector(owner, overrides={}) {
  return {owner, ready:true, groundReady:true, driveReady:true, downloadedFiles:7,
    downloadedBytes:5400, cancelled:1, disposed:2, pending:[], residentAndReservedBytes:2048,
    memory:{peak:{bytes:4096,unknownTextures:0}}, ...overrides};
}

test('intervals exclude pause resets, retain stalls and use nearest-rank p95',()=>{
  const m=new CorridorMetrics(), s=sector('x-1_y7');
  m.sample(0,s);
  assert.equal(m.snapshot().owner,s.owner);
  for (const dt of [NaN,-1,Infinity]) m.sample(dt,s);
  for (let i=0;i<19;i++) m.sample(1/30,s);
  m.sample(.31,s);
  m.sample(0,s);
  const a=m.snapshot();
  assert.equal(a.frames,20);
  assert.equal(a.fps,21.2);
  assert.equal(a.p95Ms,33.3);
  assert.equal(a.maxMs,310);
  assert.equal(a.stalls70,1);
  m.sample(.07,s);
  assert.equal(m.snapshot().p95Ms,70);
  assert.equal(m.snapshot().stalls70,2);
});

test('crossings keep their first-frame layer status, including return trips and holds',()=>{
  const m=new CorridorMetrics(), a=sector('x-1_y7'), b=sector('x0_y7');
  m.sample(0,a);
  m.sample(.02,a,{blocked:true});
  m.sample(.03,a,{blocked:true});
  m.sample(.04,{...b, ready:false, driveReady:false});
  m.sample(.05,b);
  m.sample(.06,b,{blocked:true});
  m.sample(.01,a);
  const r=m.snapshot();
  assert.equal(r.crossings,2);
  assert.equal(r.readyCrossings,1);
  assert.equal(r.groundReadyCrossings,2);
  assert.equal(r.driveReadyCrossings,1);
  assert.equal(r.blocks,2);
  assert.equal(r.blockedMs,110);
  assert.equal(r.owner,a.owner);
});

test('resource peaks and cumulative counters survive unloading without double counting',()=>{
  const m=new CorridorMetrics();
  const busy=sector('x-2_y7',{pending:['a','b'],residentAndReservedBytes:8096,
    memory:{peak:{bytes:16384,unknownTextures:1}}});
  m.sample(.1,busy);
  m.sample(.1,busy);
  m.sample(.1,sector('x-1_y7',{disposed:6}));
  const r=m.snapshot();
  assert.equal(r.downloads,7);
  assert.equal(r.downloadBytes,5400);
  assert.equal(r.peakMemoryBytes,16384);
  assert.equal(r.peakReservedBytes,8096);
  assert.equal(r.peakUnknownTextures,1);
  assert.equal(r.peakPending,2);
  assert.equal(r.cancelled,1);
  assert.equal(r.disposed,6);
});

test('CSV checkpoints are cumulative, bounded and independent of reads',()=>{
  const m=new CorridorMetrics(), s=sector('x0_y7');
  for(let i=0;i<300;i++) m.sample(1/30,s);
  const checkpoint=m.csv();
  assert.equal(checkpoint.split('\r\n').length,2);
  assert.equal(m.csv(),checkpoint);
  m.sample(.05,sector('x1_y7'));
  m.sample(.05,s);
  m.sample(.05,s);
  const rows=m.csv().split('\r\n').map(row=>row.split(','));
  assert.equal(rows.length,5);
  for (const row of rows) assert.equal(row.length,rows[0].length);
  assert.deepEqual(rows.map(r=>r[rows[0].indexOf('cruces')]),['cruces','0','1','2','2']);
  for(let i=0;i<1000;i++) m.sample(.04,sector('x'+i+'_y7'));
  assert.equal(m.csv().split('\r\n').length,721);
  assert.equal(m.snapshot().crossings,1001);
  m.reset();
  assert.deepEqual(m.snapshot(),new CorridorMetrics().snapshot());
});
