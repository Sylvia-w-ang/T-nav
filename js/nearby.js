// Food, coffee and emergency places: the data behind "find the nearest", and the markers on the map.
import { parse } from './hours.js?v=3486fd71';
import { pointPlace } from './router.js?v=3486fd71';
export const KINDS = {
  food: { one: 'Food', many: 'places to eat', al: ['food', 'restaurant', 'lunch'], icon: 'M7 3v6a2 2 0 0 0 4 0V3M9 3v18M17 21v-7h-2.5V7c0-2.5 1-4 2.5-4z' },
  coffee: { one: 'Coffee', many: 'coffee places', al: ['coffee', 'cafe', 'tea'], icon: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3m4-3v3' },
  // sos: shown under Emergency, and left out of the search box, which cannot tell which one is close
  aed: { sos: true, one: 'AED', many: 'AEDs', icon: 'M12 20.5S3.5 15.5 3.5 9.3A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 8.5 1.7C20.5 15.5 12 20.5 12 20.5zM12.8 9.5l-2.3 3.3h3L11.2 16' },
  phone: { sos: true, one: 'Emergency phone', short: 'Phone', many: 'emergency phones', icon: 'M6.5 3.5l3 .5 1 4-2 1.7a12 12 0 0 0 5.8 5.8l1.7-2 4 1 .5 3a2 2 0 0 1-2 2.5A15.5 15.5 0 0 1 4 5.5a2 2 0 0 1 2.5-2z' },
  office: { sos: true, one: 'Campus Safety office', short: 'Safety', many: 'Campus Safety offices', icon: 'M12 3l7 2.5V11c0 5-3 8-7 10-4-2-7-5-7-10V5.5zM9 12l2.2 2.2L15.2 10' },
  shelter: { sos: true, one: 'Emergency shelter point', short: 'Shelter', many: 'emergency shelter points', icon: 'M3.5 11.5L12 4l8.5 7.5M6 10v10h12V10M12 20v-6' },
  er: { sos: true, one: 'Hospital emergency department', short: 'Hospital', many: 'hospital emergency departments', icon: 'M7 4v16M17 4v16M7 12h10' },
};
const SOURCE = { osm: 'Mapped by OpenStreetMap volunteers, not checked by U of T.', osmu: 'From OpenStreetMap, which credits U of T’s safety page.', uoft: 'From U of T’s emergency preparedness site, December 2026.' };
const ABOUT = { shelter: 'U of T opens shelter points when they are needed, and says so through UTAlert.', phone: 'Connects you to Campus Safety.' };
const HOURS = { page: 'Hours are from U of T’s dining pages, for the 2026 to 2027 school year. Exam weeks can differ.', copy: 'Term hours from a saved copy of U of T’s dining pages. Check before a special trip.', union: 'Hours are from the student union’s site.', osm: 'Hours are from OpenStreetMap and may be out of date.' };
const floor = l => (!/^-?\d+$/.test(l || '') ? '' : +l < 0 ? 'basement' : +l === 0 ? 'ground floor' : 'level ' + l);

/** Turn the baked list into places that can be searched for and routed to. */
export function createSpots(data, graph, byB) {
  const list = (data.spots || []).map(s => {
    if (KINDS[s.k].sos) {
      const k = KINDS[s.k], home = byB.get(s.b), name = s.n || (home ? home.code && s.k === 'aed' ? home.code : home.n : ''), title = s.k === 'aed' ? 'AED' + (name || s.ad ? ', ' + (name || s.ad) : '') : s.k === 'office' ? k.one : name || k.one;
      const a = [(name !== home?.n || s.k === 'office') && !(s.n && s.k !== 'shelter') && home?.n, !(s.k === 'aed' && !name) && s.ad, s.at, s.lock && 'may be locked'].filter(Boolean).join(', ');
      return { key: s.id, kind: s.k, spot: true, sos: true, code: '', n: title, a: a || (home ? k.one : s.k === 'er' ? 'Emergency department' : 'Outdoors'), al: [], b: s.b, p: s.p, at: s.at, home, facts: [ABOUT[s.k], s.src === 'list' ? data.safety.source : SOURCE[s.src]].filter(Boolean), lock: s.lock ? 'Kept in a locked or staffed room. You may not be able to get in.' : '' };
    }
    const k = KINDS[s.k], home = byB.get(s.b), house = home ? home.code || home.n : '', where = [home?.n || s.ad, floor(s.l)].filter(Boolean).join(', ');
    const week = parse(s.o), facts = [s.w === 'yes' || s.w === 'designated' ? 'Marked wheelchair accessible.' : s.w === 'no' ? 'Marked not wheelchair accessible.' : '', s.customers ? 'For customers.' : '', s.c ? s.c[0].toUpperCase() + s.c.slice(1) + '.' : '', s.ok ? 'On U of T’s own food list.' : s.v ? 'From a business directory, so it may have moved or closed.' : ''].filter(Boolean).map(t => (/[.]$/.test(t) ? t : t + '.'));
    return { key: s.id, kind: s.k, spot: true, code: '', n: s.n || (house ? `${k.one}, ${house}` : k.one), a: where || (s.b < 0 ? 'Outdoors' : 'Building not named on this map'), al: k.al, b: s.b, p: s.p, facts, home, o: s.o, hs: s.hs, x: s.x, week, hours: week ? HOURS[s.hs || 'osm'] : '', maps: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([s.n || k.one, home?.n || s.ad, data.id === 'utm' ? 'Mississauga' : 'Toronto'].filter(Boolean).join(', ')) };
  });
  /** Work out where routes to a place end, the first time it is needed: a door of its building, or the closest path. */
  const ready = p => { if (p?.spot && !p.d) { if (p.home && !p.home.near) { p.d = p.home.d; p.h = p.home.h; p.w = p.home.w; } else p.d = pointPlace(graph, [p.p[0] / 10, p.p[1] / 10], {}).d; } return p; };
  return { list, ready, byKey: new Map(list.map(p => [p.key, p])) };
}

const free = (taken, x, y) => { const i = Math.round(x / 26), j = Math.round(y / 26); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if ((!a || !b) && taken.has((i + a) + ',' + (j + b))) return false; taken.add(i + ',' + j); return true; };
/** Buttons floating over the map, one per place. */
export function createMarkers(host, { THREE, camera, land }, pick) {
  const v = new THREE.Vector3(), svg = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`; let items = [], key = '';
  host.replaceChildren();
  return {
    /** list: [{ p, text, main }] in order of importance. */
    set(list) {
      host.replaceChildren(); key = '';
      items = list.map(({ p, text, main }, i) => { const b = document.createElement('button'); b.className = 'mk ' + p.kind + (p.sos ? ' sos' : '') + (main ? ' main' : ''); b.tabIndex = -1; b.innerHTML = svg(KINDS[p.kind].icon); b.title = p.n; b.setAttribute('aria-label', p.n); if (text) { const t = document.createElement('span'); t.textContent = text; b.append(t); } b.style.zIndex = 200 - i; b.onclick = () => pick(p); host.append(b); return { b, p, main }; });
    },
    update(W, H, focus) { // focus: the walker, when walking; far ones are left out then
      const m = camera.matrixWorld.elements, k = [m[12], m[13], m[14], m[8], m[9], W, H, land.look].join(); if (k === key) return; key = k; const taken = new Set(); // places come in order of importance: one that would cover an earlier one waits until you zoom in
      for (const { b, p, main } of items) {
        const x = p.p[0] / 10, z = -p.p[1] / 10; v.set(x, land.flat ? 0 : 2, z).project(camera); const on = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && (!focus || main || Math.hypot(x - focus.x, z - focus.z) < 260) && (main || free(taken, (v.x + 1) * W / 2, (1 - v.y) * H / 2));
        b.style.display = on ? '' : 'none'; if (on) b.style.transform = `translate(${((v.x + 1) * W / 2).toFixed(1)}px,${((1 - v.y) * H / 2).toFixed(1)}px) translate(-50%,-100%)`;
      }
    },
  };
}
