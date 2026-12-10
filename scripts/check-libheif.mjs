#!/usr/bin/env node
// LGPL: the build must ship libheif as the upstream file, byte for byte. Usage: check-libheif.mjs <build dir>...
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const require = createRequire(import.meta.url);
const upstream = join(dirname(require.resolve('libheif-js/package.json')), 'libheif-wasm/libheif-bundle.mjs');
const expected = sha(upstream);

let failed = false;
for (const dir of process.argv.slice(2)) {
  const found = globSync(join(dir, 'assets/libheif-bundle-*'));
  const bad = found.filter((f) => sha(f) !== expected);
  if (found.length === 0 || bad.length > 0) {
    failed = true;
    console.error(`${dir}: ${found.length === 0 ? 'no libheif file found' : `differs from ${upstream}: ${bad.join(', ')}`}`);
  } else {
    console.log(`${dir}: libheif matches upstream (${expected.slice(0, 12)}…)`);
  }
}
if (failed || process.argv.length < 3) process.exit(1);
