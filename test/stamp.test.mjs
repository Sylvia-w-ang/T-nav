import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { files, stamped, version } from '../scripts/stamp.mjs';
test('file versions are up to date (run: node scripts/stamp.mjs)', () => {
  for (const f of files) assert.ok(readFileSync(new URL('../' + f, import.meta.url), 'utf8') === stamped(f), f);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'); for (const f of ['style.css', 'js/main.js']) assert.ok(html.includes(`${f}?v=${version}`));
});
