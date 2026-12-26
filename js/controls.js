// Camera rigs, input and walking. Two modes: 'map' (pan, zoom, turn) and 'walk' (third person).
import { dist } from './router.js';
export const STROLL = 3.4, SLOWEST = 1.4, FASTEST = 60; // metres per second
const FAR = 3000; // metres, furthest zoom
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createWorld(data, graph) {
  const [W0, S0, E0, N0] = data.core.map((v, i) => v + (i < 2 ? -210 : 210)); // walkable limits
  const inX = v => clamp(v, W0, E0), inY = v => clamp(v, S0, N0);
  const C = 12, cells = new Map(), key = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C), put = (x0, y0, x1, y1, o) => { for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(y0 / C); j <= Math.floor(y1 / C); j++) { const k = i + ',' + j; (cells.get(k) || cells.set(k, { s: [], e: [] }).get(k))[o.r ? 's' : 'e'].push(o); } };
  for (const s of data.solids) { if (s.lo > 22) continue; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; s.r[0].forEach((v, i) => { v /= 10; if (i % 2) { b = Math.min(b, v); d = Math.max(d, v); } else { a = Math.min(a, v); c = Math.max(c, v); } }); put(a, b, c, d, s); }
  for (const e of graph.edges) if (e.kind !== 7) for (let i = 1; i < e.pts.length; i++) { const [p, q] = [e.pts[i - 1], e.pts[i]]; put(Math.min(p[0], q[0]) - 2, Math.min(p[1], q[1]) - 2, Math.max(p[0], q[0]) + 2, Math.max(p[1], q[1]) + 2, { p, q }); }
  const inside = (r, x, y) => { let c = false; x *= 10; y *= 10; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  const segd = (p, q, x, y) => { const dx = q[0] - p[0], dy = q[1] - p[1], t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t); };
  const solid = (x, y) => { const c = cells.get(key(x, y)); return c?.s.find(s => inside(s.r[0], x, y) && !s.r.slice(1).some(h => inside(h, x, y))); };
  // Mapped paths win over walls: passages under and through buildings stay open.
  const free = (x, y) => !solid(x, y) || cells.get(key(x, y)).e.some(o => segd(o.p, o.q, x, y) < 1.7);
  /** Walk from (x, y) by (dx, dy), sliding along walls. Half-metre steps, so no speed can jump a wall. */
  function advance(x, y, dx, dy) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.5)); dx /= n; dy /= n;
    for (let i = 0; i < n; i++) {
      const a = inX(x + dx), b = inY(y + dy), stuck = !free(x, y);
      if (stuck || free(a, b)) { x = a; y = b; } else if (free(a, y)) x = a; else if (free(x, b)) y = b; else break;
    }
    return [x, y];
  }
  /** Closest point to (x, y) that is out in the open, for dropping someone on a building. */
  function openSpot(x, y) {
    x = inX(x); y = inY(y);
    for (let r = 0; r < 160; r += 1.5) for (let k = 0, n = Math.max(1, Math.ceil(r * 3)); k < n; k++) { const a = x + r * Math.sin(k / n * 2 * Math.PI), b = y + r * Math.cos(k / n * 2 * Math.PI); if (a === inX(a) && b === inY(b) && !solid(a, b)) return [a, b]; }
    return [x, y];
  }
  return { solid, free, advance, openSpot, inX, inY };
}

export function createControls(canvas, S, world, on, { view: [vx, vy, vd], signal }) {
  const { camera, me, land } = S, DOWN = Math.PI / 2 - 1e-4, map = { x: vx, z: -vy, d: vd, yaw: -0.29, tilt: 0.92 }, goal = { ...map }, walk = { x: 0, z: 0, yaw: 0, pitch: 0.36, d: 15, face: 0, phase: 0, amt: 0, speed: STROLL, back: 0 };
  const keys = new Set(), ptr = new Map(), stick = { x: 0, y: 0 }; let mode = 'map', moved = 0, pinch = null, grab = null, W = 1, H = 1, auto = null, spun = 0, lift = 0, stood = null; // lift: height of the ground in view
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ray = new S.THREE.Raycaster(), ndc = new S.THREE.Vector2(), plane = new S.THREE.Plane(new S.THREE.Vector3(0, 1, 0), 0), hit = new S.THREE.Vector3();
  const aim = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(ndc, camera); };
  const groundAt = e => { // on hills, settle on the slope in a few rounds
    aim(e); plane.constant = -lift; let ok = false; for (let i = 0; i < (land.hills ? 6 : 1); i++) { ok = ray.ray.intersectPlane(plane, hit); if (!ok) break; if (land.hills) plane.constant = -land.at(hit.x, -hit.z); }
    return ok && hit.distanceTo(camera.position) < 3500 ? hit.clone() : null;
  };
  const zoomAt = (e, f) => { const d = clamp(goal.d * f, 60, FAR), k = 1 - d / goal.d, p = groundAt(e); if (p) { goal.x += (p.x - goal.x) * k; goal.z += (p.z - goal.z) * k; } goal.d = d; };
  const bound = () => { goal.x = world.inX(goal.x); goal.z = -world.inY(-goal.z); };

  // Is the pointer on the walker? Distance on screen to the line from feet to hat.
  function onFigure(e) {
    if (mode !== 'walk') return false; const r = canvas.getBoundingClientRect(), g = me.group.position;
    const at = h => { hit.set(g.x, h + g.y, g.z).project(camera); return [r.left + (hit.x + 1) * r.width / 2, r.top + (1 - hit.y) * r.height / 2]; }, a = at(0), b = at(2.3), tall = dist(a, b);
    const t = clamp((a[1] - e.clientY) / (a[1] - b[1] || 1), 0, 1), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    return Math.hypot(e.clientX - x, e.clientY - y) < Math.max(tall * 0.32, e.pointerType === 'touch' ? 30 : 16);
  }
  canvas.addEventListener('pointerdown', e => { canvas.focus({ preventScroll: true }); canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptr.size === 1) { moved = 0; if (onFigure(e)) grab = { id: e.pointerId, at: null }; } pinch = null; canvas.classList.toggle('held', !!grab); });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') { if (mode === 'map') on.hover(pick(e)); else canvas.classList.toggle('figure', onFigure(e)); } return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (grab) { // carry the walker; the camera waits until they are put down
      if (e.pointerId === grab.id && moved > 6) { auto = null; const g = groundAt(e); if (g && Math.hypot(g.x - walk.x, g.z - walk.z) < 600) { grab.at = [g.x, -g.z]; me.group.position.set(g.x, g.y + 0.9, g.z); } }
      return;
    }
    if (ptr.size === 2) {
      const [a, b] = [...ptr.values()], now = { d: Math.hypot(a.x - b.x, a.y - b.y), t: Math.atan2(a.y - b.y, a.x - b.x) };
      if (pinch) { const f = pinch.d / (now.d || 1); if (mode === 'map') { zoomAt({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }, f); goal.yaw += wrap(now.t - pinch.t); if (!land.flat) goal.tilt = clamp(goal.tilt + dy * 0.002, 0.45, 1.5); } else walk.d = clamp(walk.d * f, 5, 60); }
      pinch = now; moved = 99;
    } else if (mode === 'walk') { walk.yaw -= dx * 0.005; walk.pitch = clamp(walk.pitch + dy * 0.004, 0.08, 1.3); spun = 2.5; }
    else if (e.buttons & 2 || e.shiftKey || e.ctrlKey) { goal.yaw -= dx * 0.005; if (!land.flat) goal.tilt = clamp(goal.tilt + dy * 0.004, 0.45, 1.5); }
    else { const k = goal.d * 0.83 / H, c = Math.cos(goal.yaw), s = Math.sin(goal.yaw), v = dy / Math.sin(goal.tilt); goal.x -= (dx * c + v * s) * k; goal.z -= (v * c - dx * s) * k; bound(); }
  });
  const up = e => {
    if (grab?.id === e.pointerId) { const at = e.type === 'pointerup' && grab.at; grab = null; canvas.classList.remove('held'); ptr.delete(e.pointerId); if (at) on.drop(at); return; }
    if (ptr.delete(e.pointerId) && e.type === 'pointerup' && moved < 6 && mode === 'map') on.pick(pick(e), spot(e)); pinch = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); const f = Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * 0.0016); if (mode === 'map') zoomAt(e, f); else walk.d = clamp(walk.d * f, 5, 60); }, { passive: false });
  const MOVE = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, ShiftLeft: 1, ShiftRight: 1 };
  addEventListener('keydown', e => { if (e.target.closest?.('input,button,a') && !(e.target.closest('button,[type=range]') && /^(Key|Shift)/.test(e.code)) || e.metaKey || e.ctrlKey) return; if (MOVE[e.code]) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); } }, { signal });
  addEventListener('keyup', e => keys.delete(e.code), { signal }); addEventListener('blur', () => keys.clear(), { signal });
  // What is under the cursor? March along the ray against footprints: cheap enough for hover.
  const pick = e => march(e)?.b ?? -1;
  function spot(e) { const m = march(e); if (m) return [m.x, m.y]; const g = groundAt(e); return g && [g.x, -g.z]; }
  function march(e) {
    if (land.flat) { const g = groundAt(e), s = g && world.solid(g.x, -g.z); return s ? { b: s.b, x: g.x, y: -g.z } : null; }
    aim(e); const o = ray.ray.origin, d = ray.ray.direction; if (d.y > -0.01) return null; const far = groundAt(e); aim(e);
    for (let t = Math.max((o.y - 90 - (land.hills ? 60 : 0)) / -d.y, 0), end = land.hills ? (far ? far.distanceTo(o) : 0) : o.y / -d.y; t < end; t += 1.5) { const x = o.x + d.x * t, y = o.y + d.y * t, s = world.solid(x, -(o.z + d.z * t)); if (s && y <= s.hi / 10 + land.at(x, -(o.z + d.z * t))) return { b: s.b, x, y: -(o.z + d.z * t) }; }
    return null;
  }
  const axis = () => [(keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft')) + stick.x, (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown')) + stick.y];

  function step(dt) {
    const [ax, ay] = axis(), mag = Math.min(1, Math.hypot(ax, ay));
    if (mode === 'map') {
      if (mag > 0.1) { const k = goal.d * 0.6 * dt, c = Math.cos(goal.yaw), s = Math.sin(goal.yaw); goal.x += (ax * c - ay * s) * k; goal.z += (-ay * c - ax * s) * k; bound(); }
      const k = still ? 1 : 1 - Math.exp(-dt * 9); for (const f of ['x', 'z', 'd', 'tilt', 'yaw']) map[f] += (goal[f] - map[f]) * k;
      const h = Math.cos(map.tilt) * map.d; lift += (land.at(map.x, -map.z) - lift) * (land.hills ? k : 1); camera.position.set(map.x + Math.sin(map.yaw) * h, lift + Math.sin(map.tilt) * map.d, map.z + Math.cos(map.yaw) * h); camera.lookAt(map.x, lift, map.z); S.scene.fog.near = map.d + 500; S.scene.fog.far = map.d + 2300;
      S.route && (on.wide(clamp(map.d * 0.0065, 1.3, 7)));
      return;
    }
    if (grab?.at) { walk.phase += dt * 9; return; }
    if (land.flat) walk.yaw = 0; // the 2D map stays north up
    let speed = 0; spun = Math.max(0, spun - dt);
    if (auto) {
      if (mag > 0.1) { auto = null; on.auto(false); }
      else if (!auto.paused) {
        auto.at = Math.min(auto.at + Math.min(auto.v * walk.speed / STROLL, 150) * dt, auto.len); const p = pointAt(auto.pts, auto.at), q = pointAt(auto.pts, Math.min(auto.at + 7, auto.len));
        walk.x = p[0]; walk.z = -p[1]; if (dist(p, q) > 0.5) walk.face = Math.atan2(q[0] - p[0], -(q[1] - p[1])); speed = 7;
        if (!ptr.size && !spun && !land.flat) walk.yaw += wrap(walk.face + Math.PI - walk.yaw) * (1 - Math.exp(-dt * 1.6));
        if (auto.at >= auto.len) { auto = null; on.auto(false, true); }
      }
    } else if (mag > 0.1) {
      speed = Math.min(walk.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') || mag > 0.95 && stick.run ? 2.6 : 1), 80) * mag;
      const a = walk.yaw + Math.PI + Math.atan2(-ax, ay), dx = Math.sin(a) * speed * dt, dz = Math.cos(a) * speed * dt; walk.face = a;
      const [x, y] = world.advance(walk.x, -walk.z, dx, -dz); walk.x = x; walk.z = -y;
      if (!ptr.size && !spun && ay > 0) walk.yaw += wrap(walk.face + Math.PI - walk.yaw) * dt * 0.7 * Math.abs(ax);
    }
    walk.amt += ((speed ? 1 : 0) - walk.amt) * Math.min(1, dt * 10); walk.phase += dt * Math.min(speed, 8) * 2.1;
    const g = me.group; g.position.x = walk.x; g.position.z = walk.z; g.rotation.y += wrap(walk.face - g.rotation.y) * Math.min(1, dt * 12); me.step(walk.phase, walk.amt);
    walk.back += ((auto ? 0 : Math.max(0, speed - 9) * 0.45) - walk.back) * Math.min(1, dt * 2.5); // pull back when moving fast
    const foot = land.floor(walk.x, -walk.z); stood = stood === null || Math.abs(foot - stood) > 6 ? foot : stood + (foot - stood) * Math.min(1, dt * 8); lift = walk.y = stood; g.position.y += stood;
    if (land.flat) { const D = clamp(walk.d * 11, 70, 660) + walk.back * 6; me.dot.scale.setScalar(D * 0.014); g.position.y = 0; camera.position.set(walk.x, D, walk.z + D * 1e-4); camera.lookAt(walk.x, 0, walk.z); S.scene.fog.near = 900; S.scene.fog.far = 2600; on.wide(clamp(D * 0.0065, 1.3, 7)); return; }
    const D = walk.d + walk.back, h = Math.cos(walk.pitch) * D, cx = walk.x + Math.sin(walk.yaw) * h, cz = walk.z + Math.cos(walk.yaw) * h; camera.position.set(cx, Math.max(stood + 1.6 + Math.sin(walk.pitch) * D, land.at(cx, -cz) + 1), cz); camera.lookAt(walk.x, stood + 2.2, walk.z); S.scene.fog.near = 350; S.scene.fog.far = 1900; on.wide(0.95);
  }
  return {
    step, spot, walk, map, goal, stick, get mode() { return mode; }, get auto() { return auto; },
    setMode(m) { if (m === mode) return; if (m === 'map') { Object.assign(goal, { x: walk.x, z: walk.z, d: 420, yaw: land.flat ? 0 : wrap(walk.yaw), tilt: land.flat ? DOWN : 1 }); Object.assign(map, goal, { d: 60 }); auto = null; on.auto(false); } mode = m; me.group.visible = m === 'walk'; },
    /** Call after the look changed: 2D looks straight down with north up. */
    relook() { if (land.flat) { goal.tilt = DOWN; goal.yaw = map.yaw = 0; } else if (goal.tilt > 1.5) { goal.tilt = 0.92; goal.yaw = -0.29; walk.yaw = walk.face + Math.PI; } stood = null; },
    place(x, y, face) { walk.x = x; walk.z = -y; if (face !== undefined) { walk.face = face; walk.yaw = face + Math.PI; me.group.rotation.y = face; } },
    play(pts, len, v) { auto = { pts, len, v, at: 0, paused: false }; spun = 0; const p = pts[0], q = pointAt(pts, 8); this.place(p[0], p[1], Math.atan2(q[0] - p[0], -(q[1] - p[1]))); },
    stop() { auto = null; },
    resize(w, h) { W = w; H = h; },
    fit(pts, pad) { // frame a route in the free part of the screen
      const yaw = land.flat ? 0 : -0.29, tilt = land.flat ? DOWN : 1.08, c = Math.cos(yaw), s = Math.sin(yaw), R = pts.map(p => p[0] * c + p[1] * s), F = pts.map(p => p[0] * s - p[1] * c); // screen-right and screen-down on the ground
      const r0 = Math.min(...R), r1 = Math.max(...R), f0 = Math.min(...F), f1 = Math.max(...F), fw = Math.max(W - pad.l - pad.r - 70, 180), fh = Math.max(H - pad.t - pad.b - 80, 140);
      const m = clamp(Math.max((r1 - r0) / fw, (f1 - f0) * Math.sin(tilt) / fh) * 1.12, 0.2, 4), r = (r0 + r1) / 2 + (pad.r - pad.l) / 2 * m, f = (f0 + f1) / 2 + (pad.b - pad.t) / 2 * m / Math.sin(tilt);
      Object.assign(goal, { yaw, tilt, d: clamp(m * H / 0.83, 160, FAR), x: r * c + f * s, z: f * c - r * s });
    },
    look(x, y, d = 330) { Object.assign(goal, { x, z: -y, d: Math.min(goal.d, d) }); },
  };
}
export function pointAt(pts, d) { for (let i = 1; i < pts.length; i++) { const l = dist(pts[i - 1], pts[i]); if (d <= l) { const t = l ? d / l : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; } d -= l; } return pts.at(-1); }
