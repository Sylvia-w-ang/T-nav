// HTML labels over the canvas, thinned out so none overlap.
export function createLabels(host, data, { THREE, camera, land }) {
  const v = new THREE.Vector3(), area = b => { const s = data.solids.filter(s => s.b === b)[0]; if (!s) return 0; let xs = [], ys = []; s.r[0].forEach((k, i) => (i % 2 ? ys : xs).push(k)); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) / 100; };
  const items = data.places.map(p => ({ p, x: p.p[0] / 10, z: -p.p[1] / 10, y: p.b < 0 ? 3 : data.buildings[p.b].top / 10 + 3, w: (p.ttc ? 9000 : p.code ? 2000 : 0) + Math.min(area(p.b), 6000), far: p.ttc ? 2600 : p.code ? 2200 : 420, text: p.code || p.n, cls: p.ttc ? 'ttc' : p.code ? 'code' : 'minor' }))
    .concat(data.streets.map(([n, x, y]) => ({ x: x / 10, z: -y / 10, y: 0.5, w: 1500, far: 1500, text: n, cls: 'street' })));
  for (const i of items) { const e = document.createElement('div'); e.className = 'lb ' + i.cls; e.textContent = i.text; host.append(e); i.e = e; i.on = false; }
  const full = items.filter(i => i.p?.code);
  let key = '';
  return function update(W, H, { trip, walking, focus }) {
    const m = camera.matrixWorld.elements, k = [m[12], m[13], m[14], m[8], m[9], W, H, land.look, trip, walking].map(n => (typeof n === 'number' ? n.toFixed(2) : n)).join();
    if (k === key) return; key = k;
    const list = trip ? trip.split('|') : [], nums = new Map(); list.forEach((k, n) => { if (k) nums.set(k, (nums.get(k) || '') + (n && list.length > 2 ? n + '.  ' : '')); }); // trip: 'BA|SS|RL', start first
    for (const i of full) { const hot = nums.get(i.p.key) ?? null; if (hot !== (i.hot ?? null)) { i.hot = hot; i.e.classList.toggle('hot', hot !== null); i.e.textContent = hot === null ? i.text : `${hot}${i.p.code}  ${i.p.n}`; i.wd = 0; } }
    const boxes = [], show = [];
    for (const i of items) {
      const d = walking ? Math.hypot(i.x - focus.x, i.z - focus.z) : v.set(i.x, land.flat ? 0 : i.y, i.z).distanceTo(camera.position);
      if (d > (walking ? (i.cls === 'minor' ? 70 : 230) : i.far) && i.hot == null) continue;
      v.set(i.x, land.flat ? 0 : walking ? Math.min(i.y, 16) : i.y, i.z).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      show.push([i, (v.x + 1) * W / 2, (1 - v.y) * H / 2, (i.hot != null ? 1e6 : i.w) - d * 4]);
    }
    show.sort((a, b) => b[3] - a[3]); const on = new Set();
    for (const [i, x, y] of show) {
      if (!i.wd) i.wd = i.e.textContent.length * 7.4 + 14;
      const w = i.wd / 2 + 3; if (boxes.some(b => Math.abs(b[0] - x) < b[2] + w && Math.abs(b[1] - y) < 25)) continue;
      boxes.push([x, y, w]); on.add(i); i.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    }
    for (const i of items) if (on.has(i) !== i.on) { i.on = on.has(i); i.e.style.display = i.on ? 'block' : 'none'; }
  };
}
