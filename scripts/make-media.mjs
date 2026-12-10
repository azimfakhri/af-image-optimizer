#!/usr/bin/env node
// Regenerates docs/demo.gif and public/social-preview.png (both committed) from the real app.
// Needs ffmpeg, the images from ./scripts/make-fixtures.sh, and the app running: npm run build && npx vite preview --port 4173
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const URL = process.argv[2] ?? 'http://localhost:4173/';
const image = (name) => resolve(ROOT, 'tests/fixtures', name);
const dir = mkdtempSync(join(tmpdir(), 'media-'));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1000, height: 655 }, deviceScaleFactor: 1.6, colorScheme: 'light', serviceWorkers: 'block' });
const page = await context.newPage();
await page.goto(URL);

// Screenshots with their real durations: sharper than a recorded video.
const frames = [];
async function film(until) {
  let done = false;
  const action = until().finally(() => (done = true));
  while (!done) {
    const file = join(dir, `${String(frames.length).padStart(4, '0')}.png`);
    const t = Date.now();
    await page.screenshot({ path: file, scale: 'css' });
    await page.waitForTimeout(Math.max(0, 90 - (Date.now() - t)));
    frames.push({ file, ms: Date.now() - t });
  }
  await action;
}
const hold = (ms) => film(() => page.waitForTimeout(ms));
const row = (name) => page.getByRole('listitem').filter({ hasText: name });

await hold(1200);
await page.locator('input[type=file][multiple]').setInputFiles(['camera-24mp.jpg', 'photo.png', 'iphone.heic'].map(image));
await film(async () => {
  for (const name of ['camera-24mp.jpg', 'photo.png', 'iphone.heic']) await row(name).getByRole('button', { name: /^Download / }).waitFor({ timeout: 60_000 });
});
console.log((await row('camera-24mp.jpg').innerText()).replace(/\n+/g, ' | '));
await hold(1800);
await row('camera-24mp.jpg').getByRole('button', { name: /^Compare / }).click();
const slider = page.getByRole('dialog').locator('input[type=range]').first();
await slider.waitFor();
await page.waitForTimeout(600);
const box = await slider.boundingBox();
const y = box.y + box.height / 2;
await page.mouse.move(box.x + box.width / 2, y);
await page.mouse.down();
await film(async () => {
  for (const [from, to] of [[0.5, 0.15], [0.15, 0.85], [0.85, 0.5]]) {
    for (let i = 0; i <= 24; i++) {
      await page.mouse.move(box.x + box.width * (from + ((to - from) * i) / 24), y);
      await page.waitForTimeout(45);
    }
  }
});
await page.mouse.up();
await hold(1200);

writeFileSync(join(dir, 'list.txt'), frames.map((f) => `file '${f.file}'\nduration ${(f.ms / 1000).toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1).file}'\n`);
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
  '-vf', 'fps=10,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
  resolve(ROOT, 'docs/demo.gif'),
]);

// The link preview: the same compare view beside the name.
const shot = (await page.screenshot()).toString('base64');
const mark = readFileSync(resolve(ROOT, 'public/icons/icon-512.png')).toString('base64');
const card = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await card.setContent(`<style>
  body { margin: 0; width: 1280px; height: 640px; overflow: hidden; background: #0f1115; color: #f4f3ee; font-family: -apple-system, Inter, Segoe UI, sans-serif; position: relative }
  .text { position: absolute; left: 72px; top: 96px; width: 480px }
  .mark { width: 92px; border-radius: 20px; display: block; margin-bottom: 26px }
  h1 { font-size: 72px; letter-spacing: -2px; margin: 0 }
  .size { font-size: 42px; font-weight: 700; color: #7ea6ff; margin: 12px 0 22px }
  p { font-size: 26px; line-height: 1.35; color: #b9b8b2; margin: 0 }
  .shot { position: absolute; left: 600px; top: 70px; width: 820px; border-radius: 16px }
</style><div class="text"><img class="mark" src="data:image/png;base64,${mark}"><h1>MinAF</h1><div class="size">4.2 MB → 118 KB</div><p>Compress images 90%+ in your browser.<br>Nothing is uploaded.</p></div>
<img class="shot" src="data:image/png;base64,${shot}">`);
await card.screenshot({ path: resolve(ROOT, 'public/social-preview.png') });
await browser.close();
rmSync(dir, { recursive: true, force: true });
