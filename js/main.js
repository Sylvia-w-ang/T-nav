import { buildGraph, findRoute, search, floorHint, dist, KIND, pointPlace, onCampus } from './router.js';
import { createScene, shared } from './scene.js';
import { createLabels } from './labels.js';
import { createControls, createWorld, pointAt, STROLL, SLOWEST, FASTEST } from './controls.js';

const $ = id => document.getElementById(id), body = document.body, el = (t, c, s) => { const e = document.createElement(t); if (c) e.className = c; if (s !== undefined) e.textContent = s; return e; };
const fail = m => { $('boot').classList.remove('off'); $('boot').firstElementChild.textContent = m; };
const nice = m => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.max(5, Math.round(m / 5) * 5) + ' m');

// ---- which campus ----
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const clearHash = () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed */ } };
let look = store('look') === '2d' ? '2d' : '3d', campuses, app = null, tokens = {}, fix = null, turn = 0, chosen = false;

async function json(url, onBytes) {
  const r = await fetch(url); if (!r.ok) throw Error(r.status);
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
  } catch (e) { if (mine !== turn) return; console.error(e); fail(/webgl/i.test(e.message) ? 'This map needs WebGL, and this browser has it turned off.' : 'The campus data did not load. Check your connection and reload.'); }
}
const metres = (c, g) => [(g.coords.longitude - c.origin[0]) * 111320 * Math.cos(c.origin[1] * Math.PI / 180), (g.coords.latitude - c.origin[1]) * 111132];
/** Links look like #RL, #route-BA-to-SS-covered, #utm or #utsc-route-IC-to-SW. No campus means St. George. */
function parse(raw) { const [, id, rest] = raw.match(/^(?:(stg|utm|utsc)(?:-|$))?(.*)$/); return raw && raw !== 'BA-to-RL' ? { id: id || 'stg', rest } : null; } // early versions put BA-to-RL in everyone's address bar
const pol = document.permissionsPolicy || document.featurePolicy, canLocate = !!navigator.geolocation && isSecureContext && (pol ? pol.allowsFeature('geolocation') : window.top === window);

async function boot() {
  [campuses, tokens] = await Promise.all([json('data/campuses.json'), json('data/realistic.json').catch(() => ({}))]);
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
boot().catch(e => { console.error(e); fail('The campus data did not load. Check your connection and reload.'); });

function start(data, cfg, link) {
  const over = new AbortController(), { signal } = over; let closed = false;
  $('view').replaceWith($('view').cloneNode()); $('labels').replaceChildren(); $('view').setAttribute('aria-label', `3D map of the ${cfg.name} campus`);
  $('from').value = $('to').value = ''; $('v-links').setAttribute('aria-pressed', false); $('legend').hidden = true; $('ghost').hidden = true; $('person').style.visibility = '';
  const graph = buildGraph(data), S = createScene($('view'), data), world = createWorld(data, graph), labels = createLabels($('labels'), data, S);
  const byKey = new Map(data.places.map(p => [p.key, p])), byB = new Map(); for (const p of data.places) if (p.b >= 0 && !byB.has(p.b)) byB.set(p.b, p);
  const st = { from: null, to: null, mode: $('modes').querySelector('[aria-pressed=true]').dataset.m, route: null, sel: null, nav: false, me: null };
  S.links.fill(graph.edges, new Set(data.places.map(p => p.h)));

  const C = createControls($('view'), S, world, {
    wide: w => { shared.uWide.value = w; const k = w < 1 ? 1.1 : w * 2.1; S.pins.forEach(p => p.scale.setScalar(k)); },
    hover: b => { shared.uHover.value = b < 0 ? -9 : b; $('view').classList.toggle('over', byB.has(b)); },
    pick: (b, at) => { closeList(); if (arming) { if (at) dropAt(at); return; } const p = byB.get(b); if (!p) { if (st.sel) { st.sel = null; paint(); } return; } st.sel = p; paint(); },
    drop: at => dropAt(at, C.walk.yaw + Math.PI),
    auto: (on, arrived) => { const b = $('play'); if (b) b.textContent = on ? 'Pause' : 'Show me'; if (arrived) banner(); },
  }, { view: cfg.view, signal });

  // ---- state → screen ----
  const label = p => (p.code ? p.code + (p.room ? ' ' + p.room : '') + '  ' : '') + p.n;
  function setPlace(which, p, quiet) { st[which] = p; $(which).value = p ? label(p) : ''; st.sel = null; if (!quiet) reroute(true); }
  function reroute(fit) {
    C.stop(); st.nav = st.resume = false; $('banner').hidden = true;
    const { from, to } = st, same = from && to && (from.key === to.key || (from.b >= 0 && from.b === to.b));
    st.route = from && to && !same ? findRoute(graph, from, to, st.mode) : null; st.same = same;
    const r = st.route; S.route.set(r?.pts); shared.uFrom.value = from ? from.b : -9; shared.uTo.value = to ? to.b : -9; if (from?.b < 0) shared.uFrom.value = -9; if (to?.b < 0) shared.uTo.value = -9;
    S.pins.slice(0, 2).forEach((p, i) => { p.visible = !!r; if (r) { const q = i ? r.pts.at(-1) : r.pts[0]; p.position.x = q[0]; p.position.z = -q[1]; } });
    if (r && !st.placed && from.key !== 'here') { const m = pointAt(r.pts, r.len * 0.45); C.place(...world.openSpot(m[0] + 40, m[1] + 45), Math.PI); } // wait beside the route, in view
    paint();
    if (fit) { if (r) { if (C.mode === 'walk') { C.place(r.pts[0][0], r.pts[0][1], faceAlong(r.pts, 0)); st.nav = true; banner(); } else frame(); } else { const p = to || from; if (p) C.look(p.p[0] / 10, p.p[1] / 10); } }
  }
  const faceAlong = (pts, d) => { const p = pointAt(pts, d), q = pointAt(pts, d + 8); return Math.atan2(q[0] - p[0], -(q[1] - p[1])); };
  const phone = () => innerWidth <= 760;
  function frame() { C.fit(st.route.pts, phone() ? { l: 20, r: 20, t: $('panel').offsetHeight + $('bar').offsetHeight + 30, b: $('card').offsetHeight + 60 } : { l: 385, r: 80, t: 80, b: 60 }); }

  function paint() {
    const c = $('card'); c.replaceChildren(); c.hidden = false; const short = c.classList.contains('short');
    const acts = (...b) => { const d = el('div', 'acts'); for (const [t, f, cls, id] of b) { const x = el('button', cls, t); if (id) x.id = id; x.onclick = f; d.append(x); } c.append(d); return d; };
    if (st.sel) {
      const p = st.sel; c.append(el('h2', '', p.code || p.n)); c.append(el('p', 'sub', [p.code && p.n, p.a].filter(Boolean).join(', ') || 'Building'));
      acts(['Go here', () => setPlace('to', p), 'go'], ['Start here', () => setPlace('from', p)], ['Close', () => { st.sel = null; paint(); }]);
    } else if (st.same) c.append(el('p', 'note', 'Start and destination are the same building. Pick another one to get a route.'));
    else if (st.from && st.to && !st.route) c.append(el('p', 'note', 'No walking route is mapped between these two places.'));
    else if (st.route) {
      const r = st.route, b = el('p', 'big'), one = (n, u) => { const s = el('span'); s.append(el('b', '', n), u); return s; }, [len, unit] = nice(r.len).split(' ');
      b.append(one(r.minutes, 'min'), one(len, unit)); c.append(b);
      const mine = st.to.key === 'here', room = st.to.room ? `Room ${st.to.room} is ${floorHint(st.to.room) || 'inside'}. ` : '';
      c.append(el('p', 'note', room + (mine ? 'Ends at your location.' : r.legs.at(-1)?.e.kind === KIND.link ? `Ends inside ${st.to.code || st.to.n}.` : st.to.near ? `Ends at the path closest to ${st.to.code || st.to.n}; its doors are not mapped.` : `Ends at a mapped door of ${st.to.code || st.to.n}.`)));
      if (r.mode === 'covered') c.append(el('p', 'note', r.covered > 5 ? `About ${nice(r.covered)} of it is indoors or under cover.` : 'No indoor or covered stretch helps on this trip.'));
      if (r.mode === 'stepfree') c.append(el('p', r.steps ? 'note warn' : 'note', r.steps ? `No route without steps is mapped here. This one has ${r.steps === 1 ? 'one flight' : r.steps + ' flights'}.` : 'No mapped steps. ' + ['Ramps, kerbs and door types are not checked.', 'The door is mapped as wheelchair accessible. Slopes and kerbs are not checked.', 'The only mapped door is marked not wheelchair accessible.'][r.door]));
      else if (r.steps) c.append(el('p', 'note', r.steps === 1 ? 'Has one flight of steps.' : `Has ${r.steps} flights of steps.`));
      if (r.unconfirmed) c.append(el('p', 'note warn', 'Part of the indoor way is assumed, not confirmed. Doors may be locked.'));
      acts([C.auto ? 'Pause' : 'Show me', play, 'go', 'play'], ['Walk it', walkIt], ['Copy link', copy], ['Clear', () => { st.from = st.to = null; $('from').value = $('to').value = ''; reroute(); }]);
      const more = el('button', '', short ? 'Steps' : 'Hide steps'); more.id = 'more'; more.onclick = () => { c.classList.toggle('short'); more.textContent = c.classList.contains('short') ? 'Steps' : 'Hide steps'; sizes(); }; c.querySelector('.acts').append(more);
      const ol = el('ol'); for (const d of r.directions) { const li = el('li', d.inside ? 'in' : ''), k = el('button', '', d.text); k.append(el('span', '', nice(d.len))); k.onclick = () => { const p = pointAt(r.pts, d.at); if (C.mode === 'walk') C.place(p[0], p[1], faceAlong(r.pts, d.at)); else C.look(p[0], p[1], 220); }; li.append(k); ol.append(li); } c.append(ol);
    } else if (st.from || st.to) { const p = st.to || st.from; c.append(el('h2', '', p.code || p.n), el('p', 'sub', [p.code && p.n, p.a].filter(Boolean).join(', ')), el('p', 'note', st.to ? 'Pick a starting point to get a route.' : 'Pick a destination to get a route.')); }
    else c.hidden = true;
    sizes();
  }
  function sizes() { const s = document.documentElement.style; s.setProperty('--bar-h', $('bar').offsetHeight + 'px'); s.setProperty('--panel-h', $('panel').offsetHeight + 'px'); s.setProperty('--card-h', ($('card').hidden ? 0 : $('card').offsetHeight) + 'px'); }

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
    const r = st.route; if (!st.nav || !r) return; const p = [C.walk.x, -C.walk.z]; let best = 1e9, at = 0, s = 0;
    if (C.auto) at = C.auto.at; else { for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], l = dist(a, b) || 1e-6, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)), d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t); if (d < best) { best = d; at = s + l * t; } s += l; } }
    const left = r.len - at, k = r.directions.findLastIndex(d => d.at <= at + 6), cur = r.directions[Math.max(k, 0)], next = r.directions[k + 1], [a, b] = $('banner').children;
    $('banner').hidden = false; $('banner').querySelector('b').style.width = at / r.len * 100 + '%';
    a.textContent = left < 8 ? `You're at ${st.to.code || st.to.n}` : best < 1e9 && best > 30 ? 'Head back to the blue line' : cur.text;
    b.textContent = left < 8 ? (st.to.room ? `Room ${st.to.room}: ${floorHint(st.to.room) || 'inside'}` : 'End of the route') : next ? `In ${nice(next.at - at)}: ${next.text[0].toLowerCase() + next.text.slice(1)}` : `${nice(left)} to go`;
  }
  async function copy(e) { const b = e.currentTarget, url = location.href.split('#')[0] + shareHash(); try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; } setTimeout(() => (b.textContent = 'Copy link'), 1600); }

  // ---- links: #route-BA-to-SS-room-2117-covered, #RL ----
  // Only "Copy link" makes one. The address bar never holds a route, so a reload always starts empty.
  const ref = p => p.key + (p.room ? '-room-' + p.room : '');
  function shareHash() { // your own location is left out: the destination is shared alone
    const [a, b] = [st.from, st.to].map(p => (p && p.key !== 'here' ? p : null)), m = st.mode === 'shortest' ? '' : '-' + st.mode;
    const id = data.id === 'stg' ? '' : data.id + '-';
    return a && b ? `#${id}route-${ref(a)}-to-${ref(b)}${m}` : b ? `#${id}${ref(b)}${m}` : '#' + data.id;
  }
  function readLink(link) {
    const h = link.replace(/^route-/, ''); if (!h) return false;
    const m = h.match(/^(.*?)(?:-(covered|stepfree))?$/), get = s => { const [, k, room] = s.match(/^(.*?)(?:-room-(\w+))?$/), p = byKey.get(k) || byKey.get(k.toUpperCase()); return p && (room ? { ...p, room: room.toUpperCase() } : p); };
    const [a, b] = m[1].split('-to-').map(get); if (!a) return false;
    setMode(m[2] || 'shortest', true); if (b) { setPlace('from', a, true); setPlace('to', b); } else { setPlace('from', null, true); setPlace('to', a); } return true;
  }
  function setMode(m, quiet) { st.mode = m; for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === m); if (!quiet) reroute(true); }

  // ---- search fields ----
  let field = null, hits = [], cur = 0;
  const popular = cfg.popular.map(k => byKey.get(k)).filter(Boolean);
  function openList(which) {
    field = which; const q = $(which).value, typed = q && !(st[which] && q === label(st[which])); hits = typed ? search(data.places, q) : [st.here, ...popular].filter(Boolean); cur = 0; const l = $('list'); l.replaceChildren(); l.hidden = false;
    l.style.top = $(which).getBoundingClientRect().bottom - $('panel').getBoundingClientRect().top + 'px'; $(which).setAttribute('aria-expanded', 'true');
    if (!hits.length) l.append(el('li', 'none', `Nothing matches "${q}". Try a code like BA, or a name.`));
    hits.forEach((p, i) => { const li = el('li'); li.id = 'opt' + i; li.setAttribute('role', 'option'); li.append(el('b', '', p.code || (p.ttc ? 'TTC' : p.key === 'here' ? 'You' : ''))); const d = el('div', '', p.n); d.append(el('small', '', p.room ? `Room ${p.room}, ${floorHint(p.room) || p.a}` : p.a)); li.append(d); li.onpointerdown = e => { e.preventDefault(); choose(i); }; l.append(li); }); mark();
  }
  function mark() { [...$('list').children].forEach((li, i) => li.setAttribute('aria-selected', i === cur && !!hits.length)); if (hits.length) { $(field).setAttribute('aria-activedescendant', 'opt' + cur); $('list').children[cur].scrollIntoView({ block: 'nearest' }); } }
  function closeList() { if (!field) return; $('list').hidden = true; $(field).setAttribute('aria-expanded', 'false'); $(field).removeAttribute('aria-activedescendant'); field = null; }
  function choose(i) { const w = field, p = hits[i]; if (!p) return; closeList(); setPlace(w, p); if (w === 'to' && !st.from) $('from').focus(); else if (w === 'from' && !st.to) $('to').focus(); else $(w).blur(); }
  for (const w of ['from', 'to']) {
    const i = $(w); i.onfocus = () => { i.select(); openList(w); }; i.onclick = () => { if (field !== w) openList(w); }; i.oninput = () => openList(w);
    i.onblur = () => { closeList(); if (!i.value.trim() && st[w]) setPlace(w, null); else i.value = st[w] ? label(st[w]) : ''; };
    i.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (field !== w) return openList(w); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1); mark(); } else if (e.key === 'Enter' && field) { e.preventDefault(); choose(cur); } else if (e.key === 'Escape') { e.stopPropagation(); i.blur(); } };
  }
  $('swap').onclick = () => { const { from, to } = st; setPlace('from', to, true); setPlace('to', from, true); reroute(true); };
  for (const b of $('modes').children) b.onclick = () => setMode(b.dataset.m);
  $('v-map').onclick = () => view('map'); $('v-walk').onclick = enterWalk;
  const links = () => { const on = !S.links.group.visible; S.links.group.visible = on; $('v-links').setAttribute('aria-pressed', on); $('legend').hidden = !on; }; $('v-links').onclick = links;
  $('zin').onclick = () => (C.goal.d = Math.max(60, C.goal.d / 1.5)); $('zout').onclick = () => (C.goal.d = Math.min(3000, C.goal.d * 1.5));
  $('north').onclick = () => { C.goal.yaw = Math.round(C.goal.yaw / (2 * Math.PI)) * 2 * Math.PI; };
  addEventListener('keydown', e => {
    if (e.target.matches('input:not([type=range])') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); if (C.mode === 'walk' && phone()) view('map'); $('to').focus(); } else if (e.code === 'KeyM') C.mode === 'map' ? enterWalk() : view('map'); else if (e.code === 'KeyT') links(); else if (e.key === '[' || e.key === ']') setPace(+$('pace').value + (e.key === ']' ? 8 : -8));
    else if (e.code === 'Space' && C.auto && !e.target.matches('button')) { e.preventDefault(); play(); } else if (e.key === 'Escape') { if (arming) arm(false); else if (C.auto) { C.stop(); paint(); } else if (st.sel) { st.sel = null; paint(); } else if (C.mode === 'walk') view('map'); }
  }, { signal });

  // ---- touch joystick ----
  // ---- 2D, 3D and realistic ----
  let real = null, asking = 0;
  const token = () => tokens.cesiumToken || store('ion') || '';
  function wear(l) {
    look = l; if (l !== 'real') store('look', l); // realistic is never reopened by itself: each opening counts against the free monthly allowance
    real?.show(l === 'real'); S.setLook(l, l === 'real' ? real : null); C.relook(); body.dataset.look = l; for (const b of $('looks').children) b.setAttribute('aria-pressed', b.dataset.look === l);
    shared.uCut.value = C.mode === 'walk' && l !== '2d' ? 1 : 0; $('tiles').hidden = l !== 'real'; if (st.route && C.mode === 'map') frame(); $('hint').textContent = hintText(C.mode); sizes();
  }
  async function choose(l) {
    const mine = ++asking; if (l !== 'real') return wear(l); if (real) return wear(l);
    if (window.top !== window) { note('The realistic view only works on the website, not in this preview.'); return wear(look === 'real' ? '3d' : look); }
    if (!token()) { $('setup').showModal(); if (look === 'real') wear('3d'); return; }
    note('Loading the realistic view');
    try {
      const [mod, hills] = await Promise.all([import('./realistic.js'), json(`data/${data.id}-hills.json`)]); if (closed || mine !== asking) return;
      const samples = graph.edges.filter(e => e.kind < 2 || e.kind === KIND.street).flatMap(e => e.pts).filter(p => !world.solid(...p));
      const view = mod.createRealistic(S, cfg, hills, token(), samples, {
        focus: () => (C.mode === 'walk' ? C.walk : C.goal), moved: () => S.relay(), ready: () => { if (!st.nav) $('banner').hidden = true; },
        failed: e => { console.warn('realistic view:', e?.message); real?.dispose(); real = null; store('ion', ''); if (closed) return; if (look === 'real') wear('3d'); note('The realistic view did not load. The Cesium token may be wrong or the free monthly allowance used up.'); },
      });
      real = view; wear('real');
    } catch (e) { console.warn(e); if (!closed && mine === asking) { if (look === 'real') wear('3d'); note('The realistic view did not load. Check your connection.'); } }
  }
  for (const b of $('looks').children) b.onclick = () => choose(b.dataset.look);
  $('setup').querySelector('form').onsubmit = e => { if (e.submitter?.value !== 'try') return; const v = $('ion').value.trim(); if (!v) { e.preventDefault(); $('ion').focus(); return; } store('ion', v); choose('real'); };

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
    if (!found(g)) return; const free = !st.from && !$('from').value.trim() && st.to?.key !== 'here';
    if (!st.placed) C.place(...world.openSpot(st.here.p[0] / 10, st.here.p[1] / 10), Math.PI);
    if (free) { setPlace('from', st.here, true); reroute(C.mode === 'map' && !arming); if (field === 'from') openList('from'); }
  }
  let watch = null;
  if (canLocate) {
    $('locate').hidden = false;
    $('locate').onclick = () => {
      if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; S.pins[2].visible = false; note('Location off'); return; } let first = true;
      watch = navigator.geolocation.watchPosition(g => {
        const [x, y] = metres(cfg, g); if (!onCampus(data.core, x, y)) { note(`You're not on the ${cfg.name} campus, so your location isn't used.`); return; }
        if (first && found(g) && !st.from && st.to?.key !== 'here') { setPlace('from', st.here, true); reroute(); }
        C.stop(); C.place(x, y, first ? C.walk.face : undefined); S.pins[2].visible = true; S.pins[2].position.set(x, 0.4, -y); if (first) { first = false; if (C.mode === 'map') C.look(x, y, 260); } banner();
      }, () => { note('Your location is not available. Check the browser permission.'); watch = null; }, { enableHighAccuracy: true });
    };
  }
  function note(t) { $('banner').hidden = false; $('banner').children[0].textContent = t; $('banner').children[1].textContent = ''; setTimeout(() => { if (!st.nav && !closed) $('banner').hidden = true; }, 4000); }

  // ---- frame loop ----
  let W = 0, H = 0, t0 = performance.now(), slow = 0, told = 0, ratio = Math.min(devicePixelRatio, 2); const still = matchMedia('(prefers-reduced-motion: reduce)');
  function resize() { const w = innerWidth, h = innerHeight; if (!w || !h) return; W = w; H = h; S.renderer.setPixelRatio(ratio); S.renderer.setSize(W, H, false); S.camera.aspect = W / H; S.camera.updateProjectionMatrix(); C.resize(W, H); sizes(); }
  addEventListener('resize', () => { resize(); if (st.route && C.mode === 'map') frame(); }, { signal }); resize();
  const v = new S.THREE.Vector3();
  function person() { // the walker's pin on the map
    v.set(C.walk.x, S.land.at(C.walk.x, -C.walk.z), C.walk.z).project(S.camera); $('person').style.translate = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 ? `${(v.x + 1) * W / 2}px ${(1 - v.y) * H / 2}px` : '-999px 0';
  }
  function tick(now) {
    if (closed) return;
    const dt = Math.min((now - t0) / 1000, 0.1); t0 = now; C.step(dt); shared.uMe.value.set(C.walk.x, 1.5 + (C.walk.y || 0), C.walk.z); for (const p of S.pins) if (p.visible) p.position.y = 0.4 + S.land.at(p.position.x, -p.position.z); if (!still.matches) shared.uTime.value = now / 1000 % 1000;
    if (st.nav && now - last > 120) { last = now; banner(); }
    S.camera.updateMatrixWorld(); if (C.mode === 'map') person(); labels(W, H, { from: st.from, to: st.to, walking: C.mode === 'walk' && look !== '2d', focus: C.walk }); $('needle').style.rotate = C.map.yaw + 'rad';
    if (look === 'real' && real) { real.update(); if (now - told > 1000) { told = now; $('tiles').querySelector('span').textContent = real?.credit() || ''; } }
    S.renderer.render(S.scene, S.camera);
    slow = dt > 0.045 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45 && ratio > 1) { ratio = Math.max(1, ratio - 0.5); slow = 0; resize(); } // keep weak phones smooth
    requestAnimationFrame(tick);
  }
  if (phone()) $('card').classList.add('short');
  C.place(...world.openSpot(...cfg.stand), Math.PI); // somewhere central, until someone moves them
  const want = look; wear(want === '2d' ? '2d' : '3d'); view('map'); readLink(link); if (want === 'real') choose('real'); Object.assign(C.map, C.goal); paint();
  requestAnimationFrame(tick); $('boot').classList.add('off'); document.fonts?.ready.then(sizes);
  window.campus = { C, S, st, view, play, data, choose, get look() { return look; }, get real() { return real; } }; // handy in the console, and used by the browser check
  return {
    locate, busy: () => !!(st.from || st.to || st.placed || field),
    close() { closed = true; over.abort(); C.stop(); closeList(); real?.dispose(); if (watch !== null) navigator.geolocation.clearWatch(watch); S.renderer.dispose(); S.renderer.forceContextLoss(); },
  };
}
