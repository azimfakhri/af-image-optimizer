#!/usr/bin/env node
// Regenerates the favicon, app icons and README logo from docs/logo-source.jpeg (all committed).
// The icons use the mark alone: the logo's wording can't be read at icon size.
// The committed files were then compressed with the app itself (PNG, and JPEG with smart quality). Do that again after running this.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = `data:image/jpeg;base64,${readFileSync(resolve(ROOT, 'docs/logo-source.jpeg')).toString('base64')}`;
// Where the mark sits in the source (above the wording), and the whole logo without the empty space around it.
const MARK_AREA = { x: 300, y: 300, w: 420, h: 240 };
const LOGO_AREA = { x: 130, y: 310, w: 764, h: 370 };

// Icon sizes: [file, size, corner radius, background, share of the width the mark fills].
// The maskable icon's mark stays inside its safe zone, because Android can crop the edges.
const OUTPUTS = [
  ['public/favicon.png', 64, 0, null, 1],
  ['public/icons/icon-192.png', 192, 36, '#ffffff', 0.84],
  ['public/icons/icon-512.png', 512, 96, '#ffffff', 0.84],
  ['public/icons/icon-maskable-512.png', 512, 0, '#ffffff', 0.72],
  ['public/icons/apple-touch-icon.png', 180, 0, '#ffffff', 0.84],
];

const browser = await chromium.launch();
const page = await browser.newPage();
const files = await page.evaluate(
  async ({ SOURCE, MARK_AREA, LOGO_AREA, OUTPUTS }) => {
    const img = new Image();
    img.src = SOURCE;
    await img.decode();
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

    // Lift the mark off its pale background using colour saturation, then trim to what's left.
    const area = canvas(MARK_AREA.w, MARK_AREA.h);
    const ctx = area.getContext('2d');
    ctx.drawImage(img, -MARK_AREA.x, -MARK_AREA.y);
    const data = ctx.getImageData(0, 0, area.width, area.height);
    let [left, top, right, bottom] = [area.width, area.height, 0, 0];
    for (let y = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++) {
        const i = (y * area.width + x) * 4;
        const [r, g, b] = data.data.subarray(i, i + 3);
        const alpha = Math.min(255, Math.max(0, ((Math.max(r, g, b) - Math.min(r, g, b) - 12) / 40) * 255));
        data.data[i + 3] = alpha;
        if (alpha > 128) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    ctx.putImageData(data, 0, 0);
    const [w, h] = [right - left + 1, bottom - top + 1];

    const out = {};
    for (const [file, size, radius, background, share] of OUTPUTS) {
      const c = canvas(size, size);
      const g = c.getContext('2d');
      if (background) {
        g.fillStyle = background;
        g.beginPath();
        g.roundRect(0, 0, size, size, radius);
        g.fill();
      }
      const scale = Math.min((size * share) / w, (size * share) / h);
      g.imageSmoothingQuality = 'high';
      g.drawImage(area, left, top, w, h, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale);
      out[file] = c.toDataURL('image/png');
    }
    const logo = canvas(LOGO_AREA.w, LOGO_AREA.h);
    logo.getContext('2d').drawImage(img, -LOGO_AREA.x, -LOGO_AREA.y);
    out['docs/logo.jpeg'] = logo.toDataURL('image/jpeg', 0.88);
    return { out, mark: { left, top, w, h } };
  },
  { SOURCE, MARK_AREA, LOGO_AREA, OUTPUTS },
);
await browser.close();
for (const [file, url] of Object.entries(files.out)) writeFileSync(resolve(ROOT, file), Buffer.from(url.split(',')[1], 'base64'));
console.log('mark', files.mark);
