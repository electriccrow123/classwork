// Runs every tests/*.test.mjs file. Usage: node tests/run-all.mjs
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
let failed = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort()) {
  try {
    await import(pathToFileURL(join(dir, f)).href);
    console.log(`✔ ${f}`);
  } catch (e) {
    failed++;
    console.error(`✘ ${f}\n`, e);
  }
}
if (failed) { console.error(`${failed} test file(s) failed`); process.exit(1); }
console.log('all tests passed');
