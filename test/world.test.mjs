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
test('no speed gets through a wall', () => {
  for (const code of ['SS', 'RL', 'GB', 'MP', 'KX']) {
    const p = P(code), cx = p.p[0] / 10, cy = p.p[1] / 10;
    for (let a = 0; a < 6.28; a += 0.3) {
      let [x, y] = w.openSpot(cx + 130 * Math.sin(a), cy + 130 * Math.cos(a));
      for (let i = 0; i < 30; i++) { [x, y] = w.advance(x, y, -8 * Math.sin(a), -8 * Math.cos(a)); assert.ok(w.free(x, y), `${code}: inside a wall at ${x | 0},${y | 0}`); }
    }
  }
});
test('dropping someone on a building puts them outside it, close by', () => {
  for (const p of data.places.filter(p => p.code)) {
    const x = p.p[0] / 10, y = p.p[1] / 10, s = w.openSpot(x, y);
    assert.ok(!w.solid(...s), p.key); assert.ok(Math.hypot(s[0] - x, s[1] - y) < 100, p.key);
  }
});
test('every outdoor route can be walked without hitting a wall', () => {
  for (const [a, b] of [['BA', 'RL'], ['OI', 'GB'], ['MS', 'SS'], ['VC', 'ES'], ['HH', 'KS'], ['WB', 'UC'], ['DN', 'TC']]) {
    const r = findRoute(g, P(a), P(b));
    for (let d = 0; d < r.len; d += 0.7) { const q = pointAt(r.pts, d); assert.ok(w.free(...q), `${a}-${b} blocked at ${d | 0} m`); }
  }
});
