// The realistic view: Google's photorealistic 3D tiles, streamed through Cesium ion, with our routes and walker on top.
import * as THREE from '../vendor/three.module.min.js';
import { TilesRenderer, CesiumIonAuthPlugin, ReorientationPlugin, GLTFExtensionsPlugin, DRACOLoader } from '../vendor/tiles.min.js';
import { shared, CUT_V, CUT_F } from './scene.js';

const ASSET = 2275207; // "Google Photorealistic 3D Tiles" in the Cesium ion asset depot
const GEOID = -36.5;   // sea level around Toronto sits this far below the ellipsoid the tiles use, in metres

/** Heights above the campus origin from the baked grid. */
export function createHills(h) {
  return (x, y) => {
    const u = Math.min(Math.max((x - h.x0) / h.step, 0), h.w - 1.001), v = Math.min(Math.max((y - h.y0) / h.step, 0), h.h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, z = (p, q) => h.z[q * h.w + p];
    return ((z(i, j) * (1 - a) + z(i + 1, j) * a) * (1 - b) + (z(i, j + 1) * (1 - a) + z(i + 1, j + 1) * a) * b - h.base) / 10;
  };
}

export function createRealistic({ renderer, scene, camera }, cfg, hillData, token, samples, on) {
  const hill = createHills(hillData), draco = new DRACOLoader().setDecoderPath(new URL('../vendor/draco/', import.meta.url).href), small = matchMedia('(pointer:coarse)').matches;
  const tiles = new TilesRenderer(), [lon, lat] = cfg.origin.map(d => d * Math.PI / 180);
  tiles.registerPlugin(new CesiumIonAuthPlugin({ apiToken: token, assetId: ASSET, autoRefreshToken: true }));
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new ReorientationPlugin({ lat, lon, height: hillData.base / 10 + GEOID, azimuth: Math.PI })); // east is +x, north is -z
  if (small) { tiles.lruCache.minBytesSize = 1.2e8; tiles.lruCache.maxBytesSize = 2e8; }
  tiles.setCamera(camera); tiles.group.visible = false; scene.add(tiles.group);

  // Let the walker be seen through whatever stands between them and the camera, as in the drawn view.
  tiles.addEventListener('load-model', e => e.scene.traverse(o => {
    if (!o.isMesh) return; const m = o.material;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, shared);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${CUT_V}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${CUT_F}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\ncutaway();');
    };
    m.customProgramCacheKey = () => 'cutaway'; m.needsUpdate = true;
  }));

  let offset = 0, shown = false, ready = false, over = false;
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), from = new THREE.Vector3(), at = (x, y) => hill(x, y) + offset;
  const surfaces = (x, y, up, depth) => { ray.set(from.set(x, at(x, y) + up, -y), down); ray.far = up + depth; return ray.intersectObject(tiles.group, true).map(h => h.point.y); };
  // The grid and the tiles can disagree by a few metres. Compare them on nearby paths and shift the grid to fit.
  tiles.addEventListener('tiles-load-end', () => {
    if (over || !shown) return; const { x, z } = on.focus(), near = samples.filter(p => Math.hypot(p[0] - x, p[1] + z) < 350), step = Math.max(1, Math.floor(near.length / 40)), d = [];
    for (let i = 0; i < near.length; i += step) { const hits = surfaces(...near[i], 60, 60); if (hits.length) d.push(Math.min(...hits) - at(...near[i])); }
    if (d.length < 8) return; d.sort((a, b) => a - b); const m = d[Math.floor(d.length * 0.4)]; // a little under the median: some samples land on trees
    if (Math.abs(m) > 0.4) { offset += m; on.moved(); }
  });
  tiles.addEventListener('load-model', () => { if (!ready) { ready = true; on.ready(); } });
  tiles.addEventListener('load-error', e => { if (!ready && !over) on.failed(e.error); });

  const list = []; let last = null, was = 0;
  return {
    at,
    /** Ground under someone's feet: the tile surface when it is believable, else the grid. */
    floor(x, y) { const now = performance.now(); if (last && now - was < 60 && Math.hypot(last.x - x, last.y - y) < 4) return last.h; const g = at(x, y), hits = surfaces(x, y, 4.5, 9); was = now; last = { x, y, h: hits.length ? Math.min(...hits) : g }; return last.h; },
    show(v) { shown = tiles.group.visible = v; last = null; },
    update() { camera.updateMatrixWorld(); tiles.setResolutionFromRenderer(camera, renderer); tiles.update(); },
    credit() { list.length = 0; tiles.getAttributions(list); return list.filter(a => a.type === 'string' && a.value).map(a => a.value).join('; '); },
    dispose() { over = true; scene.remove(tiles.group); tiles.dispose(); draco.dispose(); },
  };
}
