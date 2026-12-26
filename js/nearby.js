// Food and coffee: the data behind "find the nearest", and its markers on the map.
import { pointPlace } from './router.js?v=e91dc302';
export const KINDS = {
  food: { one: 'Food', many: 'places to eat', al: ['food', 'restaurant', 'lunch'], icon: 'M7 3v6a2 2 0 0 0 4 0V3M9 3v18M17 21v-7h-2.5V7c0-2.5 1-4 2.5-4z' },
  coffee: { one: 'Coffee', many: 'coffee places', al: ['coffee', 'cafe', 'tea'], icon: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3m4-3v3' },
};
const DAY = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun' };
const floor = l => (!/^-?\d+$/.test(l || '') ? '' : +l < 0 ? 'basement' : +l === 0 ? 'ground floor' : 'level ' + l);

/** Turn the baked list into places that can be searched for and routed to. */
export function createSpots(data, graph, byB) {
  const list = (data.spots || []).map(s => {
    const k = KINDS[s.k], home = byB.get(s.b), house = home ? home.code || home.n : '', where = [home?.n || s.ad, floor(s.l)].filter(Boolean).join(', ');
    const facts = [s.w === 'yes' || s.w === 'designated' ? 'Marked wheelchair accessible.' : s.w === 'no' ? 'Marked not wheelchair accessible.' : '', s.customers ? 'For customers.' : '', s.c ? s.c[0].toUpperCase() + s.c.slice(1) + '.' : '', s.o ? 'Hours on the map: ' + s.o.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, d => DAY[d]).replace(/;\s*/g, '; ') + '.' : '', s.ok ? 'On U of T’s own food list.' : s.v ? 'From a business directory, so it may have moved or closed.' : ''].filter(Boolean).map(t => (/[.]$/.test(t) ? t : t + '.'));
    return { key: s.id, kind: s.k, spot: true, code: '', n: s.n || (house ? `${k.one}, ${house}` : k.one), a: where || (s.b < 0 ? 'Outdoors' : 'Building not named on this map'), al: k.al, b: s.b, p: s.p, facts, home };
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
      items = list.map(({ p, text, main }, i) => { const b = document.createElement('button'); b.className = 'mk ' + p.kind + (main ? ' main' : ''); b.tabIndex = -1; b.innerHTML = svg(KINDS[p.kind].icon); b.title = p.n; b.setAttribute('aria-label', p.n); if (text) { const t = document.createElement('span'); t.textContent = text; b.append(t); } b.style.zIndex = 200 - i; b.onclick = () => pick(p); host.append(b); return { b, p, main }; });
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
