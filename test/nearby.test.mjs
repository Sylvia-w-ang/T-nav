import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, findRoute, nearest, search } from '../js/router.js';
import { KINDS, createSpots } from '../js/nearby.js';
for (const [id, start] of [['stg', 'BA'], ['utm', 'IB'], ['utsc', 'IC']]) test(`${id}: nearest places match real routes`, () => {
  const data = JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url))), g = buildGraph(data), byB = new Map(); for (const p of data.places) if (p.b >= 0 && !byB.has(p.b)) byB.set(p.b, p);
  const spots = createSpots(data, g, byB), from = data.places.find(p => p.key === start);
  for (const k of Object.keys(KINDS)) for (const mode of ['shortest', 'covered', 'stepfree']) {
    const all = spots.list.filter(p => p.kind === k).map(spots.ready), hits = nearest(g, from, all, mode); assert.ok(hits.length >= Math.min(all.length, 1) && hits.length >= all.length * 0.9, `${k} ${hits.length}/${all.length}`);
    for (const h of hits.slice(0, 6)) if (h.len) { const r = findRoute(g, from, h.p, mode); assert.ok(Math.abs(r.len - h.len) < 0.01 && r.minutes === h.minutes, `${k} ${h.p.n} ${r.len} ${h.len}`); }
    if (mode === 'shortest') for (let i = 1; i < hits.length; i++) assert.ok(hits[i].minutes >= hits[i - 1].minutes - 2);
  }
  assert.equal(new Set(spots.list.map(p => p.key)).size, spots.list.length);
  assert.equal(search([...data.places, ...spots.list], 'coffee')[0].kind, 'coffee'); assert.equal(search([...data.places, ...spots.list], start)[0].key, start);
});
test('the places U of T lists are on the map, once each, and nothing else crept in', () => {
  const all = JSON.parse(readFileSync(new URL('../data/overrides.json', import.meta.url)));
  for (const id of ['stg', 'utm', 'utsc']) {
    const { spots } = JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url))), food = all[id].food;
    assert.equal(spots.filter(s => s.ok).length, food.add.length, id);
    for (const [n] of food.add) assert.ok(spots.some(s => s.ok && s.n === n), `${id} ${n}`);
    assert.ok(spots.every(s => KINDS[s.k])); assert.ok(!spots.some(s => food.drop.includes(s.n) && !s.ok));
  }
});
