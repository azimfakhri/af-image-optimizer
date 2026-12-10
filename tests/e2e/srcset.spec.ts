import { copyFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import type { Locator, Page } from '@playwright/test';
import { addFiles, expect, fixture, isPng, output, row, selectPreset, test } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

const enable = (page: Page) => page.getByRole('checkbox', { name: /Also export smaller widths/ }).check();

async function setWidths(page: Page, widths: string) {
  await page.getByLabel('Srcset widths').fill(widths);
  await page.getByLabel('Srcset widths').press('Enter');
}

async function html(r: Locator, name: string) {
  await r.getByText('HTML', { exact: true }).click();
  return r.getByLabel(`HTML for ${name}`).inputValue();
}

async function unzip(page: Page, button: Locator) {
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: dl.suggestedFilename(), files: unzipSync(new Uint8Array(await readFile(await dl.path()))) };
}

test('exports responsive sizes with an <img srcset> snippet', async ({ page }) => {
  await enable(page);
  await addFiles(page, ['landscape.jpg']);
  const o = await output(page, 'landscape.jpg');
  expect([o.width, o.height]).toEqual([1600, 1067]);
  const r = row(page, 'landscape.jpg');
  await expect(r).toContainText(/3 files: landscape-600w\.webp .* · landscape-1200w\.webp .* · landscape-1600w\.webp/);
  expect(await html(r, 'landscape.jpg')).toBe(
    '<img src="landscape-1600w.webp" srcset="landscape-600w.webp 600w, landscape-1200w.webp 1200w, landscape-1600w.webp 1600w" ' +
      'sizes="100vw" width="1600" height="1067" alt="" loading="lazy" decoding="async">',
  );
  const { files } = await unzip(page, page.getByRole('button', { name: 'Download all (ZIP)' }));
  expect(Object.keys(files).sort()).toEqual(['landscape-1200w.webp', 'landscape-1600w.webp', 'landscape-600w.webp']);
});

test('srcset widths apply on Enter or blur, not while typing', async ({ page }) => {
  await enable(page);
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const r = row(page, 'landscape.jpg');
  await expect(r).toContainText('3 files');
  const widths = page.getByLabel('Srcset widths');
  await widths.fill('8');
  await expect(page.getByText(/Enter up to 12 widths like 600, 1200/)).toBeVisible();
  await widths.fill('800');
  await page.waitForTimeout(800); // longer than the re-run debounce
  await expect(r).toContainText('3 files');
  await widths.blur();
  await expect(r).toContainText(/2 files: landscape-800w\.webp .* · landscape-1600w\.webp/);
});

test('snippet and row ZIP keep the picked subfolder', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'directory upload via setInputFiles');
  const dir = info.outputPath('my trip');
  mkdirSync(dir, { recursive: true });
  copyFileSync(fixture('landscape.jpg'), `${dir}/landscape.jpg`);
  await enable(page);
  await setWidths(page, '600');
  await page.locator('input[webkitdirectory]').setInputFiles(dir);
  await output(page, 'landscape.jpg');
  const r = row(page, 'landscape.jpg');
  expect(await html(r, 'my trip/landscape.jpg')).toMatch(/src="my%20trip\/landscape-1600w\.webp" srcset="my%20trip\/landscape-600w\.webp 600w, /);
  const { name, files } = await unzip(page, r.getByRole('button', { name: /^Download / }));
  expect(name).toBe('landscape-srcset.zip');
  expect(Object.keys(files).sort()).toEqual(['my trip/landscape-1600w.webp', 'my trip/landscape-600w.webp']);
});

test('files with the same stem get distinct names that match the snippet', async ({ page }) => {
  await enable(page);
  const jpeg = await readFile(fixture('landscape.jpg'));
  await page.locator('input[type=file][multiple]').setInputFiles([
    { name: 'landscape.jpg', mimeType: 'image/jpeg', buffer: jpeg },
    { name: 'landscape.jfif', mimeType: 'image/jpeg', buffer: jpeg },
  ]);
  const names: string[] = [];
  for (const n of ['landscape.jpg', 'landscape.jfif']) {
    await output(page, n);
    names.push(...[...(await html(row(page, n), n)).matchAll(/[\w-]+-\d+w\.webp/g)].map((m) => m[0]));
  }
  expect(names).toContain('landscape-2-1600w.webp');
  const { files } = await unzip(page, page.getByRole('button', { name: 'Download all (ZIP)' }));
  expect(Object.keys(files).sort()).toEqual([...new Set(names)].sort());
});

test('a flat transparent logo stays PNG at every width, with no JPEG fallback', async ({ page }) => {
  await enable(page);
  await setWidths(page, '400, 600');
  await page.getByRole('checkbox', { name: /JPEG fallback/ }).check();
  await addFiles(page, ['logo-transparent.png']);
  expect(isPng(await output(page, 'logo-transparent.png'))).toBe(true);
  const r = row(page, 'logo-transparent.png');
  const snippet = await html(r, 'logo-transparent.png');
  expect(snippet).not.toContain('<picture>');
  const names = [...snippet.matchAll(/logo-transparent-\d+w\.\w+/g)].map((m) => m[0]);
  expect(names.length).toBeGreaterThan(1);
  expect(names.every((n) => n.endsWith('.png'))).toBe(true);
  const { files } = await unzip(page, r.getByRole('button', { name: /^Download / }));
  expect(Object.keys(files).sort()).toEqual([...new Set(names)].sort());
});

test('AVIF with a JPEG fallback builds a <picture>', async ({ page }) => {
  await page.getByLabel('Output format').selectOption('avif');
  await enable(page);
  await page.getByRole('checkbox', { name: /JPEG fallback/ }).check();
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const lines = (await html(row(page, 'landscape.jpg'), 'landscape.jpg')).split('\n');
  expect(lines[1]).toBe('  <source type="image/avif" srcset="landscape-600w.avif 600w, landscape-1200w.avif 1200w, landscape-1600w.avif 1600w" sizes="100vw">');
  expect(lines[2]).toMatch(/^ {2}<img src="landscape-1600w\.jpg" srcset="landscape-600w\.jpg 600w, /);
});

test('cover preset keeps the crop; sizes attribute is used', async ({ page }) => {
  await selectPreset(page, 'WhatsApp / Facebook');
  await enable(page);
  await page.getByRole('checkbox', { name: /JPEG fallback/ }).check();
  await page.getByLabel('Output format').selectOption('webp');
  await page.getByLabel('Sizes attribute').fill('50vw');
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const r = row(page, 'landscape.jpg');
  expect((await html(r, 'landscape.jpg')).split('\n')).toEqual([
    '<picture>',
    '  <source type="image/webp" srcset="landscape-600w.webp 600w, landscape-1200w.webp 1200w" sizes="50vw">',
    '  <img src="landscape-1200w.jpg" srcset="landscape-600w.jpg 600w, landscape-1200w.jpg 1200w" sizes="50vw" width="1200" height="630" alt="" loading="lazy" decoding="async">',
    '</picture>',
  ]);
  const { files } = await unzip(page, r.getByRole('button', { name: /^Download / }));
  expect(Object.keys(files).sort()).toEqual(['landscape-1200w.jpg', 'landscape-1200w.webp', 'landscape-600w.jpg', 'landscape-600w.webp']);
  const dims = await page.evaluate(async (bytes) => {
    const b = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    return [b.width, b.height];
  }, [...files['landscape-600w.jpg']]);
  expect(dims).toEqual([600, 315]);
});

test('target mode keeps every width under the size; preset switch keeps srcset on', async ({ page }) => {
  await enable(page);
  await selectPreset(page, 'Form upload');
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const { files } = await unzip(page, row(page, 'landscape.jpg').getByRole('button', { name: /^Download / }));
  expect(Object.keys(files).sort()).toEqual(['landscape-1200w.jpg', 'landscape-600w.jpg']);
  for (const f of Object.values(files)) expect(f.length).toBeLessThanOrEqual(100 * 1024);
});

test('two drops before a re-render still get distinct names', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', "WebKit can't read entries of a synthetic DataTransfer");
  await enable(page);
  await setWidths(page, '600');
  const bytes = [...(await readFile(fixture('landscape.jpg')))];
  // Drops resolve their files asynchronously, so both reach addFiles before React re-renders.
  await page.getByText('Drop images or folders here').evaluate((el, b) => {
    const zone = el.parentElement!;
    for (const name of ['landscape.jpg', 'landscape.jfif']) {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(b)], name, { type: 'image/jpeg' }));
      zone.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, bytes);
  await output(page, 'landscape.jpg');
  await output(page, 'landscape.jfif');
  await expect(row(page, 'landscape.jfif')).toContainText('landscape-2-1600w.webp');
});

test('a failed copy says so', async ({ page }) => {
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await enable(page);
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const r = row(page, 'landscape.jpg');
  await r.getByText('HTML', { exact: true }).click();
  await r.getByRole('button', { name: 'Copy HTML' }).click();
  await expect(r).toContainText("Couldn't copy; select the text above instead.");
});

test('turning srcset on keeps the selected preset', async ({ page }) => {
  await selectPreset(page, 'WhatsApp / Facebook');
  await enable(page);
  await setWidths(page, '600');
  await expect(page.getByRole('radio', { name: 'WhatsApp / Facebook', exact: true })).toHaveAttribute('aria-checked', 'true');
});
