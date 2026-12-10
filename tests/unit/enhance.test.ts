import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enhance } from '../../src/integrations/enhance';
import type { JobRequest } from '../../src/workers/protocol';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const photo = (name = 'a.jpg') => new File([JPEG], name, { type: 'image/jpeg' });

class FakeForm extends EventTarget {
  requestSubmit = vi.fn();
}

class FakeInput extends EventTarget {
  files: File[] = [];
  form = new FakeForm();
  attrs = new Set<string>();
  setAttribute(name: string) {
    this.attrs.add(name);
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
  pick(...files: File[]) {
    this.files = files;
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/** Fake worker that answers when `release()` is called. */
function setup() {
  const held: (() => void)[] = [];
  const release = () => {
    for (const f of held.splice(0)) f();
  };
  class W {
    onmessage: ((e: MessageEvent) => void) | null = null;
    postMessage(job: JobRequest) {
      held.push(() =>
        this.onmessage?.({
          data: { id: job.id, ok: true, kind: 'encode', buffer: new ArrayBuffer(1), format: 'webp', inWidth: 1, inHeight: 1, width: 1, height: 1, fallback: false, notes: [], ms: 1 },
        } as MessageEvent),
      );
    }
    terminate() {}
  }
  return { pool: { workerFactory: () => new W() as unknown as Worker }, release, jobs: () => held.length };
}

const flush = () => new Promise((r) => setTimeout(r, 5));
const make = () => new FakeInput();
const asInput = (i: FakeInput) => i as unknown as HTMLInputElement;

describe('enhance', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'DataTransfer',
      class {
        files: File[] = [];
        items = { add: (f: File) => this.files.push(f) };
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('replaces the files and fires change', async () => {
    const input = make();
    const { pool, release } = setup();
    const h = enhance(asInput(input), { pool });
    const seen = vi.fn();
    input.addEventListener('change', seen);
    input.pick(photo());
    expect(seen).not.toHaveBeenCalled();
    expect(input.attrs.has('data-optimizing')).toBe(true);
    await flush();
    release();
    await h.ready();
    expect(input.files.map((f) => f.name)).toEqual(['a.webp']);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(input.attrs.has('data-optimizing')).toBe(false);
  });

  it('a new selection without images cancels the batch', async () => {
    const input = make();
    const { pool, release } = setup();
    const h = enhance(asInput(input), { pool });
    input.pick(photo());
    await flush();
    const pdf = new File(['x'], 'doc.pdf', { type: 'application/pdf' });
    input.pick(pdf);
    expect(input.attrs.has('data-optimizing')).toBe(false);
    release();
    await h.ready();
    expect(input.files).toEqual([pdf]);
  });

  it('does not write over a selection that changed without a change event', async () => {
    const input = make();
    const { pool, release } = setup();
    const h = enhance(asInput(input), { pool });
    const seen = vi.fn();
    input.addEventListener('change', seen);
    input.pick(photo());
    await flush();
    input.files = []; // form.reset()
    release();
    await h.ready();
    expect(input.files).toEqual([]);
    expect(seen).not.toHaveBeenCalled();
    expect(input.attrs.has('data-optimizing')).toBe(false);
  });

  it('a throwing callback does not wedge the input or block a held submit', async () => {
    const input = make();
    const { pool, release } = setup();
    const errors: unknown[] = [];
    const onError = (e: unknown) => errors.push(e);
    process.on('uncaughtException', onError);
    const boom = () => {
      throw new Error('host bug');
    };
    const h = enhance(asInput(input), { pool, onProgress: boom, onDone: boom });
    input.pick(photo());
    const submit = Object.assign(new Event('submit', { cancelable: true }), { submitter: null });
    input.form.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    await flush();
    release();
    await h.ready();
    await flush();
    process.off('uncaughtException', onError);
    expect(input.files.map((f) => f.name)).toEqual(['a.webp']);
    expect(input.attrs.has('data-optimizing')).toBe(false);
    expect(input.form.requestSubmit).toHaveBeenCalledTimes(1);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('holds one submit however many arrive during a batch', async () => {
    const input = make();
    const { pool, release } = setup();
    const h = enhance(asInput(input), { pool });
    input.pick(photo());
    for (let i = 0; i < 2; i++) input.form.dispatchEvent(Object.assign(new Event('submit', { cancelable: true }), { submitter: null }));
    await flush();
    release();
    await h.ready();
    await flush();
    expect(input.form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it('dispose during a batch clears data-optimizing and keeps the files', async () => {
    const input = make();
    const { pool } = setup();
    const h = enhance(asInput(input), { pool });
    const original = photo();
    input.pick(original);
    await flush();
    h.dispose();
    await h.ready();
    expect(input.attrs.has('data-optimizing')).toBe(false);
    expect(input.files).toEqual([original]);
  });
});
