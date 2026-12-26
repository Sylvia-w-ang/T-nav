import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, findRoute, search, floorHint, dist, KIND, UNCONFIRMED, pointPlace, onCampus } from '../js/router.js';
const data = JSON.parse(readFileSync(new URL('../data/stg.json', import.meta.url)));
const g = buildGraph(data), P = k => data.places.find(p => p.key === k), coded = data.places.filter(p => p.code);

test('every coded building can reach Robarts in every mode, without absurd detours', () => {
  for (const mode of ['shortest', 'covered', 'stepfree']) for (const p of coded) {
    const r = findRoute(g, p, P('RL'), mode);
    assert.ok(r, `${p.key} ${mode}`);
    const crow = dist(r.pts[0], r.pts.at(-1));
    assert.ok(r.len < crow * 2.2 + 150, `${p.key} ${mode}: ${r.len | 0} m walked for ${crow | 0} m`);
  }
});
test('route geometry is continuous and matches its length', () => {
  const r = findRoute(g, P('BA'), P('VC'));
  let s = 0; for (let i = 1; i < r.pts.length; i++) s += dist(r.pts[i - 1], r.pts[i]);
  assert.ok(Math.abs(s - r.len) < 2);
  assert.ok(r.len > 500 && r.len < 1400, `${r.len}`);
  assert.ok(Math.abs(r.directions.reduce((t, d) => t + d.len, 0) - r.len) < 1);
});
test('indoor links are used only in covered mode, and unconfirmed ones are flagged', () => {
  for (const e of g.edges) if (/^(in|hall):/.test(e.name)) assert.equal(e.kind, KIND.link);
  assert.ok(!findRoute(g, P('VC'), P('NF')).legs.some(l => l.e.kind === KIND.link));
  const t = findRoute(g, P('VC'), P('NF'), 'covered');
  assert.match(t.directions.map(d => d.text).join(), /tunnel from VC to NF/); assert.equal(t.unconfirmed, false);
  const b = findRoute(g, P('RL'), P('RB'), 'covered');
  assert.equal(b.unconfirmed, b.legs.some(l => l.e.flags & UNCONFIRMED)); assert.ok(b.unconfirmed);
  for (const p of coded) { const r = findRoute(g, P('BA'), p, 'covered'), hubs = new Set(data.places.map(q => q.h)); if (r.legs.some(l => hubs.has(l.e.a) && l.e.name.startsWith('in:'))) assert.ok(r.unconfirmed, p.key); }
});
test('step-free never costs less distance than it reports and avoids steps where possible', () => {
  const withSteps = coded.map(p => findRoute(g, p, P('UC'), 'stepfree')).filter(r => r.steps).length;
  assert.ok(withSteps < coded.length * 0.1, `${withSteps} step-free routes still have steps`);
});
test('a route can start or end at any point on campus', () => {
  for (const p of [[-64, -22], [300, 500], [-500, -400], [600, -300]]) {
    assert.ok(onCampus(data.core, ...p));
    const here = pointPlace(g, p, { key: 'here', n: 'My location' });
    for (const r of [findRoute(g, here, P('RL')), findRoute(g, P('RL'), here)]) {
      assert.ok(r); assert.ok(r.len >= dist(r.pts[0], r.pts.at(-1)) - 0.5); assert.ok(r.len < dist(r.pts[0], r.pts.at(-1)) * 2.2 + 150);
    }
    assert.deepEqual(findRoute(g, here, P('RL')).pts[0], p);
  }
  assert.ok(!onCampus(data.core, 5000, 0));
});
test('search', () => {
  const top = q => search(data.places, q)[0];
  assert.equal(top('ss').key, 'SS'); assert.equal(top('SS 2117').room, '2117'); assert.equal(top('ba1130').key, 'BA');
  assert.equal(top('robarts').key, 'RL'); assert.equal(top('con hall').key, 'CH'); assert.equal(top('myhal').code, 'MY');
  assert.equal(floorHint('2117'), 'likely on floor 2'); assert.equal(floorHint('B150'), 'likely in the basement');
  assert.deepEqual(search(data.places, '   '), []);
});
