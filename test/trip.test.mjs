import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildGraph, findRoute, findTrip, dist } from '../js/router.js';
for (const [id, keys] of [['stg', ['BA', 'SS', 'RL', 'UC']], ['utm', ['IB', 'MN', 'DV', 'IB']], ['utsc', ['IC', 'SW', 'HW', 'AC']]]) test(`${id}: a trip visits every stop in order without gaps`, () => {
  const data = JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url))), g = buildGraph(data), P = k => data.places.find(p => p.key === k), trip = keys.map(P);
  for (const mode of ['shortest', 'covered', 'stepfree']) for (const list of [trip, [...trip].reverse(), [trip[2], trip[0], trip[1], trip[3]]]) {
    const r = findTrip(g, list, mode); assert.deepEqual(r.stops.map(s => s.p.key), list.slice(1).map(p => p.key));
    let len = 0; for (let i = 1; i < r.pts.length; i++) len += dist(r.pts[i - 1], r.pts[i]); assert.ok(Math.abs(len - r.len) < 1 + r.legs.length * 0.05, `${mode} ${len} ${r.len}`);
    assert.ok(Math.abs(r.stops.at(-1).at - r.len) < 0.01); for (let i = 1; i < r.directions.length; i++) assert.ok(r.directions[i].at >= r.directions[i - 1].at - 1e-6);
    assert.equal(r.directions.filter(d => d.arrive).length, 3);
  }
  const one = findTrip(g, trip.slice(0, 2)); assert.equal(one.len, findRoute(g, trip[0], trip[1]).len); assert.ok(findTrip(g, [trip[0], trip[0]]).same);
  const rooms = findTrip(g, [trip[0], { ...trip[1], room: '1' }, { ...trip[1], room: '2' }, trip[2]]); assert.equal(rooms.stops[0].at, rooms.stops[1].at); assert.ok(rooms.stops[2].at >= rooms.stops[1].at);
});
