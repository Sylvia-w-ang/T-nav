// Give our own files a version in their URLs, so a browser never mixes files from two updates.
// Run after any change to js/, data/ or style.css: node scripts/stamp.mjs (the tests fail if it was forgotten).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const js = readdirSync(new URL('js/', root)).sort().map(f => 'js/' + f), data = ['campuses', 'stg', 'utm', 'utsc'].map(f => `data/${f}.json`);
const bare = f => read(f).replace(/\?v=\w+/g, '');
export const version = createHash('sha256').update([...js, ...data, 'style.css'].map(bare).join('\0')).digest('hex').slice(0, 8);
export const stamped = f => (f === 'index.html' ? bare(f).replace(/(href="style\.css|src="js\/main\.js)"/g, `$1?v=${version}"`) : bare(f).replace(/(from '\.\/[\w-]+\.js)'/g, `$1?v=${version}'`));
export const files = ['index.html', ...js];
if (process.argv[1] === new URL(import.meta.url).pathname) { for (const f of files) writeFileSync(new URL(f, root), stamped(f)); console.log('version', version); }
