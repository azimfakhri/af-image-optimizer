import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers.ts';

const KEY = 'af-image-optimizer:presets';
const summary = (page: Page) => page.locator('summary', { hasText: 'Settings:' });

async function savePreset(page: Page, name: string) {
  await page.getByRole('button', { name: 'Save as preset' }).click();
  await page.getByLabel('Preset name').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('radio', { name, exact: true })).toBeChecked();
}

const file = (text: string) => ({ name: 'presets.json', mimeType: 'application/json', buffer: Buffer.from(text) });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('a saved preset survives a reload and restores its settings', async ({ page }) => {
  await page.getByLabel('Max width').fill('800');
  await page.getByLabel('Output format').selectOption('jpeg');
  await savePreset(page, 'Blog');

  await page.reload();
  await page.getByRole('radio', { name: 'Thumbnail', exact: true }).click();
  await expect(summary(page)).toContainText('600 px wide');

  await page.getByRole('radio', { name: 'Blog', exact: true }).click();
  await expect(summary(page)).toContainText('800 px wide');
  await expect(page.getByLabel('Output format')).toHaveValue('jpeg');
});

test('editing a saved preset moves to Custom, and saving again can replace it', async ({ page }) => {
  await page.getByLabel('Max width').fill('800');
  await savePreset(page, 'Blog');
  await page.getByLabel('Max width').fill('900');
  await expect(page.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();

  page.once('dialog', (d) => d.accept());
  await savePreset(page, 'blog');
  await expect(page.getByRole('radio', { name: 'Blog', exact: true })).toHaveCount(0);
  await expect(summary(page)).toContainText('900 px wide');
});

test('a built-in name is refused', async ({ page }) => {
  await page.getByRole('button', { name: 'Save as preset' }).click();
  await page.getByLabel('Preset name').fill('thumbnail');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'built-in' })).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
});

test('deleting the selected preset keeps the current settings', async ({ page }) => {
  await page.getByLabel('Max width').fill('800');
  await savePreset(page, 'Blog');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete preset' }).click();
  await expect(page.getByRole('radio', { name: 'Blog', exact: true })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();
  await expect(summary(page)).toContainText('800 px wide');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Blog', exact: true })).toHaveCount(0);
});

test('export and import move presets to another browser', async ({ page, browser, baseURL }) => {
  await expect(page.getByRole('button', { name: 'Export presets' })).toBeDisabled();
  await page.getByLabel('Max width').fill('800');
  await savePreset(page, 'Blog');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export presets' }).click()]);
  const text = await readFile(await download.path(), 'utf8');

  const other = await browser.newPage({ baseURL });
  await other.goto('/');
  await other.getByLabel('Presets file').setInputFiles(file(text));
  await expect(other.getByRole('status').filter({ hasText: 'Imported 1 preset.' })).toBeVisible();
  await other.getByRole('radio', { name: 'Blog', exact: true }).click();
  await expect(summary(other)).toContainText('800 px wide');
  await other.close();
});

test('a bad file imports nothing and says why', async ({ page }) => {
  await page.getByLabel('Max width').fill('800');
  await savePreset(page, 'Blog');
  const before = await page.evaluate((k) => localStorage.getItem(k), KEY);

  await page.getByLabel('Presets file').setInputFiles(file('not json'));
  await expect(page.getByRole('status').filter({ hasText: "Nothing imported. This file isn't valid JSON." })).toBeVisible();

  const stored = JSON.parse(before!);
  const bad = JSON.stringify({ ...stored, presets: [{ name: 'New', settings: stored.presets[0].settings }, { name: 'Bad', settings: { ...stored.presets[0].settings, format: 'gif' } }] });
  await page.getByLabel('Presets file').setInputFiles(file(bad));
  await expect(page.getByRole('status').filter({ hasText: '"Bad": format must be' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'New', exact: true })).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(before);
});

test('corrupt storage does not break the page', async ({ page }) => {
  await page.evaluate((k) => localStorage.setItem(k, '{broken'), KEY);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save as preset' })).toBeVisible();
});

test('responsive export survives switching to a saved preset', async ({ page }) => {
  await page.getByLabel('Max width').fill('800');
  await savePreset(page, 'Blog');
  await page.getByRole('radio', { name: 'Thumbnail', exact: true }).click();
  await page.getByRole('checkbox', { name: /Also export smaller widths/ }).check();
  await page.getByRole('radio', { name: 'Blog', exact: true }).click();
  await expect(summary(page)).toContainText('srcset');
  expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY))!).presets[0].settings).not.toHaveProperty('srcset');
});

test('embeds have no saved presets and leave storage alone', async ({ page }) => {
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ app: 'af-image-optimizer', version: 1, presets: [{ name: 'Mine', settings: { fit: 'inside', format: 'auto', opaqueFormat: 'webp', mode: 'smart', quality: 80, ssimTarget: 0.98, targetKB: 200, suffix: '' } }] })), KEY);
  await page.goto('/embed.html');
  await expect(page.getByRole('radio', { name: 'Thumbnail', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Mine', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save as preset' })).toHaveCount(0);

  await page.goto('/examples/web-component.html');
  const element = page.locator('image-optimizer');
  await expect(element.getByRole('radio', { name: 'Thumbnail', exact: true })).toBeVisible();
  await expect(element.getByRole('radio', { name: 'Mine', exact: true })).toHaveCount(0);
  await expect(element.getByRole('button', { name: 'Save as preset' })).toHaveCount(0);
});
