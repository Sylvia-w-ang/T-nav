import { buildGraph, findTrip, nearest, search, floorHint, dist, KIND, pointPlace, onCampus } from './router.js?v=3486fd71';
import { createScene, shared } from './scene.js?v=3486fd71';
import { status, table } from './hours.js?v=3486fd71';
import { KINDS, createSpots, createMarkers } from './nearby.js?v=3486fd71';
import { createLabels } from './labels.js?v=3486fd71';
import { createControls, createWorld, pointAt, STROLL, SLOWEST, FASTEST } from './controls.js?v=3486fd71';

const $ = id => document.getElementById(id), body = document.body, el = (t, c, s) => { const e = document.createElement(t); if (c) e.className = c; if (s !== undefined) e.textContent = s; return e; };
const fail = m => { $('boot').classList.remove('off'); $('boot').firstElementChild.textContent = m; };
const nice = m => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.max(5, Math.round(m / 5) * 5) + ' m');

// ---- which campus ----
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const clearHash = () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed */ } };
let look = store('look') === '2d' ? '2d' : '3d', campuses, app = null, fix = null, turn = 0, chosen = false;

const version = new URL(import.meta.url).search; // set by scripts/stamp.mjs, so data and code always match
async function json(url, onBytes) {
  const r = await fetch(url + version); if (!r.ok) throw Error(r.status);
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes?.(n); }
  return JSON.parse(await new Blob(parts).text());
}
/** Show a campus. link: the rest of a shared link, such as "route-BA-to-RL". */
async function open(id, link = '') {
  const mine = ++turn, name = campuses[id].name; $('boot').classList.remove('off'); $('boot').firstElementChild.replaceChildren(`Loading ${name} `, Object.assign(el('span'), { id: 'pct' }));
  for (const b of $('campus').children) b.setAttribute('aria-pressed', b.dataset.c === id);
  try {
    const data = await json(`data/${id}.json`, n => { if (mine === turn) $('pct').textContent = (n / 1e6).toFixed(1) + ' MB'; }); if (mine !== turn) return;
    app?.close(); app = null; store('campus', id); app = start(data, campuses[id], link); if (fix) app.locate(fix);
  } catch (e) { if (mine !== turn) return; console.error(e); if (/webgl/i.test(e.message)) fail('This map needs WebGL, and this browser has it turned off.'); else window.repair(); }
}
const metres = (c, g) => [(g.coords.longitude - c.origin[0]) * 111320 * Math.cos(c.origin[1] * Math.PI / 180), (g.coords.latitude - c.origin[1]) * 111132];
/** Links look like #RL, #route-BA-to-SS-covered, #utm or #utsc-route-IC-to-SW. No campus means St. George. */
function parse(raw) { const [, id, rest] = raw.match(/^(?:(stg|utm|utsc)(?:-|$))?(.*)$/); return raw && raw !== 'BA-to-RL' ? { id: id || 'stg', rest } : null; } // early versions put BA-to-RL in everyone's address bar
const pol = document.permissionsPolicy || document.featurePolicy, canLocate = !!navigator.geolocation && isSecureContext && (pol ? pol.allowsFeature('geolocation') : window.top === window);

async function boot() {
  campuses = await json('data/campuses.json');
  $('campus').append(...Object.entries(campuses).map(([id, c]) => { const b = el('button', '', c.name); b.dataset.c = id; b.onclick = () => { if (b.getAttribute('aria-pressed') !== 'true') { chosen = true; open(id); } }; return b; }));
  const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload', read = () => { const h = parse(decodeURIComponent(location.hash.slice(1))); if (location.hash) clearHash(); return h; };
  const link = read(), first = reload ? null : link, last = store('campus'); chosen = !!first;
  addEventListener('hashchange', () => { const h = read(); if (h) { chosen = true; open(h.id, h.rest); } });
  if (canLocate) navigator.geolocation.getCurrentPosition(g => {
    if (g.coords.accuracy > 200) return; const at = Object.keys(campuses).find(id => onCampus(campuses[id].core, ...metres(campuses[id], g))); if (!at) return; fix = g;
    const shown = $('campus').querySelector('[aria-pressed=true]').dataset.c;
    if (at !== shown && !chosen && !app?.busy()) open(at); else if (at === shown) app?.locate(g);
  }, () => {}, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  await open(first?.id || (campuses[last] ? last : 'stg'), first?.rest);
}
boot().catch(e => { console.error(e); window.repair(); });

function start(data, cfg, link) {
  const over = new AbortController(), { signal } = over; let closed = false;
  $('view').replaceWith($('view').cloneNode()); $('labels').replaceChildren(); $('view').setAttribute('aria-label', `3D map of the ${cfg.name} campus`);
  $('v-links').setAttribute('aria-pressed', false); $('legend').hidden = true; $('ghost').hidden = true; $('person').style.visibility = '';
  const graph = buildGraph(data), S = createScene($('view'), data), world = createWorld(data, graph), labels = createLabels($('labels'), data, S);
  const byKey = new Map(data.places.map(p => [p.key, p])), byB = new Map(); for (const p of data.places) if (p.b >= 0 && !byB.has(p.b)) byB.set(p.b, p);
  // The trip: rows[0] is the start, the others are destinations in order. A row may be empty.
  const MOST = 9, rows = [{ p: null }, { p: null }], stops = () => rows.slice(1).map(r => r.p).filter(Boolean);
  const st = { get from() { return rows[0].p; }, get to() { return stops().at(-1) || null; }, broken: null, prog: 0, mode: $('modes').querySelector('[aria-pressed=true]').dataset.m, route: null, sel: null, find: null, nav: false, me: null };
  const spots = createSpots(data, graph, byB), marks = createMarkers($('marks'), S, p => { st.sel = p; paint(); });
  S.links.fill(graph.edges, new Set(data.places.map(p => p.h)));

  let shut = false; // this touch closed the directions panel, so it should not also pick a building
  const C = createControls($('view'), S, world, {
    wide: w => { shared.uWide.value = w; const k = w < 1 ? 1.1 : w * 2.1; S.pins.forEach(p => p.scale.setScalar(k)); },
    hover: b => { shared.uHover.value = b < 0 ? -9 : b; $('view').classList.toggle('over', byB.has(b)); },
    pick: (b, at) => { closeList(); if (shut && !arming) return; if (arming) { if (at) dropAt(at); return; } const p = byB.get(b); if (!p) { if (st.sel) { st.sel = null; paint(); } return; } st.sel = p; paint(); },
    drop: at => dropAt(at, C.walk.yaw + Math.PI),
    auto: (on, arrived) => { const b = $('play'); if (b) b.textContent = on ? 'Pause' : 'Show me'; if (arrived) banner(); },
  }, { view: cfg.view, signal });

  // ---- state → screen ----
  const label = p => (p.code ? p.code + (p.room ? ' ' + p.room : '') + '  ' : '') + p.n;
  const rowOf = w => (w === 'from' ? 0 : w === 'to' ? rows.length - 1 : w);
  function setPlace(w, p, quiet) { const r = rows[rowOf(w)]; r.p = spots.ready(p); st.find = null; r.el.value = p ? label(p) : ''; st.sel = null; if (!quiet) reroute(true); }
  function reroute(fit) {
    for (const q of rows) spots.ready(q.p);
    C.stop(); st.nav = st.resume = false; st.prog = 0; $('banner').hidden = true;
    if (phone()) $('card').classList.add('short');
    const { from, to } = st, t = from && to ? findTrip(graph, [from, ...stops()], st.mode) : null; st.route = t?.pts ? t : null; st.same = !!t?.same; st.broken = t?.broken || null;
    const mid = stops().slice(0, -1); shared.uVia.value = Array.from({ length: 8 }, (_, i) => (mid[i]?.b >= 0 ? mid[i].b : -9));
    const r = st.route; S.route.set(r?.pts); shared.uFrom.value = from ? from.b : -9; shared.uTo.value = to ? to.b : -9; if (from?.b < 0) shared.uFrom.value = -9; if (to?.b < 0) shared.uTo.value = -9;
    S.pins.slice(0, 2).forEach((p, i) => { p.visible = !!r; if (r) { const q = i ? r.pts.at(-1) : r.pts[0]; p.position.x = q[0]; p.position.z = -q[1]; } });
    S.pins.slice(3).forEach((p, i) => { const s = r?.stops.length - 1 > i && r.stops[i]; p.visible = !!s; if (s) { const q = pointAt(r.pts, s.at); p.position.x = q[0]; p.position.z = -q[1]; } });
    if (r && !st.placed && from.key !== 'here') { const m = pointAt(r.pts, r.len * 0.45); C.place(...world.openSpot(m[0] + 40, m[1] + 45), Math.PI); } // wait beside the route, in view
    paint();
    if (fit) { if (r) { if (C.mode === 'walk') { C.place(r.pts[0][0], r.pts[0][1], faceAlong(r.pts, 0)); st.nav = true; banner(); } else frame(); } else { const p = to || from; if (p) C.look(p.p[0] / 10, p.p[1] / 10); } }
  }
  const faceAlong = (pts, d) => { const p = pointAt(pts, d), q = pointAt(pts, d + 8); return Math.atan2(q[0] - p[0], -(q[1] - p[1])); };
  const phone = () => innerWidth <= 760 || innerHeight <= 480, page = document.documentElement; // the same test as in style.css
  /** On a phone the directions panel is a one-line bar until it is opened. */
  function unfold(on, quiet) {
    if (page.classList.contains('open') === on) return; page.classList.toggle('open', on); $('fold').setAttribute('aria-expanded', on); if (!on) { closeList(); document.activeElement?.closest?.('#panel') && document.activeElement.blur(); }
    sizes(); if (!quiet && phone() && st.route && C.mode === 'map') frame();
  }
  const type = n => { if (phone()) unfold(true, true); rows[n].el.focus(); };
  /** Tuck the card away to its main facts and buttons, or show all of it. */
  function tuck(on) { const c = $('card'), m = $('more'); c.classList.toggle('short', on); if (m) { m.textContent = m.dataset[on ? 'show' : 'hide']; m.setAttribute('aria-expanded', !on); } if (on) c.scrollTop = 0; sizes(); }
  function summary() {
    const name = p => p.code || p.n, { from } = st, to = stops(), [b, s] = $('fold').querySelectorAll('b,small');
    b.textContent = !from && !to.length ? 'Where to?' : [from ? name(from) : 'Choose start', ...(to.length ? to.map(name) : ['where to?'])].join(' → '); s.textContent = `${cfg.name}, ${$('modes').querySelector('[aria-pressed=true]').textContent.toLowerCase()} route`;
  }
  const pads = () => (phone() ? (innerWidth > innerHeight ? { l: $('card').hidden ? 20 : 360, r: 50, t: 50, b: 20 } : { l: 10, r: 40, t: (page.classList.contains('open') ? $('panel') : $('bar')).getBoundingClientRect().bottom, b: $('card').offsetHeight + 20 }) : { l: 385, r: 80, t: 80, b: 60 });
  function frame() { C.fit(st.route.pts, pads()); }

  function paint() {
    const c = $('card'); c.replaceChildren(); c.hidden = false; c.classList.toggle('finding', !!st.find && !st.sel); c.classList.toggle('help', !!KINDS[st.find?.kind]?.sos && !st.sel); c.classList.toggle('trip', !!st.route && !st.sel && !st.find); summary();
    const more = (show, hide) => { const m = el('button', '', c.classList.contains('short') ? show : hide); m.id = 'more'; Object.assign(m.dataset, { show, hide }); m.setAttribute('aria-expanded', !c.classList.contains('short')); m.onclick = () => tuck(!c.classList.contains('short')); c.prepend(m); };
    const acts = (...b) => { const d = el('div', 'acts'); for (const [t, f, cls, id] of b) { const x = el('button', cls, t); if (id) x.id = id; x.onclick = f; d.append(x); } c.append(d); return d; };
    const now = p => { const s = status(p, data.until); return el('span', 'now ' + s.is, s.text); };
    const call = (text, n) => { const a = el('a', 'call', text); a.href = 'tel:' + n.replace(/\D/g, ''); return a; };
    if (st.sel?.spot) {
      const p = st.sel, back = () => { st.sel = null; paint(); }; c.append(el('h2', p.n.length > 16 ? 'long' : '', p.n), el('p', 'sub', p.a));
      const go = () => acts(['Go here', () => goTo(p), 'go'], ...(st.route ? [['Stop on the way', () => goTo(p, true)]] : []), [st.find ? 'Back to list' : 'Close', back]);
      if (!p.sos) {
        const h = el('p', 'today'); h.append(now(p)); c.append(h); go();
        if (p.week) { const d = el('dl', 'week'); for (const [a, b] of table(p.week)) d.append(el('dt', '', a), el('dd', '', b)); c.append(d, el('p', 'note', p.hours)); }
      }
      if (p.lock) c.append(el('p', 'note warn', p.lock)); for (const f of p.facts) c.append(el('p', 'note', f));
      if (p.maps) { const a = el('a', 'maps', p.week ? 'Check on Google Maps' : 'Look up hours on Google Maps'); a.href = p.maps; a.target = '_blank'; a.rel = 'noopener'; const w = el('p', 'note'); w.append(a); c.append(w); }
      if (p.sos) go();
    } else if (st.sel) {
      const p = st.sel; c.append(el('h2', '', p.code || p.n)); c.append(el('p', 'sub', [p.code && p.n, p.a].filter(Boolean).join(', ') || 'Building'));
      acts(...(stops().length < 2 ? [['Go here', () => setPlace('to', p), 'go']] : []), ...(st.to ? [['Add stop', () => addStop(p), stops().length < 2 ? '' : 'go']] : []), ['Start here', () => setPlace('from', p)], ['Close', () => { st.sel = null; paint(); }]);
    } else if (st.find) {
      const f = st.find, k = KINDS[f.kind], top = f.hits.slice(0, f.show);
      if (k.sos) {
        c.append(el('h2', 'long', 'Emergency')); const d = el('div', 'calls'), b = call('Call 911', '911'), s = call('Campus Safety', '416-978-2222'); s.append(el('small', '', '416-978-2222')); d.append(b, s); c.append(el('p', 'sub', 'Call 911 first, then Campus Safety.'), d);
        const t = el('div', 'kinds'); t.setAttribute('role', 'group'); t.setAttribute('aria-label', 'Show the nearest'); for (const [n, v] of Object.entries(KINDS)) if (v.sos && spots.list.some(p => p.kind === n)) { const x = el('button', '', v.short || v.one); x.setAttribute('aria-pressed', n === f.kind); x.onclick = () => n !== f.kind && find(n); t.append(x); } c.append(t);
      }
      c.append(...(k.sos ? [] : [el('h2', 'long', `Nearest ${k.many}`)]), el('p', 'sub', f.hits.length ? k.sos ? `${f.hits.length === 1 ? k.one : `${f.hits.length} ${k.many}, closest first`}. From ${f.from}. ` : `${f.hits.length} on this campus and nearby, closest first. On foot from ${f.from}.` : 'None can be reached on foot from here.'));
      if (k.sos && canLocate && !st.here && C.mode !== 'walk') { const m = el('button', 'me', 'Use my location'); m.onclick = fromMe; c.lastChild.append(m); }
      const l = el('ul', 'near'); for (const h of top) { const li = el('li'), b = el('button'), d = el('div', '', h.p.n); d.append(el('small', '', h.p.a)); if (!h.p.sos) { const s = el('small'); s.append(now(h.p)); d.append(s); } b.append(d, el('span', '', h.len ? `${h.minutes} min` : 'Here')); b.onclick = () => { st.sel = h.p; C.look(h.p.p[0] / 10, h.p.p[1] / 10, 260); paint(); }; li.append(b); l.append(li); } c.append(l);
      if (k.sos) { if (f.kind === 'aed') c.append(el('p', 'note', data.safety.note)); const p = el('p', 'note', 'Not an emergency? Campus Safety: '); p.append(call(data.safety.line, data.safety.line)); c.append(p); }
      acts(...(f.hits.length > f.show ? [['Show more', () => { const y = c.scrollTop; f.show += 20; paint(); c.scrollTop = y; }]] : []), ['Close', () => find(null)]); more('Show list', 'Hide list');
    } else if (st.same && st.to.spot) c.append(el('p', 'note', `${st.to.n} is in the building you start from: ${st.to.a}.`));
    else if (st.same) c.append(el('p', 'note', 'Start and destination are the same building. Pick another one to get a route.'));
    else if (st.broken) c.append(el('p', 'note', `No walking route is mapped between ${st.broken.map(p => p.code || p.n).join(' and ')}.`));
    else if (st.route) {
      const r = st.route, b = el('p', 'big'), one = (n, u) => { const s = el('span'); s.append(el('b', '', n), u); return s; }, [len, unit] = nice(r.len).split(' ');
      b.append(one(r.minutes, 'min'), one(len, unit)); c.append(b); const many = r.stops.length > 1; if (many) c.append(el('p', 'note', `${r.stops.length} stops: ${r.stops.map(s => s.p.code || s.p.n).join(', then ')}.`));
      const mine = st.to.key === 'here', room = st.to.room ? `Room ${st.to.room} is ${floorHint(st.to.room) || 'inside'}. ` : '';
      if (!many) c.append(el('p', st.to.sos ? 'note warn' : 'note', room + (mine ? 'Ends at your location.' : st.to.spot ? (st.to.home && !st.to.home.near ? `Ends at a door of ${st.to.home.code || st.to.home.n}. ${st.to.sos ? (st.to.at ? `Then: ${st.to.at}.` : '') : `Look inside${st.to.a === st.to.home.n ? '' : ': ' + st.to.a.split(', ').at(-1)}.`}` : `Ends at the path closest to it.${st.to.sos && st.to.at ? ` Then: ${st.to.at}.` : ''}`) : r.legs.at(-1)?.e.kind === KIND.link ? `Ends inside ${st.to.code || st.to.n}.` : st.to.near ? `Ends at the path closest to ${st.to.code || st.to.n}; its doors are not mapped.` : `Ends at a mapped door of ${st.to.code || st.to.n}.`)));
      if (r.mode === 'covered') c.append(el('p', 'note', r.covered > 5 ? `About ${nice(r.covered)} of it is indoors or under cover.` : 'No indoor or covered stretch helps on this trip.'));
      if (r.mode === 'stepfree') c.append(el('p', r.steps ? 'note warn' : 'note', r.steps ? `No route without steps is mapped here. This one has ${r.steps === 1 ? 'one flight' : r.steps + ' flights'}.` : 'No mapped steps. ' + ['Ramps, kerbs and door types are not checked.', 'The door is mapped as wheelchair accessible. Slopes and kerbs are not checked.', 'The only mapped door is marked not wheelchair accessible.'][r.door]));
      else if (r.steps) c.append(el('p', 'note', r.steps === 1 ? 'Has one flight of steps.' : `Has ${r.steps} flights of steps.`));
      if (r.unconfirmed) c.append(el('p', 'note warn', 'Part of the indoor way is assumed, not confirmed. Doors may be locked.'));
      acts([C.auto ? 'Pause' : 'Show me', play, 'go', 'play'], ['Walk it', walkIt], ['Copy link', copy], ['Clear', () => { rows.splice(0, rows.length, { p: null }, { p: null }); st.find = null; drawRows(); reroute(); }]);
      more('Details', 'Less');
      const ol = el('ol'); for (const d of r.directions) { const li = el('li', d.arrive ? 'stop' : d.inside ? 'in' : ''), k = el('button', '', d.arrive ? `${d.arrive}. ${d.text}` : d.text); k.append(el('span', '', d.arrive ? (d.minutes ? d.minutes + ' min' : 'No walk') : nice(d.len))); k.onclick = () => { const p = pointAt(r.pts, d.at); if (C.mode === 'walk') C.place(p[0], p[1], faceAlong(r.pts, d.at)); else C.look(p[0], p[1], 220); }; li.append(k); ol.append(li); } c.append(ol);
    } else if (st.from || st.to) { const p = st.to || st.from; c.append(el('h2', '', p.code || p.n), el('p', 'sub', [p.code && p.n, p.a].filter(Boolean).join(', ')), el('p', 'note', st.to ? 'Pick a starting point to get a route.' : 'Pick a destination to get a route.')); acts([st.to ? 'Choose start' : 'Choose destination', () => type(st.to ? 0 : rows.length - 1), 'go']).classList.add('ph'); }
    else c.hidden = true;
    for (const b of $('near').children) b.setAttribute('aria-pressed', st.find?.kind === b.dataset.k); $('sos').setAttribute('aria-pressed', !!KINDS[st.find?.kind]?.sos);
    const trip = stops().filter(p => p.spot), near = st.find ? st.find.hits.filter(h => !trip.includes(h.p) && h.p !== st.sel) : []; if (rows[0].p?.spot) trip.unshift(rows[0].p); if (st.sel?.spot && !trip.includes(st.sel)) trip.unshift(st.sel);
    marks.set([...trip.map(p => ({ p, text: p.n, main: true })), ...near.map(h => ({ p: h.p }))]);
    sizes();
  }
  function sizes() { const s = document.documentElement.style; s.setProperty('--bar-h', $('bar').offsetHeight + 'px'); s.setProperty('--panel-h', $('panel').offsetHeight + 'px'); s.setProperty('--card-h', ($('card').hidden ? 0 : $('card').offsetHeight) + 'px'); }

  // ---- find the nearest ----
  const standing = () => pointPlace(graph, [C.walk.x, -C.walk.z], { key: 'stand', n: 'Where the walker is', a: 'On the map' });
  function find(kind, fresh) {
    const kept = !fresh && KINDS[kind]?.sos && KINDS[st.find?.kind]?.sos && st.find.at; // switching between emergency lists keeps the same starting point
    st.sel = null; if (!kind || st.find?.kind === kind) { st.find = null; $('card').classList.toggle('short', phone()); paint(); return; } closeList();
    // Measure from the walker while walking, else the chosen start, else this device, else the walker if they were put somewhere, else the middle of the view.
    const walking = C.mode === 'walk', at = walking ? standing() : kept || (KINDS[kind].sos && st.here) || st.from || st.here || (st.placed ? standing() : pointPlace(graph, [C.goal.x, -C.goal.z], { key: 'middle', n: 'the middle of the map', a: '' }));
    const hits = nearest(graph, at, spots.list.filter(p => p.kind === kind).map(spots.ready), KINDS[kind].sos && st.mode === 'covered' ? 'shortest' : st.mode);
    st.find = { kind, hits, show: 8, at, from: at.key === 'stand' ? 'where the walker is' : at.key === 'here' ? 'your location' : at.code || at.n };
    $('card').classList.remove('short'); paint();
    if (!walking && hits.length) { const pts = [[at.p[0] / 10, at.p[1] / 10], ...hits.slice(0, 5).map(h => [h.p.p[0] / 10, h.p.p[1] / 10])]; C.fit(pts, pads()); }
  }
  /** Measure the emergency list from where this device is. */
  function fromMe() {
    navigator.geolocation.getCurrentPosition(g => { if (closed || !st.find) return; if (found(g)) { const k = st.find.kind; st.find = null; find(k, true); } else note(g.coords.accuracy > 200 ? 'Your location is too rough to use here.' : `You're not on the ${cfg.name} campus, so your location isn't used.`); },
      () => { if (!closed) note('Your location is not available. Check the browser permission.'); }, { enableHighAccuracy: true, timeout: 10000 });
  }
  /** Route to a found place. way: keep the trip and visit it first. */
  function goTo(p, way) {
    const at = st.find?.at, walking = C.mode === 'walk', ahead = way ? (st.nav ? st.route.stops.filter(s => s.at > st.prog + 8).map(s => s.p) : stops()) : [];
    if (p.sos && st.mode === 'covered') setMode('shortest', true); // no detours in an emergency
    const from = walking ? standing() : (p.sos && at?.key === 'here' && at) || st.from || (at && at.key !== 'middle' ? at : null); if (ahead.length > MOST - 2) { note(`A trip can have up to ${MOST - 1} destinations.`); return; }
    st.find = null; rows.splice(0, rows.length, { p: from }, { p }, ...ahead.map(p => ({ p }))); drawRows(); st.sel = null; if (phone()) $('card').classList.add('short'); reroute(true); if (!from) type(0);
  }
  $('sos').onclick = () => find(KINDS[st.find?.kind]?.sos ? null : 'aed');
  $('near').replaceChildren(...Object.entries(KINDS).filter(([, v]) => !v.sos).map(([k, v]) => { const b = el('button'); b.dataset.k = k; b.setAttribute('aria-pressed', false); b.setAttribute('aria-label', `Nearest ${v.many}`); b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${v.icon}"/></svg>`; b.append(v.one); b.onclick = () => find(k); return b; }));

  // ---- drop the walker anywhere ----
  let arming = false;
  const hintText = m => (arming ? 'Click the spot where you want to stand. Esc to cancel.' : m === 'map' ? 'Drag to move, scroll to zoom, right-drag to turn. Click a building.' : 'W A S D to walk, Shift to run, [ and ] for speed' + (look === '2d' ? '.' : ', drag to look.'));
  function arm(on) { arming = on; body.classList.toggle('arming', on); $('drop').setAttribute('aria-pressed', on); $('hint').textContent = hintText(C.mode); if (on) say('Pick a spot on the map', 'You will be dropped there to walk around'); else if (!st.nav) $('banner').hidden = true; }
  function say(a, b) { $('banner').hidden = false; $('banner').children[0].textContent = a; $('banner').children[1].textContent = b; $('banner').querySelector('b').style.width = 0; }
  function dropAt([x, y], face = C.map.yaw + Math.PI) {
    const [a, b] = world.openSpot(x, y); arm(false); C.stop(); C.place(a, b, face); if (C.mode === 'map') { C.walk.d = 15; C.walk.pitch = 0.36; } st.placed = true; view('walk'); st.nav = false; $('banner').hidden = true;
    if (phone()) $('card').classList.add('short'); paint(); $('view').focus({ preventScroll: true });
  }
  $('ghost').innerHTML = $('person').innerHTML = $('drop').innerHTML;
  // The toolbar button and the person on the map both drag; what a plain click does differs.
  function draggable(btn, onClick) {
    const ghost = $('ghost'); let from = null, dragged = false;
    const over = e => document.elementFromPoint(e.clientX, e.clientY) === $('view');
    btn.onpointerdown = e => { from = [e.clientX, e.clientY]; dragged = false; btn.setPointerCapture(e.pointerId); };
    btn.onpointermove = e => {
      if (!from) return; if (!dragged && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) { dragged = true; if (C.mode === 'walk') view('map'); ghost.hidden = false; $('person').style.visibility = 'hidden'; }
      if (dragged) { ghost.style.translate = `${e.clientX}px ${e.clientY}px`; ghost.style.opacity = over(e) ? 1 : 0.5; }
    };
    btn.onpointerup = e => { if (dragged) { ghost.hidden = true; $('person').style.visibility = ''; const at = over(e) && C.spot(e); if (at) dropAt(at); } from = null; };
    btn.onpointercancel = () => { from = null; ghost.hidden = true; $('person').style.visibility = ''; };
    btn.onclick = () => { if (dragged) { dragged = false; return; } onClick(); };
  }
  draggable($('drop'), () => { const on = !arming; if (on && C.mode === 'walk') view('map'); arm(on); });
  draggable($('person'), () => dropAt([C.walk.x, -C.walk.z]));

  // ---- walking speed: the slider is exponential, so slow speeds stay easy to set ----
  const K = Math.log(FASTEST / SLOWEST);
  function setPace(t) { t = Math.min(100, Math.max(0, t)); C.walk.speed = SLOWEST * Math.exp(K * t / 100); $('pace').value = t; const k = Math.round(C.walk.speed * 3.6) + ' km/h'; $('kmh').textContent = k; $('pace').setAttribute('aria-valuetext', k); try { localStorage.setItem('pace', t); } catch { /* private mode */ } }
  let saved = null; try { saved = localStorage.getItem('pace'); } catch { /* private mode */ }
  setPace(saved === null || !Number.isFinite(+saved) ? Math.round(Math.log(STROLL / SLOWEST) / K * 100) : +saved);
  $('pace').oninput = () => setPace(+$('pace').value); $('pace').onpointerup = () => $('view').focus({ preventScroll: true });

  // ---- views ----
  function view(m) {
    if (arming && m === 'walk') arm(false);
    C.setMode(m); body.className = m; shared.uCut.value = m === 'walk' && look !== '2d' ? 1 : 0; $('v-map').setAttribute('aria-pressed', m === 'map'); $('v-walk').setAttribute('aria-pressed', m === 'walk');
    if (m === 'map') { $('banner').hidden = true; st.resume = st.nav; st.nav = false; if (st.route) frame(); } shared.uHover.value = -9;
    $('hint').textContent = hintText(m); sizes();
  }
  function enterWalk() {
    if (C.mode === 'walk') return;
    if (st.placed) { C.place(C.walk.x, -C.walk.z); view('walk'); if (st.resume && st.route) { st.nav = true; banner(); } return; } // back to where they were
    if (st.route) return walkIt();
    let best = 1e9, at = [0, 0], x = C.goal.x, y = -C.goal.z; for (const e of graph.edges) if (e.kind < 2) for (const p of e.pts) { const d = dist(p, [x, y]); if (d < best && !world.solid(...p)) { best = d; at = p; } }
    C.place(at[0], at[1], Math.PI); st.placed = true; view('walk');
  }
  function walkIt() { const p = st.route.pts; C.stop(); st.placed = true; C.place(p[0][0], p[0][1], faceAlong(p, 0)); view('walk'); st.nav = true; banner(); if (phone()) $('card').classList.add('short'); paint(); $('view').focus(); }
  function play() {
    if (C.auto) { C.auto.paused = !C.auto.paused; $('play').textContent = C.auto.paused ? 'Resume' : 'Pause'; return; }
    const r = st.route; if (phone()) $('card').classList.add('short'); st.placed = true; view('walk'); st.nav = true; C.play(r.pts, r.len, Math.min(45, Math.max(14, r.len / 30))); C.walk.d = 30; C.walk.pitch = 0.55; paint(); banner();
  }
  let last = -1;
  function banner() {
    const r = st.route; if (!st.nav || !r) return; const p = [C.walk.x, -C.walk.z]; let best = 1e9, near = 1e9, at = 0, s = 0; // a trip can use a path twice, so prefer what lies just ahead of the last known spot
    if (C.auto) at = C.auto.at; else { for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], l = dist(a, b) || 1e-6, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)), d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t); const on = s + l * t, w = d + (on < st.prog ? (st.prog - on) * 0.3 : (on - st.prog) * 0.02); if (w < near) { near = w; best = d; at = on; } s += l; } }
    st.prog = at; const stop = r.stops.slice(0, -1).findLast(x => Math.abs(x.at - at) < 8);
    const left = r.len - at, k = r.directions.findLastIndex(d => d.at <= at + 6), cur = r.directions[Math.max(k, 0)], next = r.directions[k + 1], [a, b] = $('banner').children;
    $('banner').hidden = false; $('banner').querySelector('b').style.width = at / r.len * 100 + '%';
    a.textContent = left < 8 ? `You're at ${st.to.code || st.to.n}` : best < 1e9 && best > 30 ? 'Head back to the blue line' : stop ? `Stop ${r.stops.indexOf(stop) + 1}: you're at ${stop.p.code || stop.p.n}` : cur.text;
    b.textContent = left < 8 ? (st.to.room ? `Room ${st.to.room}: ${floorHint(st.to.room) || 'inside'}` : 'End of the route') : stop ? `Next: ${r.stops[r.stops.indexOf(stop) + 1].p.code || r.stops[r.stops.indexOf(stop) + 1].p.n}, ${nice(r.stops[r.stops.indexOf(stop) + 1].at - at)}` : next ? `In ${nice(next.at - at)}: ${next.text[0].toLowerCase() + next.text.slice(1)}` : `${nice(left)} to go`;
  }
  async function copy(e) { const b = e.currentTarget, url = location.href.split('#')[0] + shareHash(); try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; } setTimeout(() => (b.textContent = 'Copy link'), 1600); }

  // ---- links: #route-BA-to-SS-room-2117-to-RL-covered, #RL, #route-here-to-SS-to-RL ----
  // Only "Copy link" makes one. The address bar never holds a route, so a reload always starts empty.
  const own = p => p?.key === 'here' || p?.key === 'stand'; // means nothing to anyone else
  const ref = p => p.key + (p.room ? '-room-' + p.room : '');
  function shareHash() { // your own location is left out: the destination is shared alone
    const a = own(st.from) ? null : st.from, to = stops().filter(p => !own(p)).map(ref), m = st.mode === 'shortest' ? '' : '-' + st.mode;
    const id = data.id === 'stg' ? '' : data.id + '-';
    return !to.length ? '#' + data.id : a || to.length > 1 ? `#${id}route-${[a ? ref(a) : 'here', ...to].join('-to-')}${m}` : `#${id}${to[0]}${m}`;
  }
  function readLink(link) {
    const h = link.replace(/^route-/, ''); if (!h) return false;
    const m = h.match(/^(.*?)(?:-(covered|stepfree))?$/), get = s => { const [, k, room] = s.match(/^(.*?)(?:-room-(\w+))?$/), p = byKey.get(k) || byKey.get(k.toUpperCase()) || spots.byKey.get(k); return p && (room ? { ...p, room: room.toUpperCase() } : p); };
    const all = m[1].split('-to-').slice(0, MOST), found = all.map(get), alone = all.length === 1, to = (alone ? found : found.slice(1)).filter(Boolean); if (!to.length) return false;
    setMode(m[2] || 'shortest', true); rows.splice(0, rows.length, { p: alone ? null : found[0] || null }, ...to.map(p => ({ p }))); drawRows(); reroute(true); return true;
  }
  function setMode(m, quiet) { st.mode = m; for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === m); summary(); if (quiet) return; const k = st.find?.kind; reroute(!k); if (k) { st.find = null; find(k); } }

  // ---- search fields ----
  let field = null, hits = [], cur = 0;
  const everything = [...data.places, ...spots.list.filter(p => !p.sos)];
  const HELP = [['aed', /^(aeds?|defib|heart|emerg|first aid|sos|911|safety)/], ['phone', /^(emergency ph|code bl|blue (ph|li))/], ['office', /^(campus (saf|pol)|police|security)/], ['shelter', /^(emergency sh|shelter)/], ['er', /^(hospital|emergency (dep|room))/]];
  const help = q => HELP.filter(([k, t]) => t.test(q.trim().toLowerCase()) && spots.list.some(p => p.kind === k)).map(([k]) => ({ key: 'find-' + k, find: k, code: '', n: `Nearest ${KINDS[k].many}`, a: 'Opens the emergency list' })).slice(-1);
  const popular = cfg.popular.map(k => byKey.get(k)).filter(Boolean);
  function openList(n) {
    field = n; const i = rows[n].el, q = i.value, typed = q && !(rows[n].p && q === label(rows[n].p)); hits = typed ? [...help(q), ...search(everything, q)] : [st.here, ...popular].filter(Boolean); cur = 0; const l = $('list'); l.replaceChildren(); l.hidden = false;
    l.style.top = i.getBoundingClientRect().bottom - $('panel').getBoundingClientRect().top + 'px'; i.setAttribute('aria-expanded', 'true');
    if (!hits.length) l.append(el('li', 'none', `Nothing matches "${q}". Try a code like BA, or a name.`));
    hits.forEach((p, i) => { const li = el('li'); li.id = 'opt' + i; li.setAttribute('role', 'option'); li.append(el('b', '', p.code || (p.ttc ? 'TTC' : p.key === 'here' ? 'You' : p.spot && !p.n.startsWith(KINDS[p.kind].one) ? KINDS[p.kind].one : ''))); const d = el('div', '', p.n); d.append(el('small', '', p.room ? `Room ${p.room}, ${floorHint(p.room) || p.a}` : p.a)); li.append(d); li.onmousedown = e => e.preventDefault(); li.onclick = () => choose(i); /* on click, so a finger can scroll the list */ l.append(li); }); mark(); room();
  }
  function mark() { [...$('list').children].forEach((li, i) => li.setAttribute('aria-selected', i === cur && !!hits.length)); if (hits.length) { rows[field].el.setAttribute('aria-activedescendant', 'opt' + cur); $('list').children[cur].scrollIntoView({ block: 'nearest' }); } }
  /** Keep the list above an on-screen keyboard. */
  const room = () => { if (field === null) return; const v = window.visualViewport; $('list').style.maxHeight = phone() && v ? Math.max(110, v.offsetTop + v.height - rows[field].el.getBoundingClientRect().bottom - 14) + 'px' : ''; };
  window.visualViewport?.addEventListener('resize', room, { signal });
  function closeList() { if (field === null) return; const i = rows[field]?.el; $('list').hidden = true; i?.setAttribute('aria-expanded', 'false'); i?.removeAttribute('aria-activedescendant'); field = null; }
  function choose(i) { const w = field, p = hits[i]; if (!p) return; closeList(); if (p.find) { const r = rows[w]; r.el.value = r.p ? label(r.p) : ''; r.el.blur(); unfold(false, true); if (st.find?.kind !== p.find) find(p.find); return; } setPlace(w, p); const gap = rows.findIndex(r => !r.p); if (gap >= 0) rows[gap].el.focus(); else { rows[w].el.blur(); if (st.route) unfold(false); } }

  // ---- the list of places: add, remove, drag to reorder ----
  const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', d); s.append(p); return s; };
  function drawRows() {
    document.activeElement?.closest?.('#rows') && document.activeElement.blur(); closeList(); const many = rows.length > 2, down = $('rows').scrollTop; $('rows').replaceChildren(); $('tools').classList.toggle('slim', many); $('swap').hidden = many; $('rows').classList.toggle('many', many);
    rows.forEach((r, n) => {
      const row = r.row = el('div', 'row'), i = r.el = el('input'), what = n ? (many ? `Destination ${n}` : 'To') : 'From', text = n ? (many ? String(n) : 'To') : 'From';
      i.id = n === 0 ? 'from' : n === rows.length - 1 ? 'to' : 'stop-' + n; i.value = r.p ? label(r.p) : ''; i.placeholder = n ? 'Where to?' : 'Building, code or room'; i.autocomplete = 'off'; i.spellcheck = false;
      for (const [k, v] of [['role', 'combobox'], ['aria-expanded', 'false'], ['aria-controls', 'list'], ['aria-autocomplete', 'list'], ['aria-label', what]]) i.setAttribute(k, v);
      if (many) { const h = el('button', 'grip'); h.setAttribute('aria-label', `Move ${what}${r.p ? ', ' + (r.p.code || r.p.n) : ''}. Drag, or press the up and down arrow keys.`); h.title = 'Drag to reorder'; h.append(icon('M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01'), el('span', '', text)); row.append(h); grip(h, r); }
      else { const l = el('label', '', text); l.htmlFor = i.id; row.append(l); }
      row.append(i);
      if (many) { const x = el('button', 'x'); x.setAttribute('aria-label', `Remove ${what}`); x.append(icon('M7 7l10 10M17 7L7 17')); x.onclick = () => { rows.splice(rows.indexOf(r), 1); drawRows(); reroute(true); }; row.append(x); }
      i.onfocus = () => { i.select(); openList(rows.indexOf(r)); }; i.onclick = () => { if (field !== rows.indexOf(r)) openList(rows.indexOf(r)); }; i.oninput = () => openList(rows.indexOf(r));
      i.onblur = () => { closeList(); if (!i.value.trim() && r.p) setPlace(rows.indexOf(r), null); else i.value = r.p ? label(r.p) : ''; };
      i.onkeydown = e => { const w = rows.indexOf(r); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (field !== w) return openList(w); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1); mark(); } else if (e.key === 'Enter' && field !== null) { e.preventDefault(); choose(cur); } else if (e.key === 'Escape') { e.stopPropagation(); i.blur(); } };
      $('rows').append(row);
    });
    $('rows').scrollTop = down; $('add').disabled = rows.length >= MOST; $('add').title = rows.length >= MOST ? `A trip can have up to ${MOST - 1} destinations` : ''; sizes();
  }
  function moveRow(a, b) { if (a === b || b < 0 || b >= rows.length) return false; rows.splice(b, 0, rows.splice(a, 1)[0]); drawRows(); reroute(true); return true; }
  function grip(h, r) {
    let y0 = null, tall = 0, to = 0; const box = $('rows');
    h.onpointerdown = e => { if (e.button) return; closeList(); y0 = e.clientY + box.scrollTop; to = rows.indexOf(r); tall = rows[1].row.offsetTop - rows[0].row.offsetTop; h.setPointerCapture(e.pointerId); r.row.classList.add('held'); $('rows').classList.add('sorting'); };
    h.onpointermove = e => {
      if (y0 === null) return; const edge = box.getBoundingClientRect(); if (e.clientY < edge.top + 24) box.scrollTop -= 14; else if (e.clientY > edge.bottom - 24) box.scrollTop += 14; // a long list scrolls along
      const a = rows.indexOf(r), dy = Math.min((rows.length - 1 - a) * tall, Math.max(-a * tall, e.clientY + box.scrollTop - y0)); to = a + Math.round(dy / tall);
      rows.forEach((q, i) => { q.row.style.translate = '0 ' + (q === r ? dy : i > a && i <= to ? -tall : i < a && i >= to ? tall : 0) + 'px'; });
    };
    const end = drop => { if (y0 === null) return; y0 = null; $('rows').classList.remove('sorting'); r.row.classList.remove('held'); for (const q of rows) q.row.style.translate = ''; if (drop) moveRow(rows.indexOf(r), to); };
    h.onpointerup = () => end(true); h.onpointercancel = () => end(false);
    h.onkeydown = e => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); if (moveRow(rows.indexOf(r), rows.indexOf(r) + d)) r.row.querySelector('.grip').focus(); };
  }
  /** Add a destination at the end, or fill the first empty one. Without a place, leave it ready for typing. */
  function addStop(p) {
    let n = rows.findIndex((r, i) => i && !r.p); if (n < 0) { if (rows.length >= MOST) { note(`A trip can have up to ${MOST - 1} destinations.`); return; } n = rows.push({ p: null }) - 1; drawRows(); }
    if (p) setPlace(n, p); else type(n);
  }
  $('add').onclick = () => addStop(); drawRows();
  $('swap').onclick = () => { rows.reverse(); drawRows(); reroute(true); };
  for (const b of $('modes').children) b.onclick = () => setMode(b.dataset.m);
  $('v-map').onclick = () => view('map'); $('v-walk').onclick = enterWalk;
  $('fold').onclick = () => { if (!st.from && !st.to) type(rows.length - 1); else unfold(true); }; $('done').onclick = () => unfold(false);
  $('view').addEventListener('pointerdown', () => { shut = page.classList.contains('open'); unfold(false, true); }); unfold(false, true);
  { let y = null; const c = $('card'); // swipe the card up for more, down for less
    c.ontouchstart = e => { y = e.touches.length === 1 && c.scrollTop <= 0 ? e.touches[0].clientY : null; };
    c.ontouchend = e => { if (y === null || !$('more') || !phone()) return; const d = e.changedTouches[0].clientY - y, short = c.classList.contains('short'); if (short ? d < -30 : d > 50 && c.scrollTop <= 0) tuck(!short); y = null; }; }
  const links = () => { const on = !S.links.group.visible; S.links.group.visible = on; $('v-links').setAttribute('aria-pressed', on); $('legend').hidden = !on; }; $('v-links').onclick = links;
  $('zin').onclick = () => (C.goal.d = Math.max(60, C.goal.d / 1.5)); $('zout').onclick = () => (C.goal.d = Math.min(3000, C.goal.d * 1.5));
  $('north').onclick = () => { C.goal.yaw = Math.round(C.goal.yaw / (2 * Math.PI)) * 2 * Math.PI; };
  addEventListener('keydown', e => {
    if (e.target.matches('input:not([type=range])') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); type(rows.length - 1); } else if (e.code === 'KeyM') C.mode === 'map' ? enterWalk() : view('map'); else if (e.code === 'KeyT') links(); else if (e.key === '[' || e.key === ']') setPace(+$('pace').value + (e.key === ']' ? 8 : -8));
    else if (e.code === 'Space' && C.auto && !e.target.matches('button')) { e.preventDefault(); play(); } else if (e.key === 'Escape') { if (arming) arm(false); else if (C.auto) { C.stop(); paint(); } else if (st.sel) { st.sel = null; paint(); } else if (st.find) find(null); else if (C.mode === 'walk') view('map'); }
  }, { signal });

  // ---- 2D and 3D ----
  function wear(l) {
    look = l; store('look', l); S.setLook(l); C.relook(); for (const b of $('looks').children) b.setAttribute('aria-pressed', b.dataset.look === l);
    shared.uCut.value = C.mode === 'walk' && l !== '2d' ? 1 : 0; if (st.route && C.mode === 'map') frame(); $('hint').textContent = hintText(C.mode); sizes();
  }
  for (const b of $('looks').children) b.onclick = () => wear(b.dataset.look);

  // ---- touch joystick ----
  const sk = $('stick'), nub = sk.firstElementChild; let sid = null; const move = e => { const r = sk.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / 45, y = (e.clientY - r.top - r.height / 2) / 45; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } C.stick.x = x; C.stick.y = -y; C.stick.run = l > 1.25; nub.style.transform = `translate(${x * 34}px,${y * 34}px)`; };
  sk.onpointerdown = e => { sid = e.pointerId; sk.setPointerCapture(sid); move(e); }; sk.onpointermove = e => { if (e.pointerId === sid) move(e); }; sk.onpointerup = sk.onpointercancel = () => { sid = null; C.stick.x = C.stick.y = 0; nub.style.transform = ''; };

  // ---- live location, only where the page is allowed to ask ----
  // Remember where the device is, if that is on campus and the fix is good enough to mean something.
  function found(g) {
    const [x, y] = metres(cfg, g); if (!onCampus(data.core, x, y) || g.coords.accuracy > 200) return false;
    st.here = pointPlace(graph, [x, y], { key: 'here', n: 'My location', a: 'From your device' }); S.pins[2].visible = true; S.pins[2].position.set(x, 0.4, -y); return true;
  }
  // Start from here unless a start was already chosen, typed or came with the link.
  function locate(g) {
    if (!found(g)) return; const free = !st.from && !rows[0].el.value.trim() && !stops().some(p => p.key === 'here');
    if (!st.placed) C.place(...world.openSpot(st.here.p[0] / 10, st.here.p[1] / 10), Math.PI);
    if (free) { setPlace('from', st.here, true); reroute(C.mode === 'map' && !arming); if (field === 0) openList(0); }
  }
  let watch = null;
  if (canLocate) {
    $('locate').hidden = false;
    $('locate').onclick = () => {
      if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; S.pins[2].visible = false; note('Location off'); return; } let first = true;
      watch = navigator.geolocation.watchPosition(g => {
        const [x, y] = metres(cfg, g); if (!onCampus(data.core, x, y)) { note(`You're not on the ${cfg.name} campus, so your location isn't used.`); return; }
        if (first && found(g) && !st.from && !stops().some(p => p.key === 'here')) { setPlace('from', st.here, true); reroute(); }
        C.stop(); C.place(x, y, first ? C.walk.face : undefined); S.pins[2].visible = true; S.pins[2].position.set(x, 0.4, -y); if (first) { first = false; if (C.mode === 'map') C.look(x, y, 260); } banner();
      }, () => { note('Your location is not available. Check the browser permission.'); watch = null; }, { enableHighAccuracy: true });
    };
  }
  function note(t) { $('banner').hidden = false; $('banner').children[0].textContent = t; $('banner').children[1].textContent = ''; setTimeout(() => { if (!st.nav && !closed) $('banner').hidden = true; }, 4000); }

  // ---- frame loop ----
  let W = 0, H = 0, t0 = performance.now(), slow = 0, ratio = Math.min(devicePixelRatio, 2); const still = matchMedia('(prefers-reduced-motion: reduce)');
  function resize() { const w = innerWidth, h = innerHeight; if (!w || !h) return; W = w; H = h; S.renderer.setPixelRatio(ratio); S.renderer.setSize(W, H, false); S.camera.aspect = W / H; S.camera.updateProjectionMatrix(); C.resize(W, H); sizes(); }
  addEventListener('resize', () => { resize(); if (st.route && C.mode === 'map') frame(); }, { signal }); resize();
  const v = new S.THREE.Vector3();
  function person() { // the walker's pin on the map
    v.set(C.walk.x, 0, C.walk.z).project(S.camera); $('person').style.translate = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 ? `${(v.x + 1) * W / 2}px ${(1 - v.y) * H / 2}px` : '-999px 0';
  }
  function tick(now) {
    if (closed) return;
    const dt = Math.min((now - t0) / 1000, 0.1); t0 = now; C.step(dt); shared.uMe.value.set(C.walk.x, 1.5, C.walk.z); if (!still.matches) shared.uTime.value = now / 1000 % 1000;
    if (st.nav && now - last > 120) { last = now; banner(); }
    S.camera.updateMatrixWorld(); if (C.mode === 'map') person(); labels(W, H, { trip: [st.from, ...stops()].map(p => p?.key || '').join('|'), walking: C.mode === 'walk' && look !== '2d', focus: C.walk }); marks.update(W, H, C.mode === 'walk' && look !== '2d' ? C.walk : null); $('needle').style.rotate = C.map.yaw + 'rad';
    S.renderer.render(S.scene, S.camera);
    slow = dt > 0.045 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45 && ratio > 1) { ratio = Math.max(1, ratio - 0.5); slow = 0; resize(); } // keep weak phones smooth
    requestAnimationFrame(tick);
  }
  if (phone()) $('card').classList.add('short');
  C.place(...world.openSpot(...cfg.stand), Math.PI); // somewhere central, until someone moves them
  wear(look); view('map'); readLink(link); Object.assign(C.map, C.goal); paint();
  requestAnimationFrame(tick); $('boot').classList.add('off'); window.repaired(); document.fonts?.ready.then(sizes);
  window.campus = { C, S, st, view, play, data, get look() { return look; } }; // handy in the console, and used by the browser check
  return {
    locate, busy: () => !!(st.from || st.to || st.placed || st.find || field !== null),
    close() { closed = true; over.abort(); C.stop(); closeList(); if (watch !== null) navigator.geolocation.clearWatch(watch); S.renderer.dispose(); S.renderer.forceContextLoss(); },
  };
}
