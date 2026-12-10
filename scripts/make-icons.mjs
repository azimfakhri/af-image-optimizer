#!/usr/bin/env node
// Regenerates the app icons in public/icons (committed). The glyph stays inside the maskable safe zone.
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';

const OUT = resolve(import.meta.dirname, '../public/icons');
const svg = (radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="display:block;width:100%;height:100%">
  <rect width="512" height="512" rx="${radius}" fill="#2f6fed"/>
  <rect x="146" y="166" width="220" height="180" rx="20" fill="none" stroke="#fff" stroke-width="20"/>
  <circle cx="212" cy="222" r="20" fill="#fff"/>
  <path d="M166 326l70-74 44 46 32-32 34 34v26z" fill="#fff"/>
</svg>`;

const browser = await chromium.launch();
for (const [name, size, radius] of [
  ['icon-192.png', 192, 96],
  ['icon-512.png', 512, 96],
  ['icon-maskable-512.png', 512, 0],
  ['apple-touch-icon.png', 180, 0],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<!doctype html><body style="margin:0;background:transparent">${svg(radius)}</body>`);
  await page.screenshot({ path: resolve(OUT, name), omitBackground: true });
  await page.close();
}
await browser.close();
