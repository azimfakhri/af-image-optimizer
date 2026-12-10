#!/usr/bin/env node
// The README's CDN snippets must name this version, and its `integrity` must match dist-lib/element.js as built here:
// a wrong hash makes browsers refuse the script. Run after `npm run build:lib`, for release builds only, because the
// hash legitimately differs once the source changes after a release.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const readme = readFileSync('README.md', 'utf8');
const hash = `sha384-${createHash('sha384').update(readFileSync('dist-lib/element.js')).digest('base64')}`;

const problems = [];
const pinned = [...readme.matchAll(/cdn\.jsdelivr\.net\/npm\/af-image-optimizer(@[^/]+)?\//g)].map((m) => m[1] ?? 'unpinned');
if (!pinned.length) problems.push('README has no CDN snippets');
for (const p of pinned) if (p !== `@${version}`) problems.push(`README CDN snippet is ${p}, expected @${version}`);
if (!readme.includes(`integrity="${hash}"`)) problems.push(`README integrity should be ${hash}`);

for (const p of problems) console.error(p);
if (problems.length) process.exit(1);
console.log(`CDN snippets OK: @${version}, ${hash}`);
