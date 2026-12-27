import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, nearest } from '../js/router.js';
import { KINDS, createSpots } from '../js/nearby.js';
const read = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url))), lists = read('safety');
for (const id of ['stg', 'utm', 'utsc']) test(`${id}: every emergency place is listed, described and reachable`, () => {
  const data = read(id), sf = lists[id], g = buildGraph(data), byB = new Map(); for (const p of data.places) if (p.b >= 0 && !byB.has(p.b)) byB.set(p.b, p);
  const list = createSpots(data, g, byB).list, of = k => list.filter(p => p.kind === k), spots = createSpots(data, g, byB);
  assert.equal(of('shelter').length, sf.shelter.length); assert.equal(of('office').length, 1); assert.ok(of('phone').length >= 5); assert.ok(of('aed').length >= Math.max(10, (sf.aed || []).length));
  assert.match(data.safety.line, /^\d{3}-\d{3}-\d{4}$/); assert.ok(data.safety.note);
  for (const p of list.filter(p => p.sos)) { assert.ok(p.n && p.a && p.facts.length, p.key); assert.ok(!/undefined|null|, ,/.test(p.n + p.a + p.facts), p.key); assert.ok(p.kind !== 'aed' || p.at, `${p.key} says where to look`); }
  assert.equal(of('aed').filter(p => p.lock).length, id === 'stg' ? 2 : id === 'utm' ? 3 : 0);
  const from = data.places.find(p => p.code); for (const k of Object.keys(KINDS).filter(k => KINDS[k].sos)) { const all = spots.list.filter(p => p.kind === k).map(spots.ready); assert.equal(nearest(g, from, all).length, all.length, `${id} ${k}`); }
});
