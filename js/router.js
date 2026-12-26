// Pure routing code: no DOM, no three.js. Units are metres; x = east, y = north.
export const KIND = { path: 0, sidewalk: 1, crossing: 2, steps: 3, street: 4, service: 5, access: 6, link: 7 };
export const COVERED = 1, BELOW = 2, ABOVE = 4, UNCONFIRMED = 8;
export const PACE = 1.35;          // metres per second
export const CROSSING_WAIT = 8;    // seconds added for each street crossing
const BIAS = [1, 1, 1.05, 1.25, 1.1, 1.15, 1, 1];

export function buildGraph(data) {
  const extra = new Map(), xy = i => extra.get(i) || [data.nodes[2 * i] / 10, data.nodes[2 * i + 1] / 10];
  const adj = Array.from({ length: data.nodes.length / 2 }, () => []);
  const edges = data.edges.map(([a, b, kind, flags, name, mid], id) => {
    const pts = [xy(a)];
    for (let i = 0; i < mid.length; i += 2) pts.push([mid[i] / 10, mid[i + 1] / 10]);
    pts.push(xy(b));
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    const e = { id, a, b, kind, flags, name: name < 0 ? '' : data.names[name], pts, len };
    adj[a].push(e); adj[b].push(e);
    return e;
  });
  return { edges, adj, xy, extra, places: data.places };
}
export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Is (x, y) inside the area the map calls campus? core = [west, south, east, north] in metres. */
export const onCampus = (core, x, y) => x > core[0] && y > core[1] && x < core[2] && y < core[3];

/** Join any point to the closest path, and return it as a place that routes can start or end at. */
export function pointPlace(g, p, props) {
  let best = { d: Infinity };
  for (const e of g.edges) {
    if (e.kind === KIND.steps || e.kind >= KIND.access || e.flags) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [a, b] = [e.pts[i - 1], e.pts[i]], l2 = dist(a, b) ** 2 || 1, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)), q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d = dist(p, q);
      if (d < best.d) best = { d, e, i, q };
    }
  }
  const { e, i, q } = best, id = g.adj.length; g.adj.push([]); g.extra.set(id, p);
  const join = (end, pts) => { let len = 0; for (let k = 1; k < pts.length; k++) len += dist(pts[k - 1], pts[k]); const n = { ...e, a: id, b: end, pts, len }; g.adj[id].push(n); g.adj[end].push(n); };
  join(e.a, [p, q, ...e.pts.slice(0, i).reverse()]); join(e.b, [p, q, ...e.pts.slice(i)]);
  return { code: '', a: '', b: -1, al: [], ...props, p: [Math.round(p[0] * 10), Math.round(p[1] * 10)], d: [id] };
}

function cost(e, mode) {
  if (e.kind === KIND.link && mode !== 'covered') return Infinity;
  let c = e.len * BIAS[e.kind] + (e.kind === KIND.crossing ? CROSSING_WAIT * PACE : 0);
  if (mode === 'covered' && e.flags & COVERED) c *= 0.35;
  if (mode === 'stepfree' && e.kind === KIND.steps) c += 1e5; // only when there is no other way
  return c;
}

// w: doors tagged for wheelchairs (1 yes, 2 no). Skip the "no" doors for the low-step route when there is another.
function ends(p, mode) {
  if (mode === 'covered' && p.h !== undefined) return [...p.d, p.h];
  const ok = mode === 'stepfree' && p.w ? p.d.filter(d => p.w[d] !== 2) : p.d;
  return ok.length ? ok : p.d;
}
/** Dijkstra from a place. Stops at the first node in goal; without a goal it covers everything. */
function explore(g, from, mode, goal) {
  const best = new Map(), via = new Map(), heap = [];
  const push = (c, n) => { heap.push([c, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i, l = 2 * i + 1; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
    return top;
  };
  for (const n of ends(from, mode)) { best.set(n, 0); push(0, n); }
  let end = -1;
  while (heap.length) {
    const [c, n] = pop();
    if (c > best.get(n)) continue;
    if (goal?.has(n)) { end = n; break; }
    for (const e of g.adj[n]) {
      const m = e.a === n ? e.b : e.a, d = c + cost(e, mode);
      if (d < (best.get(m) ?? Infinity)) { best.set(m, d); via.set(m, [e, n]); push(d, m); }
    }
  }
  return { best, via, end };
}

/** Cheapest route between two places. mode: 'shortest' | 'covered' | 'stepfree'. */
export function findRoute(g, from, to, mode = 'shortest') {
  const { via, end } = explore(g, from, mode, new Set(ends(to, mode)));
  if (end < 0) return null;
  const legs = [];
  for (let n = end; via.has(n);) { const [e, p] = via.get(n); legs.unshift({ e, pts: e.a === p ? e.pts : [...e.pts].reverse() }); n = p; }
  const pts = [], sum = f => legs.reduce((s, l) => s + (f(l.e) ? l.e.len : 0), 0);
  for (const l of legs) for (const p of l.pts) if (!pts.length || dist(pts.at(-1), p) > 0.05) pts.push(p);
  if (!pts.length) pts.push(g.xy(end));
  const len = sum(() => true), crossings = legs.filter((l, i) => l.e.kind === KIND.crossing && legs[i - 1]?.e.kind !== KIND.crossing).length;
  return {
    from, to, end, mode, legs, pts, door: to.w?.[end] || 0, len, crossings,
    minutes: Math.max(1, Math.round((len / PACE + crossings * CROSSING_WAIT) / 60)),
    covered: sum(e => e.flags & COVERED), steps: legs.filter((l, i) => l.e.kind === KIND.steps && legs[i - 1]?.e.kind !== KIND.steps).length,
    unconfirmed: legs.some(l => l.e.flags & UNCONFIRMED), directions: directions(legs, g, from, to),
  };
}

/** One walk through several places in order: [start, stop, stop, ...]. Gives a route, { same } or { broken: [a, b] }. */
export function findTrip(g, places, mode = 'shortest') {
  const parts = [], same = (a, b) => a.key === b.key || (a.b >= 0 && a.b === b.b);
  if (places.every(p => same(p, places[0]))) return { same: true };
  let from = places[0];
  for (const to of places.slice(1)) {
    if (same(from, to)) { parts.push({ to, len: 0, crossings: 0, minutes: 0, covered: 0, steps: 0, legs: [], pts: [], directions: [], door: 0 }); from = { ...from, ...to, d: from.d, h: from.h, w: from.w }; continue; } // another room in the same building
    const r = findRoute(g, from, to, mode); if (!r) return { broken: [from, to] };
    parts.push(r); from = { ...to, d: [r.end], h: undefined }; // leave by the door you came in, so the line never jumps
  }
  if (parts.length === 1) return { ...parts[0], stops: [{ p: places[1], at: parts[0].len, minutes: parts[0].minutes }] };
  const sum = k => parts.reduce((s, r) => s + r[k], 0), pts = [], steps = [], stops = []; let at = 0;
  for (const r of parts) {
    for (const p of r.pts) if (!pts.length || dist(pts.at(-1), p) > 0.05) pts.push(p);
    for (const d of r.directions) steps.push({ ...d, at: d.at + at });
    at += r.len; stops.push({ p: r.to, at, minutes: r.minutes });
    steps.push({ text: `Arrive at ${r.to.code || r.to.n}${r.to.room ? ' ' + r.to.room : ''}`, len: 0, at, arrive: stops.length, minutes: r.len < 1 ? 0 : r.minutes });
  }
  const len = sum('len'), crossings = sum('crossings');
  return { from: places[0], to: places.at(-1), mode, legs: parts.flatMap(r => r.legs), pts, door: parts.at(-1).door, len, crossings, minutes: Math.max(1, Math.round((len / PACE + crossings * CROSSING_WAIT) / 60)), covered: sum('covered'), steps: sum('steps'), unconfirmed: parts.some(r => r.unconfirmed), directions: steps, stops };
}

/** The places closest on foot, nearest first: [{ p, len, minutes }]. */
export function nearest(g, from, places, mode = 'shortest') {
  const { best, via } = explore(g, from, mode), out = [];
  for (const p of places) {
    if (from.b >= 0 && from.b === p.b) { out.push({ p, len: 0, minutes: 0 }); continue; }
    const end = ends(p, mode).filter(n => best.has(n)).sort((a, b) => best.get(a) - best.get(b))[0]; if (end === undefined) continue;
    let len = 0, wait = 0, was = -1; for (let n = end; via.has(n);) { const [e, q] = via.get(n); len += e.len; if (e.kind === KIND.crossing && was !== KIND.crossing) wait += CROSSING_WAIT; was = e.kind; n = q; }
    out.push({ p, len, minutes: Math.max(1, Math.round((len / PACE + wait) / 60)), cost: best.get(end) });
  }
  return out.sort((a, b) => (a.cost || 0) - (b.cost || 0));
}

function directions(legs, g, from, to) {
  const byKey = Object.fromEntries(g.places.map(p => [p.key, p])), label = k => byKey[k]?.code || byKey[k]?.n || k;
  const groups = [];
  for (const { e, pts } of legs) {
    let type, text;
    if (e.kind === KIND.link) {
      const [how, a, b] = e.name.split(':');
      type = how === 'in' ? 'in' + a : how === 'hall' ? 'inhall' : 'link' + e.id;
      if (how === 'in') text = `Go through ${label(a)}`;
      else if (how === 'hall') text = 'Go through the building';
      else {
        const rev = dist(pts[0], e.pts[0]) > 0.1, [x, y] = rev ? [b, a] : [a, b];
        text = `${{ tunnel: 'Take the tunnel', bridge: 'Take the bridge', inside: 'Stay inside' }[how]} from ${label(x)} to ${label(y)}`;
      }
    } else if (e.kind === KIND.crossing) { type = 'x' + e.name; text = e.name ? `Cross ${e.name}` : 'Cross the road'; }
    else if (e.kind === KIND.steps) { type = 'steps'; text = 'Take the steps'; }
    else if (e.name) { type = 'n' + e.name; text = `along ${e.name}`; }
    else if (e.flags & BELOW) { type = 'below'; text = 'through the underpass'; }
    else { type = 'path'; text = e.flags & COVERED ? 'through the covered passage' : 'along the path'; }
    const last = groups.at(-1), plain = /^(n|path|below)/.test(type);
    if (last && (last.type === type || (plain && e.len < 12 && last.plain))) { last.len += e.len; last.pts.push(...pts.slice(1)); }
    else groups.push({ type, plain, text, len: e.len, pts: [...pts], firm: e.flags & UNCONFIRMED ? 1 : 0 });
  }
  // fold leftover slivers of path into their neighbours
  for (let i = groups.length - 1; i > 0; i--) {
    const a = groups[i - 1], b = groups[i];
    if ((b.plain && b.len < 10 && i < groups.length - 1) || a.type === b.type) { a.len += b.len; a.pts.push(...b.pts.slice(1)); groups.splice(i, 1); }
  }
  let at = 0;
  return groups.map((s, i) => {
    let text = s.text;
    if (s.plain) {
      const turn = i ? bend(groups[i - 1].pts, s.pts) : '';
      text = turn ? `Turn ${turn} ${text}` : (i ? 'Continue ' : 'Head ' + compass(s.pts) + ' ') + text;
      const mark = s.len > 45 && passing(s.pts, g.places, from, to);
      if (mark) text += `, past ${mark}`;
    }
    const step = { text, len: s.len, at, unconfirmed: !!s.firm, inside: /^(link|in)/.test(s.type) }; at += s.len; return step;
  });
}
const heading = (p, q) => Math.atan2(q[0] - p[0], q[1] - p[1]);
function along(pts, d) { let s = 0; for (let i = 1; i < pts.length; i++) { s += dist(pts[i - 1], pts[i]); if (s >= d) return pts[i]; } return pts.at(-1); }
function bend(prev, next) {
  let d = heading(next[0], along(next, 9)) - heading(along([...prev].reverse(), 9), prev.at(-1));
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(d) < 0.7 ? '' : d > 0 ? 'right' : 'left';
}
const compass = pts => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][(Math.round(heading(pts[0], along(pts, 25)) / (Math.PI / 4)) + 8) % 8];
function passing(pts, places, from, to) {
  const m = along(pts, pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0) / 2);
  let best = 55, name = '';
  for (const p of places) if (p.code && p.b !== from.b && p.b !== to.b) { const d = dist(m, [p.p[0] / 10, p.p[1] / 10]); if (d < best) { best = d; name = p.code; } }
  return name;
}

/** Search: code, name, address, alias, or "code room" such as "SS 2117". */
export function search(places, q, max = 8) {
  const s = q.trim().toLowerCase().replace(/[.,']/g, '');
  if (!s) return [];
  const room = s.match(/^([a-z]{2,3})[\s-]*([a-z]{0,2}\d{1,5}[a-z]?)$/), words = s.split(/\s+/), out = [];
  for (const p of places) {
    const code = p.code.toLowerCase(), name = p.n.toLowerCase().replace(/[.,']/g, ''), al = (p.al || []).map(a => a.toLowerCase().replace(/[.,']/g, ''));
    let r = 0;
    if (code && code === s) r = 100;
    else if (al.includes(s)) r = 95;
    else if (room && code === room[1]) { out.push({ p: { ...p, room: room[2].toUpperCase() }, r: 110 }); continue; }
    else if (name.startsWith(s)) r = 80;
    else if (words.every(w => name.includes(w))) r = 60;
    else if (al.some(a => a.startsWith(s))) r = 55;
    else if (al.some(a => words.every(w => a.includes(w)))) r = 45;
    else if (code && code.startsWith(s)) r = 40;
    else if (p.a.toLowerCase().includes(s)) r = 30;
    if (r) out.push({ p, r: r + (p.code ? 5 : 0) });
  }
  return out.sort((a, b) => b.r - a.r || a.p.n.length - b.p.n.length).slice(0, max).map(o => o.p);
}
/** Room numbers here normally start with the floor: 2117 is floor 2, B150 the basement. */
export function floorHint(room) {
  if (!room) return '';
  if (/^(B|LL)/.test(room) || /^0/.test(room)) return 'likely in the basement';
  const d = room.match(/\d+/)?.[0] || '';
  return d.length === 3 ? `likely on floor ${d[0]}` : d.length === 4 ? `likely on floor ${d[0]}` : d.length === 5 ? `likely on floor ${d.slice(0, 2)}` : '';
}
