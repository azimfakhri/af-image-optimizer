import { describe, expect, it } from 'vitest';
import { getPreset } from '../../src/lib/presets';
import { parseWidths, srcsetHtml, variantSettings, variantWidths } from '../../src/lib/srcset';

describe('variantWidths', () => {
  it('keeps widths clearly below the full size, then the full size', () => {
    expect(variantWidths(2400)).toEqual([600, 1200, 1800, 2400]);
    expect(variantWidths(1600)).toEqual([600, 1200, 1600]);
    expect(variantWidths(1300)).toEqual([600, 1300]); // 1200 is within 10 % of 1300
    expect(variantWidths(500)).toEqual([500]);
    expect(variantWidths(1000, [800, 400, 400, 0, 2.5])).toEqual([400, 800, 1000]);
  });
});

describe('parseWidths', () => {
  it('parses lists with commas, spaces and w suffixes', () => {
    expect(parseWidths('1200, 600 1800w')).toEqual([600, 1200, 1800]);
    expect(parseWidths('600,600')).toEqual([600]);
  });
  it('rejects empty or invalid input', () => {
    expect(parseWidths('  ')).toBeNull();
    expect(parseWidths('600, big')).toBeNull();
    expect(parseWidths('0')).toBeNull();
    expect(parseWidths('12, 600')).toBeNull(); // below MIN_SRCSET_WIDTH
    expect(parseWidths('600.5')).toBeNull();
  });
});

describe('variantSettings', () => {
  it('scales the height for cover so the crop stays the same', () => {
    const s = variantSettings(getPreset('og').settings, { width: 1200, height: 630 }, 600);
    expect(s).toMatchObject({ maxWidth: 600, maxHeight: 315, fit: 'cover' });
  });
  it('drops the height limit for inside', () => {
    const s = variantSettings(getPreset('wordpress').settings, { width: 1707, height: 2560 }, 600);
    expect(s.maxWidth).toBe(600);
    expect(s.maxHeight).toBeUndefined();
  });
});

describe('srcsetHtml', () => {
  const webp = {
    mime: 'image/webp',
    candidates: [
      { name: 'my photo-600w.webp', width: 600, height: 400 },
      { name: 'my photo-1200w.webp', width: 1200, height: 800 },
    ],
  };
  it('builds an <img srcset> for one format', () => {
    expect(srcsetHtml([webp], { sizes: '(min-width: 800px) 50vw, 100vw', alt: 'A "cat"' })).toBe(
      '<img src="my%20photo-1200w.webp" srcset="my%20photo-600w.webp 600w, my%20photo-1200w.webp 1200w" ' +
        'sizes="(min-width: 800px) 50vw, 100vw" width="1200" height="800" alt="A &quot;cat&quot;" loading="lazy" decoding="async">',
    );
  });
  it('builds a <picture> with the last source as the <img> fallback', () => {
    const jpeg = { mime: 'image/jpeg', candidates: webp.candidates.map((c) => ({ ...c, name: c.name.replace('webp', 'jpg') })) };
    const html = srcsetHtml([webp, jpeg], { base: '/img/' });
    expect(html.split('\n')).toEqual([
      '<picture>',
      '  <source type="image/webp" srcset="/img/my%20photo-600w.webp 600w, /img/my%20photo-1200w.webp 1200w" sizes="100vw">',
      '  <img src="/img/my%20photo-1200w.jpg" srcset="/img/my%20photo-600w.jpg 600w, /img/my%20photo-1200w.jpg 1200w" sizes="100vw" width="1200" height="800" alt="" loading="lazy" decoding="async">',
      '</picture>',
    ]);
  });
  it('omits srcset/sizes for a single candidate', () => {
    expect(srcsetHtml([{ mime: 'image/webp', candidates: [webp.candidates[0]] }])).toBe(
      '<img src="my%20photo-600w.webp" width="600" height="400" alt="" loading="lazy" decoding="async">',
    );
  });
});
