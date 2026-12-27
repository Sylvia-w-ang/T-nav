import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, status, table, holiday, toronto } from '../js/hours.js';
const at = s => new Date(s), S = (o, t, more = {}) => status({ o, ...more }, '2027-04-30', at(t)).text; // -05:00 is Toronto in winter
test('reads the ways hours are written', () => {
  assert.deepEqual(table(parse('Mo-Th 11:00-24:00, Fr,Sa 11:00-02:00, Su 11:00-24:00')), [['Mon to Thu', '11 AM to midnight'], ['Fri to Sat', '11 AM to 2 AM'], ['Sun', '11 AM to midnight']]);
  assert.deepEqual(table(parse('Tu-Sa 12:00-15:00,16:30-21:00')), [['Mon', 'Closed'], ['Tue to Sat', 'noon to 3 PM, 4:30 PM to 9 PM'], ['Sun', 'Closed']]);
  assert.deepEqual(table(parse('Su-Mo 12:00-22:00; Tu-Sa 12:00-00:00'))[0], ['Mon', 'noon to 10 PM']); assert.deepEqual(table(parse('24/7')), [['Every day', 'Open 24 hours']]);
  assert.equal(table(parse('Mo-Su 09:00-17:00; We off'))[1][1], 'Closed'); for (const bad of ['"Street vendor"', 'Mo-Su "please add opening times"', '', undefined, 'Mo-Fr']) assert.equal(parse(bad), null);
});
test('knows what is open now', () => {
  const o = 'Mo-Fr 08:00-21:00; Sa 10:00-02:00';
  assert.equal(S(o, '2027-02-01T09:00:00-05:00'), 'Open until 9 PM'); assert.equal(S(o, '2027-02-01T21:00:00-05:00'), 'Closed, opens tomorrow at 8 AM'); assert.equal(S(o, '2027-02-01T07:59:00-05:00'), 'Closed, opens 8 AM');
  assert.equal(S(o, '2027-02-07T01:00:00-05:00'), 'Open until 2 AM'); assert.equal(S(o, '2027-02-07T03:00:00-05:00'), 'Closed, opens tomorrow at 8 AM'); assert.equal(S('Tu 10:00-12:00', '2027-02-03T09:00:00-05:00'), 'Closed, opens Tue at 10 AM');
  assert.equal(S('24/7', '2027-02-01T09:00:00-05:00'), 'Open 24 hours'); assert.equal(S('Mo-Su 18:00-24:00', '2027-02-01T23:30:00-05:00'), 'Open until midnight');
  assert.equal(S(o, '2027-07-05T12:00:00-04:00'), 'Open until 9 PM'); assert.equal(S(undefined, '2027-02-01T09:00:00-05:00'), 'Hours not listed'); assert.equal(toronto(at('2027-01-01T03:00:00Z')).date, '2026-12-31');
});
test('breaks, holidays and the end of term', () => {
  const x = [['2026-12-24', '2027-01-08', ''], ['2027-01-09', '2027-01-09', '12:00-15:00']], o = 'Mo-Su 08:00-21:00';
  assert.equal(S(o, '2026-12-27T12:00:00-05:00', { x }), 'Closed, opens Jan 9 at noon'); assert.equal(S(o, '2027-01-09T13:00:00-05:00', { x }), 'Open until 3 PM'); assert.equal(S(o, '2027-01-10T13:00:00-05:00', { x }), 'Open until 9 PM');
  assert.equal(S(o, '2026-12-27T12:00:00-05:00', { x: [['2026-12-24', '2027-01-10', '?']] }), 'May be closed for the winter break'); assert.equal(S(o, '2027-06-02T12:00:00-04:00', { hs: 'page' }), 'Hours outside term not listed'); assert.equal(S(o, '2027-06-02T12:00:00-04:00'), 'Open until 9 PM');
  assert.equal(S(o, '2027-01-01T12:00:00-05:00'), 'Holiday today, hours may differ');
  for (const d of ['2027-02-15', '2027-03-26', '2027-05-24', '2027-07-01', '2027-09-06', '2027-10-11', '2026-04-03', '2026-12-25']) assert.ok(holiday(d), d); for (const d of ['2027-02-08', '2027-03-29', '2027-05-17', '2027-05-31', '2027-09-13', '2026-12-27']) assert.ok(!holiday(d), d);
});
test('every posted time on the map can be read', () => {
  const lists = JSON.parse(readFileSync(new URL('../data/hours.json', import.meta.url))); let bad = [];
  for (const id of ['stg', 'utm', 'utsc']) {
    const { spots } = JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url)));
    for (const s of spots) { if (s.o && !parse(s.o)) bad.push(s.o); for (const [a, b, o] of s.x || []) { assert.ok(a <= b && /^\d{4}-\d\d-\d\d$/.test(a)); assert.ok(o === '' || o === '?' || parse(o), s.n); } }
    for (const [n, , o, src] of lists[id].places) if (o) assert.ok(spots.some(s => s.n === n && s.o === o && s.hs === src), n);
  }
  assert.deepEqual(bad.sort(), ['"Street vendor"', 'Mo-Su "please add opening times"']);
});
