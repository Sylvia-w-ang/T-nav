// Everything that is drawn in WebGL.
import * as THREE from '../vendor/three.module.min.js';
import { COVERED, UNCONFIRMED, KIND } from './router.js';

const PALE = ['#e4dfd3', '#dcd6c9', '#e8e4da', '#d8d5cd'], STONE = ['#c7a27f', '#b87a5e', '#cdb591', '#bdb3a2', '#c9beaa', '#ad6a52'];
const GROUND = { grass: '#a9c67c', bed: '#8db36b', parking: '#c3bfb6', pitch: '#7fb489', plaza: '#ddd2bd', water: '#7fb6cf', road: '#8f9296', tram: '#6d7075', foot: '#eadfc9', cross: '#f7f3ea' };
export const shared = { uFrom: { value: -9 }, uTo: { value: -9 }, uHover: { value: -9 }, uMe: { value: new THREE.Vector3() }, uCut: { value: 0 }, uTime: { value: 0 }, uWide: { value: 1 } };

export const CUT_V = 'varying vec3 vW;', CUT_F = `varying vec3 vW; uniform vec3 uMe; uniform float uCut;
void cutaway(){ if(uCut<.5) return; vec3 d=cameraPosition-uMe; float L=length(d), t=dot(vW-uMe,d)/(L*L);
  if(t>.0&&t<1.){ float r=length(vW-uMe-d*t); if(r<1.6+min(t*L*.32,7.)) discard; } }`;

export function createScene(canvas, data) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#cfe3ea'); scene.fog = new THREE.Fog('#cfe3ea', 900, 2600);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 6000);
  scene.add(new THREE.HemisphereLight('#eef6ff', '#b9a98a', 1.75));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.3); sun.position.set(-520, 900, 560); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -1050, right: 1050, top: 1000, bottom: -1000, near: 100, far: 2400 });
  const cap = renderer.capabilities.maxTextureSize; sun.shadow.mapSize.set(Math.min(4096, cap), Math.min(4096, cap)); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6; sun.shadow.radius = 2;
  scene.add(sun);

  // land: how high the ground is and how things are drawn. 2D and 3D are flat; the realistic view brings real hills.
  const land = { look: '3d', flat: false, hills: false, at: () => 0, floor: () => 0 };
  const drawn = new THREE.Group(), tall = new THREE.Group(), plan = footprints(data); plan.visible = false; scene.add(drawn); drawn.add(tall, plan);
  ground(drawn, data.ground);
  const city = buildings(tall, data);
  trees(tall, data.trees);
  const route = routeRibbon(scene, land), me = avatar(scene), links = linkLines(scene, land);
  const pins = [pin('#ffffff', '#1b3a6b'), pin('#1557ff', '#ffffff'), pin('#ffffff', '#d8432b')]; // start, end, live location
  pins.forEach(p => scene.add(p));
  renderer.shadowMap.needsUpdate = true;
  /** look: '2d', '3d' or 'real'. real: the object from realistic.js, for that look. */
  function setLook(look, real) {
    Object.assign(land, { look, flat: look === '2d', hills: look === 'real', at: real ? real.at : () => 0, floor: real ? real.floor : () => 0 });
    drawn.visible = look !== 'real'; tall.visible = look === '3d'; plan.visible = look === '2d'; sun.castShadow = look === '3d'; renderer.shadowMap.needsUpdate = true;
    me.flat(land.flat); relay();
  }
  /** Lay the route and link lines on the ground again after it changed. */
  const relay = () => { route.redo(); links.redo(); };
  return { THREE, renderer, scene, camera, city, route, me, links, pins, land, setLook, relay };
}

const ring = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(new THREE.Vector2(a[i] / 10, a[i + 1] / 10)); return o; };

function ground(scene, layers) {
  const base = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#d9d6c6', depthWrite: false }));
  base.renderOrder = -50; base.receiveShadow = true; scene.add(base);
  ['parking', 'grass', 'bed', 'pitch', 'plaza', 'water', 'foot', 'road', 'tram', 'cross'].forEach((k, n) => {
    const pos = [], idx = [];
    for (const rs of layers[k]) {
      const [outer, ...holes] = rs.map(ring); if (outer.length < 3) continue;
      const at = pos.length / 3; for (const p of [outer, ...holes].flat()) pos.push(p.x, 0, -p.y);
      for (const t of THREE.ShapeUtils.triangulateShape(outer, holes)) idx.push(at + t[0], at + t[1], at + t[2]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: GROUND[k], depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = -40 + n; m.receiveShadow = true; scene.add(m);
  });
}

// The 2D map's buildings: flat shapes with a darker edge, lit up like the 3D ones when picked.
function footprints(data) {
  const pos = [], col = [], bid = [], edge = [], c = new THREE.Color(), white = new THREE.Color('#ffffff'), g = new THREE.Group();
  for (const s of data.solids) {
    if (s.lo > 22) continue; const core = data.buildings[s.b].core, rs = s.r.map(ring), all = rs.flat(); c.set(core ? s.c || STONE[(s.b * 7) % STONE.length] : '#cbc6ba'); if (core) c.lerp(white, 0.12);
    for (const t of THREE.ShapeUtils.triangulateShape(rs[0], rs.slice(1))) for (const i of t) { pos.push(all[i].x, 0, -all[i].y); col.push(c.r, c.g, c.b); bid.push(s.b); }
    const w = core ? 0.9 : 0.6;
    for (const r of rs) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], L = p.distanceTo(q); if (L < 0.05) continue; const ux = (q.x - p.x) / L * w, uy = (q.y - p.y) / L * w, k = (x, y) => [x, 0, -y], A = k(p.x - ux - uy, p.y - uy + ux), B = k(q.x + ux - uy, q.y + uy + ux), C = k(q.x + ux + uy, q.y + uy - ux), D = k(p.x - ux + uy, p.y - uy - ux); edge.push(...A, ...B, ...C, ...A, ...C, ...D); }
  }
  const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
  const rim = new THREE.Mesh(e, new THREE.MeshBasicMaterial({ color: '#7d7263', depthWrite: false, side: THREE.DoubleSide })); rim.renderOrder = -6;
  const f = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', pos, 3], ['color', col, 3], ['bid', bid, 1]]) f.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float bid; varying float vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=bid;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vB; uniform float uFrom,uTo,uHover;').replace('#include <color_fragment>', `#include <color_fragment>
      if(abs(vB-uTo)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.30,1.),.6); else if(abs(vB-uFrom)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.55,1.),.5); else if(abs(vB-uHover)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),.4);`);
  };
  const fill = new THREE.Mesh(f, mat); fill.renderOrder = -5; g.add(rim, fill); return g;
}

function buildings(scene, data) {
  const pos = [], nor = [], col = [], bid = [], wall = [], c = new THREE.Color(), stone = new THREE.Color('#d9cfbd');
  const tri = (a, b, d, n, w, id) => { for (const [i, v] of [a, b, d].entries()) { pos.push(...v); nor.push(...n); col.push(c.r, c.g, c.b); bid.push(id); wall.push(...(w ? w[i] : [0, 0, 0, 0])); } };
  const flat = (a, b, d) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map(x => x / l); };
  const up = (a, b, d, id) => { let n = flat(a, b, d); if (n[1] < 0) { [b, d] = [d, b]; n = n.map(x => -x); } tri(a, b, d, n, null, id); };
  for (const s of data.solids) {
    const core = data.buildings[s.b].core, lo = s.lo / 10, hi = s.hi / 10, rs = s.r.map(ring);
    const paint = shade => { c.set(core ? s.c || STONE[(s.b * 7) % STONE.length] : PALE[s.b % PALE.length]); if (core) c.lerp(stone, s.c ? 0.3 : 0.18); if (shade) c.lerp(new THREE.Color(core ? '#8f8577' : '#f3f0e8'), shade); };
    const top = p => s.pl ? s.pl[0] * p.x + s.pl[1] * p.y + s.pl[2] / 10 : s.pr ? s.pr[0][1] / 10 : hi;
    paint(0);
    rs.forEach((r, k) => {
      if ((THREE.ShapeUtils.area(r) > 0) !== (k === 0)) r.reverse();
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length], L = p.distanceTo(q); if (L < 0.05) continue;
        const n = [(q.y - p.y) / L, 0, (q.x - p.x) / L], hp = Math.max(top(p), lo), hq = Math.max(top(q), lo), eave = Math.min(hp, hq);
        const A = [p.x, lo, -p.y], B = [q.x, lo, -q.y], C = [q.x, hq, -q.y], D = [p.x, hp, -p.y], w = core && L > 3 ? L : 0;
        tri(A, B, C, n, [[0, lo, w, eave], [L, lo, w, eave], [L, hq, w, eave]], s.b); tri(A, C, D, n, [[0, lo, w, eave], [L, hq, w, eave], [0, hp, w, eave]], s.b);
      }
    });
    paint(s.pl || s.pr ? 0.75 : 0.55);
    if (s.pr) {
      const o = rs[0], m = o.reduce((a, p) => a.add(p), new THREE.Vector2()).divideScalar(o.length), at = (p, [k, z]) => [m.x + (p.x - m.x) * k / 1000, z / 10, -(m.y + (p.y - m.y) * k / 1000)];
      for (let j = 1; j < s.pr.length; j++) for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; up(at(p, s.pr[j - 1]), at(q, s.pr[j - 1]), at(q, s.pr[j]), s.b); if (s.pr[j][0] > 5) up(at(p, s.pr[j - 1]), at(q, s.pr[j]), at(p, s.pr[j]), s.b); }
      if (s.pr.at(-1)[0] > 5) for (const t of THREE.ShapeUtils.triangulateShape(o, [])) up(...t.map(i => at(o[i], s.pr.at(-1))), s.b);
    } else {
      const all = rs.flat(); for (const t of THREE.ShapeUtils.triangulateShape(rs[0], rs.slice(1))) up(...t.map(i => [all[i].x, Math.max(top(all[i]), lo), -all[i].y]), s.b);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['bid', bid, 1], ['wall', wall, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float bid; attribute vec4 wall; varying float vB; varying vec4 vWall; ${CUT_V}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=bid; vWall=wall; vW=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vB; varying vec4 vWall; uniform float uFrom,uTo,uHover; ${CUT_F}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\ncutaway();')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if(vWall.z>0.){ float bays=max(1.,floor(vWall.z/3.4)); vec2 c=vec2(vWall.x/vWall.z*bays, vWall.y/3.6), f=fract(c), a=fwidth(c)+1e-4;
          float w=smoothstep(.27-a.x,.27+a.x,f.x)*(1.-smoothstep(.73-a.x,.73+a.x,f.x))*smoothstep(.3-a.y,.3+a.y,f.y)*(1.-smoothstep(.78-a.y,.78+a.y,f.y));
          float far=clamp(max(a.x,a.y)*1.6,0.,1.); w=mix(w,.2,far); if((floor(c.y)+.85)*3.6>vWall.w) w=0.;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.23,.31),w*.62); }
        if(abs(vB-uTo)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.30,1.),.55);
        else if(abs(vB-uFrom)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.55,1.),.38);
        else if(abs(vB-uHover)<.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),.35);`);
  };
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; scene.add(m);
  return { mesh: m, bidAt: face => bid[face * 3] };
}

function trees(scene, t) {
  const n = t.length / 2, m4 = new THREE.Matrix4(), c = new THREE.Color(), rnd = i => { const x = Math.sin(i * 127.1) * 43758.5; return x - Math.floor(x); };
  const leaf = new THREE.MeshLambertMaterial({ flatShading: true });
  leaf.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${CUT_V}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=instanceMatrix[3].xyz; // whole tree goes, not a slice');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${CUT_F}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\ncutaway();');
  };
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), leaf, n), trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.24, 1, 5), new THREE.MeshLambertMaterial({ color: '#7a6048' }), n);
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), hues = ['#6f9a4c', '#5f8d4a', '#83a94f', '#557f45', '#94ab4c'];
  for (let i = 0; i < n; i++) {
    const h = 5.5 + rnd(i) * 5.5, r = h * (0.27 + rnd(i + 9999) * 0.09), x = t[2 * i] / 10, z = -t[2 * i + 1] / 10; q.setFromAxisAngle(Y, rnd(i + 5) * 6);
    crown.setMatrixAt(i, m4.compose(p.set(x, h * 0.66, z), q, s.set(r, h * 0.36, r))); crown.setColorAt(i, c.set(hues[i % 5]));
    trunk.setMatrixAt(i, m4.compose(p.set(x, h * 0.18, z), q, s.set(1, h * 0.36, 1)));
  }
  crown.castShadow = true; crown.receiveShadow = true; scene.add(crown, trunk);
}

function ribbonGeometry(pts, land) {
  if (land.hills) pts = pts.flatMap((p, i) => { const q = pts[i + 1]; if (!q) return [p]; const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 8) || 1; return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]); });
  const pos = [], side = [], u = [], idx = []; let L = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], p = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
    const n1 = unit(p[1] - a[1], a[0] - p[0]), n2 = unit(b[1] - p[1], p[0] - b[0]), n = i === 0 ? n2 : i === pts.length - 1 ? n1 : unit(n1[0] + n2[0], n1[1] + n2[1]);
    const k = i && i < pts.length - 1 ? Math.min(1 / Math.max(n[0] * n1[0] + n[1] * n1[1], 0.5), 1.8) : 1;
    if (i) L += Math.hypot(p[0] - a[0], p[1] - a[1]);
    for (const s of [-1, 1]) { pos.push(p[0], 0.3 + land.at(p[0], p[1]), -p[1]); side.push(n[0] * s * k, s, -n[1] * s * k); u.push(L); }
    if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('side', new THREE.Float32BufferAttribute(side, 3)); g.setAttribute('u', new THREE.Float32BufferAttribute(u, 1)); g.setIndex(idx);
  return g;
}
const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

function routeRibbon(scene, land) {
  const make = (alpha, depthTest) => new THREE.ShaderMaterial({
    uniforms: { ...shared, uA: { value: alpha } }, transparent: true, depthTest, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 side; attribute float u; varying float vS,vU; uniform float uWide; void main(){ vS=side.y; vU=u; gl_Position=projectionMatrix*viewMatrix*vec4(position+vec3(side.x,0.,side.z)*uWide,1.); }',
    fragmentShader: `varying float vS,vU; uniform float uA,uTime,uWide; void main(){ float s=abs(vS), f=fract((vU/uWide+s*.9)/5.-uTime*.35), e=fwidth(f)+.01;
      float ch=smoothstep(.0,e,f)*(1.-smoothstep(.22,.22+e,f))*(1.-smoothstep(.6,.66,s)); vec3 c=mix(vec3(.05,.27,.98),vec3(1.),ch); c=mix(c,vec3(1.),smoothstep(.8,.86,s)); gl_FragColor=vec4(c,uA); }`,
  });
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const ghost = new THREE.Mesh(new THREE.BufferGeometry(), make(0.42, false)), solid = new THREE.Mesh(new THREE.BufferGeometry(), make(1, true));
  ghost.renderOrder = 20; solid.renderOrder = 21; group.add(ghost, solid); ghost.frustumCulled = solid.frustumCulled = false;
  let now = null;
  return {
    set(pts) { now = pts; group.visible = !!pts && pts.length > 1; ghost.material.uniforms.uA.value = land.hills ? 0.85 : 0.42; if (group.visible) { solid.geometry.dispose(); solid.geometry = ghost.geometry = ribbonGeometry(pts, land); } },
    redo() { this.set(now); },
  };
}

function linkLines(scene, land) {
  let mine = null; const group = new THREE.Group(); group.visible = false; scene.add(group);
  const add = (pts, color, w, dashed) => {
    const m = new THREE.Mesh(ribbonGeometry(pts, land), new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(color) }, uW: { value: w }, uD: { value: +dashed } }, transparent: true, depthTest: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec3 side; attribute float u; varying float vU; uniform float uW; void main(){ vU=u; gl_Position=projectionMatrix*viewMatrix*vec4(position+vec3(side.x,0.,side.z)*uW,1.); }',
      fragmentShader: 'varying float vU; uniform vec3 uC; uniform float uD; void main(){ if(uD>.5&&fract(vU/7.)>.6) discard; gl_FragColor=vec4(uC,.92); }' }));
    m.renderOrder = 18; group.add(m);
  };
  return {
    group,
    redo() { if (!mine) return; for (const m of group.children) { m.geometry.dispose(); m.material.dispose(); } group.clear(); this.fill(...mine); },
    fill(edges, hubs) { mine = [edges, hubs]; for (const e of edges) { if (e.kind === KIND.link) { if (/^(in|hall):/.test(e.name)) { if (!hubs.has(e.a) && !hubs.has(e.b)) add(e.pts, '#0a7d74', 1.7, false); } else add(e.pts, '#c2187a', 2.4, !!(e.flags & UNCONFIRMED)); } else if (e.flags & COVERED) add(e.pts, '#0a7d74', 1.7, false); } },
  };
}

function pin(fill, dot) {
  const g = new THREE.Group(), on = { depthTest: false, transparent: true };
  const a = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#12305c', ...on })), b = new THREE.Mesh(new THREE.CircleGeometry(0.8, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: fill, ...on })), c = new THREE.Mesh(new THREE.CircleGeometry(0.36, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: dot, ...on }));
  [a, b, c].forEach((m, i) => { m.renderOrder = 25 + i; g.add(m); }); g.position.y = 0.4; g.visible = false; return g;
}

function avatar(scene) {
  const g = new THREE.Group(), mat = c => new THREE.MeshLambertMaterial({ color: c, transparent: true }), box = (w, h, d, c, x, y, z, parent = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y, z); parent.add(m); return m; };
  box(0.52, 0.68, 0.3, '#1b3a6b', 0, 1.16, 0); box(0.42, 0.52, 0.2, '#d8432b', 0, 1.2, -0.25);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), mat('#c98f68')); head.position.set(0, 1.7, 0); g.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.225, 14, 8, 0, 7, 0, 1.5), mat('#f4f1ea')); hat.position.set(0, 1.74, 0); g.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), mat('#1b3a6b')); pom.position.set(0, 2, 0); g.add(pom);
  const limb = (w, h, c, x, y) => { const j = new THREE.Group(); j.position.set(x, y, 0); box(w, h, w, c, 0, -h / 2, 0, j); g.add(j); return j; };
  const L = [limb(0.2, 0.84, '#30343b', -0.14, 0.86), limb(0.2, 0.84, '#30343b', 0.14, 0.86), limb(0.14, 0.6, '#1b3a6b', -0.34, 1.46), limb(0.14, 0.6, '#1b3a6b', 0.34, 1.46)];
  const sh = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.28, depthWrite: false })); sh.position.y = 0.05; sh.renderOrder = 22; g.add(sh);
  g.traverse(o => { if (o.isMesh && o !== sh) o.renderOrder = 23; });
  g.visible = false; g.scale.setScalar(1.15); scene.add(g);
  // Seen from straight above, on the 2D map, the figure becomes a dot with a pointer.
  const body = [...g.children], dot = new THREE.Group(), top = (geo, c, n) => { const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false })); m.renderOrder = 30 + n; dot.add(m); };
  const tip = r => new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-r * 0.62, -r * 0.5), new THREE.Vector2(r * 0.62, -r * 0.5), new THREE.Vector2(0, -r * 1.75)]));
  top(tip(1.18), '#ffffff', 0); top(new THREE.CircleGeometry(1.18, 32), '#ffffff', 1); top(tip(0.98), '#12305c', 2); top(new THREE.CircleGeometry(0.98, 32), '#12305c', 3); top(new THREE.CircleGeometry(0.55, 24), '#ffb81c', 4); dot.visible = false; g.add(dot);
  return { group: g, dot, flat(on) { for (const m of body) m.visible = !on; dot.visible = on; }, step(phase, amt) { const s = Math.sin(phase) * 0.75 * amt; L[0].rotation.x = s; L[1].rotation.x = -s; L[2].rotation.x = -s * 0.8; L[3].rotation.x = s * 0.8; g.position.y = Math.abs(Math.cos(phase)) * 0.06 * amt; } };
}
