#!/usr/bin/env bash
# Rebuild vendor/tiles.min.js (3d-tiles-renderer plus three's Draco loader) and vendor/draco/. Needs node.
set -e; root="$(cd "$(dirname "$0")/.." && pwd)"; work="$(mktemp -d)"; cd "$work"; npm init -y >/dev/null
npm i three@0.180.0 3d-tiles-renderer@0.5.5 esbuild --legacy-peer-deps >/dev/null
cat > in.js <<'J'
export { TilesRenderer } from '3d-tiles-renderer/three';
export { CesiumIonAuthPlugin, ReorientationPlugin, GLTFExtensionsPlugin } from '3d-tiles-renderer/plugins';
export { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
J
cat > b.mjs <<'J'
import { build } from 'esbuild';
await build({ entryPoints: ['in.js'], bundle: true, minify: true, format: 'esm', outfile: 'tiles.min.js', legalComments: 'inline',
  plugins: [{ name: 'three', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: './three.module.min.js', external: true })); } }] });
J
node b.mjs; mkdir -p "$root/vendor/draco"
cp tiles.min.js "$root/vendor/"; cp node_modules/three/examples/jsm/libs/draco/gltf/{draco_decoder.wasm,draco_wasm_wrapper.js} "$root/vendor/draco/"
cp node_modules/3d-tiles-renderer/LICENSE "$root/vendor/3d-tiles-renderer-LICENSE"
