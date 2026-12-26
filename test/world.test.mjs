import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, findRoute, KIND } from '../js/router.js';
import { createWorld, pointAt } from '../js/controls.js';
const data = JSON.parse(readFileSync(new URL('../data/campus.json', import.meta.url)));
const g = buildGraph(data), w = createWorld(data, g), P = k => data.places.find(p => p.key === k);

test('walls stop the walker away from mapped paths', () => {
  let blocked = 0; const coded = data.places.filter(p => p.code);
  for (const p of coded) if (!w.free(p.p[0] / 10, p.p[1] / 10)) blocked++;
  assert.ok(blocked > coded.length * 0.8, `${blocked}/${coded.length} building interiors are solid`);
});
test('every outdoor route can be walked without hitting a wall', () => {
  for (const [a, b] of [['BA', 'RL'], ['OI', 'GB'], ['MS', 'SS'], ['VC', 'ES'], ['HH', 'KS'], ['WB', 'UC'], ['DN', 'TC']]) {
    const r = findRoute(g, P(a), P(b));
    for (let d = 0; d < r.len; d += 0.7) { const q = pointAt(r.pts, d); assert.ok(w.free(...q), `${a}-${b} blocked at ${d | 0} m`); }
  }
});
