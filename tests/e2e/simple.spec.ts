import type { Page } from '@playwright/test';
import { addFiles, expect, output, row, test } from './helpers.ts';

test.use({ startInAdvanced: false });

const chip = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const custom = (page: Page) => page.getByText('Custom settings:');
const summary = (page: Page) => page.locator('summary', { hasText: 'Settings:' });

test('the site starts in Simple and an image goes straight through', async ({ page }) => {
  await page.goto('/');
  await expect(chip(page, 'Simple')).toBeChecked();
  await expect(chip(page, 'Website')).toBeChecked();
  await expect(chip(page, 'Balanced')).toBeChecked();
  await expect(page.getByLabel('Output format')).toHaveCount(0);
  await expect(chip(page, 'Web hero')).toHaveCount(0);
  await expect(custom(page)).toHaveCount(0);

  await addFiles(page, ['landscape.jpg']);
  const o = await output(page, 'landscape.jpg');
  expect(o.width).toBe(1600);
  await expect(row(page, 'landscape.jpg')).toContainText('1600×1067 · WEBP');
  await expect(row(page, 'landscape.jpg')).not.toContainText('SSIM');
});

test('the view is remembered', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Advanced').click();
  await expect(page.getByLabel('Output format')).toBeVisible();
  await page.reload();
  await expect(chip(page, 'Advanced')).toBeChecked();
  await chip(page, 'Simple').click();
  await page.reload();
  await expect(chip(page, 'Simple')).toBeChecked();
});

test('switching view keeps settings and does not re-encode', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Instagram').click();
  await addFiles(page, ['landscape.jpg']);
  await output(page, 'landscape.jpg');
  const before = await row(page, 'landscape.jpg').locator('img').getAttribute('src');

  await chip(page, 'Advanced').click();
  await expect(summary(page)).toContainText('1080×1350 crop');
  await expect(chip(page, 'Instagram post')).toBeChecked();
  await chip(page, 'Simple').click();
  await chip(page, 'Advanced').click();
  await page.waitForTimeout(700); // Past the settings debounce.
  await expect(row(page, 'landscape.jpg')).toHaveAttribute('aria-busy', 'false');
  expect(await row(page, 'landscape.jpg').locator('img').getAttribute('src')).toBe(before);
});

test('the quality choice carries across presets', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Best quality').check();
  await expect(chip(page, 'Website')).toBeChecked();
  await chip(page, 'Instagram').click();
  await expect(chip(page, 'Best quality')).toBeChecked();
  await expect(custom(page)).toHaveCount(0);
  await chip(page, 'Advanced').click();
  await expect(chip(page, 'Max fidelity')).toBeChecked();
});

test('a form upload needs no quality choice', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Form upload').click();
  await expect(chip(page, 'Balanced')).toHaveCount(0);
});

test('settings Simple cannot show are reported, not reset', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Advanced').click();
  await page.getByLabel('Max width').fill('800');
  await chip(page, 'Simple').click();
  await expect(custom(page)).toContainText('800 px wide');
  await expect(chip(page, 'Website')).not.toBeChecked();
  await expect(chip(page, 'Balanced')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change in Advanced' }).click();
  await expect(page.getByLabel('Max width')).toHaveValue('800');
});

test('a preset Simple does not offer, and responsive export, are reported', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Advanced').click();
  await chip(page, 'Web hero').click();
  await chip(page, 'Simple').click();
  await expect(custom(page)).toContainText('2400 px wide');
  await chip(page, 'Website').click();
  await expect(custom(page)).toHaveCount(0);

  await chip(page, 'Advanced').click();
  await page.getByRole('checkbox', { name: /Also export smaller widths/ }).check();
  await chip(page, 'Simple').click();
  await expect(custom(page)).toContainText('srcset');
});

test('saved presets work in both views', async ({ page }) => {
  await page.goto('/');
  await chip(page, 'Advanced').click();
  await page.getByLabel('Max width').fill('800');
  await page.getByRole('button', { name: 'Save as preset' }).click();
  await page.getByLabel('Preset name').fill('Blog');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await chip(page, 'Simple').click();
  await expect(chip(page, 'Blog')).toBeChecked();
  await expect(custom(page)).toHaveCount(0);
  await chip(page, 'Website').click();
  await chip(page, 'Blog').click();
  await chip(page, 'Advanced').click();
  await expect(page.getByLabel('Max width')).toHaveValue('800');
});

test('embeds start in Advanced, can ask for Simple, and leave storage alone', async ({ page }) => {
  await page.goto('/embed.html');
  await expect(chip(page, 'Advanced')).toBeChecked();
  await expect(page.getByLabel('Output format')).toBeVisible();
  await chip(page, 'Simple').click();
  await page.goto('/embed.html');
  await expect(chip(page, 'Advanced')).toBeChecked();

  await page.goto('/embed.html?view=simple');
  await expect(chip(page, 'Simple')).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('af-image-optimizer:view'))).toBeNull();

  await page.goto('/examples/web-component.html');
  const element = page.locator('image-optimizer');
  await expect(element.getByRole('radio', { name: 'Advanced', exact: true })).toBeChecked();
  await element.evaluate((el) => el.setAttribute('view', 'simple'));
  await expect(element.getByRole('radio', { name: 'Simple', exact: true })).toBeChecked();
});

test('pinned settings are not custom in Simple, and stay applied', async ({ page }) => {
  await page.goto('/embed.html?view=simple&max-width=800');
  await expect(custom(page)).toHaveCount(0);
  await chip(page, 'Email').click();
  await expect(custom(page)).toHaveCount(0);
  await addFiles(page, ['landscape.jpg']);
  expect((await output(page, 'landscape.jpg')).width).toBe(800);
});
