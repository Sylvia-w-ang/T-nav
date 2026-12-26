import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, findRoute, search, dist } from '../js/router.js';
import { createWorld, pointAt } from '../js/controls.js';
const read = f => JSON.parse(readFileSync(new URL('../data/' + f + '.json', import.meta.url)));
const campuses = read('campuses');

for (const [id, hub, tries] of [['utm', 'IB', { dv: 'DV', 'mn 1210': 'MN', cct: 'CC', library: 'HM', rawc: 'RA' }], ['utsc', 'IC', { sw: 'SW', 'hw 215': 'HW', mw: 'MW', kw: 'MW', tpasc: 'AQ', ia: 'IA' }]]) {
  const data = read(id), g = buildGraph(data), w = createWorld(data, g), P = k => data.places.find(p => p.key === k), coded = data.places.filter(p => p.code);
  test(`${id}: every coded building connects to ${hub} in every mode and can be walked`, () => {
    for (const p of coded) for (const mode of ['shortest', 'covered', 'stepfree']) {
      const r = findRoute(g, p, P(hub), mode); assert.ok(r, `${p.key} ${mode}`);
      const crow = dist(r.pts[0], r.pts.at(-1)); assert.ok(r.len < crow * 2.6 + 200, `${p.key} ${mode}: ${r.len | 0} m walked for ${crow | 0} m`);
      if (mode === 'shortest') for (let d = 0; d < r.len; d += 1) assert.ok(w.free(...pointAt(r.pts, d)), `${p.key} blocked at ${d} m`);
    }
  });
  test(`${id}: search, popular list and starting spot`, () => {
    for (const [q, key] of Object.entries(tries)) assert.equal(search(data.places, q)[0]?.key, key, q);
    for (const k of campuses[id].popular) assert.ok(P(k) || data.places.some(p => p.code === k), k);
    assert.ok(!w.solid(...w.openSpot(...campuses[id].stand)));
  });
}

test('height grids cover every campus and start from zero at its origin', async () => {
  const src = readFileSync(new URL('../js/realistic.js', import.meta.url), 'utf8').match(/export (function createHills[\s\S]*?\n})/)[1], createHills = new Function(src + '; return createHills;')(); // the rest of the file needs a browser
  for (const [id, c] of Object.entries(campuses)) {
    const h = read(id + '-hills'), at = createHills(h); assert.equal(h.z.length, h.w * h.h); assert.ok(Math.abs(at(0, 0)) < 1.5, `${id} ${at(0, 0)}`);
    assert.ok(h.x0 < c.core[0] && h.y0 < c.core[1] && h.x0 + (h.w - 1) * h.step > c.core[2] && h.y0 + (h.h - 1) * h.step > c.core[3]); for (const [x, y] of [[-9e3, 9e3], [9e3, -9e3]]) assert.ok(Number.isFinite(at(x, y)));
  }
});
