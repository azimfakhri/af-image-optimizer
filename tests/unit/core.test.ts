import { describe, expect, it } from 'vitest';
import { createOptimizer, resolveSettings } from '../../src/core';
import { readDimensions, readOrientation } from '../../src/lib/dimensions';
import { Pool } from '../../src/lib/pipeline';
import type { JobRequest, JobResponse } from '../../src/workers/protocol';

describe('readDimensions', () => {
  it('reads JPEG SOF after APP segments', () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x0f, 0xa0, 0x17, 0x70, 3, 0, 0]);
    expect(readDimensions(b, 'jpeg')).toEqual({ width: 6000, height: 4000 });
  });
  it('reads PNG IHDR', () => {
    const b = new Uint8Array(24);
    b.set([0, 0, 7, 8], 16);
    b.set([0, 0, 3, 0xf4], 20);
    expect(readDimensions(b, 'png')).toEqual({ width: 1800, height: 1012 });
  });
  it('reads WebP VP8X', () => {
    const b = new Uint8Array(30);
    b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    b.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    b.set([0x57, 0x02, 0x00], 24); // 600-1
    b.set([0x50, 0x01, 0x00], 27); // 337-1
    expect(readDimensions(b, 'webp')).toEqual({ width: 600, height: 337 });
  });

  it('reads the largest HEIC ispe (skipping tile/thumbnail extents)', () => {
    const ispe = (w: number, h: number) => {
      const box = new Uint8Array(20);
      const v = new DataView(box.buffer);
      v.setUint32(0, 20);
      box.set([...'ispe'].map((c) => c.charCodeAt(0)), 4);
      v.setUint32(12, w);
      v.setUint32(16, h);
      return box;
    };
    const b = new Uint8Array(100);
    b.set(ispe(512, 512), 10);
    b.set(ispe(4032, 3024), 40);
    b.set(ispe(320, 240), 70);
    expect(readDimensions(b, 'heic')).toEqual({ width: 4032, height: 3024 });
    expect(readDimensions(new Uint8Array(40), 'heic')).toBeNull();
  });
});

describe('readOrientation', () => {
  it('finds the EXIF orientation in a JPEG header', () => {
    const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0];
    const body = [...'Exif'].map((c) => c.charCodeAt(0)).concat([0, 0], tiff);
    const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
    expect(readOrientation(new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda]))).toBe(6);
    expect(readOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toBe(1);
    expect(readOrientation(new Uint8Array([0x89, 0x50]))).toBe(1);
  });
});

describe('resolveSettings', () => {
  it('accepts aspect limits as numbers or strings and validates them', () => {
    expect(resolveSettings({ minAspect: '4:3', cropPosition: 'top' })).toMatchObject({ minAspect: 4 / 3, cropPosition: 'top', maxWidth: 1600 });
    expect(resolveSettings({ maxAspect: 16 / 9 }).maxAspect).toBeCloseTo(1.7778);
    expect(() => resolveSettings({ minAspect: '16:9', maxAspect: '4:3' })).toThrow(/larger than maxAspect/);
    expect(() => resolveSettings({ minAspect: 'tall' })).toThrow(TypeError);
    expect('minAspect' in resolveSettings({ minAspect: undefined })).toBe(true);
  });

  it('starts from the preset and applies overrides', () => {
    const s = resolveSettings({ preset: 'og', quality: 70 });
    expect(s).toMatchObject({ maxWidth: 1200, maxHeight: 630, fit: 'cover', quality: 70, opaqueFormat: 'jpeg' });
  });
  it('ignores undefined fields except explicit size limits', () => {
    expect(resolveSettings({ preset: 'og', quality: undefined }).quality).toBe(82);
    expect(resolveSettings({ preset: 'content', maxWidth: undefined }).maxWidth).toBeUndefined();
  });
  it('defaults to the content preset', () => {
    expect(resolveSettings().maxWidth).toBe(1600);
  });
  it('moves the preset quality to the AVIF scale unless quality is given', () => {
    expect(resolveSettings({ format: 'avif' }).quality).toBe(55);
    expect(resolveSettings({ format: 'avif', quality: 70 }).quality).toBe(70);
  });
});

/** Fake worker: replies after `release(id)` is called. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  job: JobRequest | null = null;
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(job: JobRequest) {
    this.job = job;
  }
  terminate() {
    this.terminated = true;
  }
  finish() {
    const id = this.job!.id;
    this.job = null;
    this.onmessage?.({ data: { id, ok: false, error: 'done' } } as MessageEvent);
  }
}

const job = (id: string) => ({ id, file: new Blob(), inputFormat: 'jpeg', settings: resolveSettings() }) as JobRequest;
const busy = () => FakeWorker.all.filter((w) => w.job && !w.terminated).map((w) => w.job!.id);

describe('Pool', () => {
  it('respects concurrency and the megapixel budget', async () => {
    FakeWorker.all = [];
    const pool = new Pool({ concurrency: 3, budgetMP: 50, workerFactory: () => new FakeWorker() as unknown as Worker });
    const done: string[] = [];
    for (const [id, mp] of [['a', 24], ['b', 24], ['c', 24], ['d', 1]] as const) pool.run(job(id), mp).then(() => done.push(id));
    expect(busy()).toEqual(['a', 'b']); // c would exceed 50 MP; d waits behind it (FIFO)
    FakeWorker.all.find((w) => w.job?.id === 'a')!.finish();
    await Promise.resolve();
    expect(busy().sort()).toEqual(['b', 'c', 'd']);
  });
  it('runs an over-budget job alone', () => {
    FakeWorker.all = [];
    const pool = new Pool({ concurrency: 2, budgetMP: 10, workerFactory: () => new FakeWorker() as unknown as Worker });
    pool.run(job('huge'), 100);
    pool.run(job('small'), 1);
    expect(busy()).toEqual(['huge']);
  });
  it('cancels queued and running jobs', async () => {
    FakeWorker.all = [];
    const pool = new Pool({ concurrency: 1, workerFactory: () => new FakeWorker() as unknown as Worker });
    const a = pool.run(job('a'));
    const b = pool.run(job('b'));
    pool.cancel('b');
    expect(await b).toMatchObject({ ok: false, error: 'cancelled' });
    pool.cancel('a');
    expect(await a).toMatchObject({ ok: false, error: 'cancelled' });
    expect(FakeWorker.all[0].terminated).toBe(true);
  });
});

/**
 * Fake encoder for srcset(): an 800×800 source. Auto picks PNG at full size and WebP when downscaled, like a flat
 * graphic whose resize adds blended colours. `size(format, width)` sets the output bytes; `fail(format, width)` errors.
 */
function fakeEncoder(size: (f: string, w: number) => number, fail: (f: string, w: number) => boolean = () => false) {
  const jobs: JobRequest[] = [];
  const factory = () => {
    const w = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null,
      terminate() {},
      postMessage(job: JobRequest) {
        jobs.push(job);
        const s = job.settings;
        const width = Math.min(800, s.maxWidth ?? 800);
        const format = s.format === 'auto' ? (width === 800 ? 'png' : 'webp') : s.format === 'jpeg' ? 'png' : s.format;
        const data: JobResponse = fail(format, width)
          ? { id: job.id, ok: false, error: 'too big' }
          : {
              id: job.id, ok: true, kind: 'encode', buffer: new ArrayBuffer(size(format, width)), format,
              inWidth: 800, inHeight: 800, width, height: width, fallback: false, notes: [], ms: 1,
            };
        queueMicrotask(() => w.onmessage?.({ data } as MessageEvent));
      },
    };
    return w as unknown as Worker;
  };
  const optimizer = createOptimizer({ concurrency: 4, workerFactory: factory });
  const probe = { format: 'png' as const, width: 800, height: 800 };
  return { jobs, optimizer, probe };
}

describe('srcset', () => {
  it('pins every width to the full-size format and keeps sizes descending', async () => {
    const { jobs, optimizer, probe } = fakeEncoder((_, w) => w * 10);
    const r = await optimizer.srcset(new Blob(), { format: 'auto', maxWidth: 800 }, { probe, name: 'logo.png', widths: [400, 600] });
    expect(r.sets).toHaveLength(1);
    expect(r.sets[0].format).toBe('png');
    expect(r.sets[0].variants.map((v) => [v.format, v.file.name])).toEqual([
      ['png', 'logo-400w.png'],
      ['png', 'logo-600w.png'],
      ['png', 'logo-800w.png'],
    ]);
    expect(jobs.slice(1).every((j) => j.settings.format === 'png')).toBe(true);
  });
  it('drops widths that are not smaller in bytes than a wider one', async () => {
    const { optimizer, probe } = fakeEncoder((_, w) => (w === 800 ? 100 : w));
    const r = await optimizer.srcset(new Blob(), { format: 'auto', maxWidth: 800 }, { probe, name: 'logo.png', widths: [400, 600] });
    expect(r.sets[0].variants.map((v) => v.width)).toEqual([800]);
    expect(r.notes.join(' ')).toMatch(/400w, 600w skipped/);
    expect(r.html()).not.toContain('srcset=');
  });
  it('skips a fallback in the same format, and keeps a different one', async () => {
    // Asked for as JPEG, the fake returns PNG (transparent flat graphic): same as a PNG output → no fallback.
    const a = fakeEncoder((_, w) => w);
    const same = await a.optimizer.srcset(new Blob(), { format: 'png', maxWidth: 800 }, { probe: a.probe, widths: [400], fallback: 'jpeg' });
    expect(same.sets.map((s) => s.format)).toEqual(['png']);
    const b = fakeEncoder((_, w) => w);
    const diff = await b.optimizer.srcset(new Blob(), { format: 'webp', maxWidth: 800 }, { probe: b.probe, widths: [400], fallback: 'jpeg' });
    expect(diff.sets.map((s) => [s.format, s.variants.map((v) => v.format)])).toEqual([
      ['webp', ['webp', 'webp']],
      ['png', ['png', 'png']],
    ]);
    expect(diff.html()).toContain('<source type="image/webp"');
  });
  it('a failed width or fallback is skipped with a note instead of failing the call', async () => {
    const { optimizer, probe } = fakeEncoder((_, w) => w, (f, w) => (f === 'webp' && w === 400) || f === 'png');
    const r = await optimizer.srcset(new Blob(), { format: 'webp', maxWidth: 800 }, { probe, widths: [400, 600], fallback: 'jpeg' });
    expect(r.sets.map((s) => [s.format, s.variants.map((v) => v.width)])).toEqual([['webp', [600, 800]]]);
    expect(r.notes).toEqual(['WEBP 400w skipped: too big', 'Fallback skipped: too big']);
  });
  it('a cancel still rejects', async () => {
    const { optimizer, probe } = fakeEncoder((_, w) => w);
    const ctl = new AbortController();
    ctl.abort();
    await expect(optimizer.srcset(new Blob(), {}, { probe, signal: ctl.signal })).rejects.toMatchObject({ code: 'cancelled' });
  });
});
