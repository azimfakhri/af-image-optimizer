import { describe, expect, it } from 'vitest';
import { missingOffline, precacheList } from '../../src/lib/precache';

const paths = [
  'index.html',
  'embed.html',
  'sw.js',
  'favicon.png',
  'manifest.webmanifest',
  'social-preview.png',
  'icons/icon-192.png',
  'examples/iframe.html',
  'assets/App-a.js',
  'assets/embed-b.js',
  'assets/examples/iframe-c.js',
  'assets/mozjpeg_enc-d.wasm',
  'assets/avif-e.js',
  'assets/avif_enc-f.wasm',
  'assets/libheif-bundle-g.mjs',
];

describe('precacheList', () => {
  const { files, large } = precacheList(paths);

  it('keeps the shell and app files, including codecs and libheif', () => {
    expect(files).toEqual(
      expect.arrayContaining(['/', '/favicon.png', '/manifest.webmanifest', '/icons/icon-192.png', '/assets/App-a.js', '/assets/mozjpeg_enc-d.wasm', '/assets/avif_enc-f.wasm', '/assets/libheif-bundle-g.mjs']),
    );
  });

  it('leaves out online-only pages and the service worker itself', () => {
    for (const p of ['/index.html', '/embed.html', '/sw.js', '/social-preview.png', '/examples/iframe.html', '/assets/embed-b.js', '/assets/examples/iframe-c.js']) expect(files).not.toContain(p);
  });

  it('marks only the two big downloads as skippable', () => {
    expect(large).toEqual(['/assets/avif_enc-f.wasm', '/assets/libheif-bundle-g.mjs']);
  });

  it('normalises Windows paths', () => {
    expect(precacheList(['assets\\App-a.js']).files).toContain('/assets/App-a.js');
  });
});

describe('missingOffline', () => {
  it('names what the cache lacks', () => {
    expect(missingOffline(['https://x/assets/App-a.js'])).toEqual(['AVIF', 'HEIC']);
    expect(missingOffline(['https://x/assets/avif_enc-f.wasm'])).toEqual(['HEIC']);
    expect(missingOffline(['https://x/assets/avif_enc-f.wasm', 'https://x/assets/libheif-bundle-g.mjs'])).toEqual([]);
  });
});
