import workerUrl from '../workers/encoder.worker.ts?worker&url';
import { OUT_OF_MEMORY, WORKER_START_FAILED, type JobRequest, type JobResponse, type WorkerReady } from '../workers/protocol';

interface Slot {
  worker: Worker;
  jobId: string | null;
  /** The worker's script has loaded. */
  started: boolean;
}

interface Pending {
  job: JobRequest;
  cost: number;
  resolve: (r: JobResponse) => void;
}

interface Running {
  slot: Slot;
  cost: number;
  resolve: (r: JobResponse) => void;
}

export type WorkerFactory = () => Worker;

/**
 * Start the encoder worker from `url` (default: the bundled worker).
 * Browsers refuse cross-origin worker scripts, so when the library is served from a CDN
 * we start a same-origin blob worker that imports the real one (its WASM then resolves against the CDN).
 */
export function startWorker(url: string = workerUrl): Worker {
  const abs = new URL(url, typeof location !== 'undefined' ? location.href : undefined);
  if (typeof location === 'undefined' || abs.origin === location.origin) return new Worker(abs, { type: 'module' });
  const shim = URL.createObjectURL(new Blob([`import ${JSON.stringify(abs.href)};`], { type: 'text/javascript' }));
  const w = new Worker(shim, { type: 'module' });
  setTimeout(() => URL.revokeObjectURL(shim), 30_000);
  return w;
}

export const defaultWorkerFactory: WorkerFactory = () => startWorker();

export function isMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
}

export function defaultConcurrency(): number {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  return Math.max(1, Math.min(cores - 1, isMobile() ? 2 : 4));
}

/** Megapixels of decoded source allowed in flight at once. */
export function defaultBudgetMP(): number {
  return isMobile() ? 50 : 150;
}

export interface PoolOptions {
  concurrency?: number;
  budgetMP?: number;
  /** Self-hosted copy of the encoder worker (its .wasm files must sit next to it). */
  workerUrl?: string;
  workerFactory?: WorkerFactory;
}

/**
 * Worker pool with a FIFO queue, per-job cancellation and a megapixel budget:
 * a job starts only if it fits in the remaining budget (or nothing else is running).
 */
export class Pool {
  private slots: Slot[] = [];
  private queue: Pending[] = [];
  private running = new Map<string, Running>();
  private size: number;
  private budget: number;
  private factory: WorkerFactory;

  constructor(opts: PoolOptions = {}) {
    // At least one worker: with none, every job would wait forever.
    this.size = Math.max(1, Math.floor(opts.concurrency ?? defaultConcurrency()) || 1);
    this.budget = opts.budgetMP ?? defaultBudgetMP();
    const url = opts.workerUrl;
    this.factory = opts.workerFactory ?? (url ? () => startWorker(url) : defaultWorkerFactory);
  }

  /** `cost` is the job's decoded size in megapixels (estimate). */
  run(job: JobRequest, cost = 12): Promise<JobResponse> {
    return new Promise((resolve) => {
      this.queue.push({ job, cost, resolve });
      this.pump();
    });
  }

  /** Drop a queued job or kill the worker running it. Resolves its promise with a cancellation failure. */
  cancel(id: string): void {
    const qi = this.queue.findIndex((p) => p.job.id === id);
    if (qi >= 0) {
      const [p] = this.queue.splice(qi, 1);
      p.resolve({ id, ok: false, error: 'cancelled' });
      return;
    }
    const r = this.running.get(id);
    if (r) {
      this.retire(r.slot);
      this.running.delete(id);
      r.resolve({ id, ok: false, error: 'cancelled' });
      this.pump();
    }
  }

  cancelAll(): void {
    for (const p of this.queue.splice(0)) p.resolve({ id: p.job.id, ok: false, error: 'cancelled' });
    for (const id of [...this.running.keys()]) this.cancel(id);
  }

  dispose(): void {
    this.cancelAll();
    for (const s of this.slots) s.worker.terminate();
    this.slots = [];
  }

  /**
   * Drop a worker. Its replacement is only started when a job needs it: replacing it right away would respawn
   * forever when the worker can't load, because each idle replacement fails with no job left to end the loop.
   */
  private retire(slot: Slot): void {
    slot.worker.terminate();
    this.slots = this.slots.filter((s) => s !== slot);
  }

  private fail(slot: Slot, error: string): void {
    const id = slot.jobId;
    this.retire(slot);
    if (id) {
      const r = this.running.get(id);
      this.running.delete(id);
      r?.resolve({ id, ok: false, error });
    }
    this.pump();
  }

  private wire(worker: Worker, slot: Slot): Worker {
    worker.onmessage = (e: MessageEvent<JobResponse | WorkerReady>) => {
      slot.started = true;
      const data = e.data;
      if ('ready' in data) {
        this.pump();
        return;
      }
      const r = this.running.get(data.id);
      slot.jobId = null;
      if (!data.ok && data.fatal) this.retire(slot);
      if (r) {
        this.running.delete(data.id);
        r.resolve(data);
      }
      this.pump();
    };
    worker.onerror = (e) => {
      e.preventDefault();
      this.fail(slot, slot.started ? OUT_OF_MEMORY : WORKER_START_FAILED);
    };
    worker.onmessageerror = () => this.fail(slot, 'Could not read the result from the image encoder.');
    return worker;
  }

  private inFlightCost(): number {
    let n = 0;
    for (const r of this.running.values()) n += r.cost;
    return n;
  }

  private pump(): void {
    while (this.queue.length) {
      const next = this.queue[0];
      if (this.running.size > 0 && this.inFlightCost() + next.cost > this.budget) return;
      let slot = this.slots.find((s) => s.jobId === null);
      // One start at a time: WebKit lets workers started together skip the service worker, which breaks offline use.
      if (!slot && this.slots.some((s) => !s.started)) return;
      if (!slot && this.slots.length < this.size) {
        slot = { worker: null as unknown as Worker, jobId: null, started: false };
        slot.worker = this.wire(this.factory(), slot);
        this.slots.push(slot);
      }
      if (!slot) return;
      this.queue.shift();
      slot.jobId = next.job.id;
      this.running.set(next.job.id, { slot, cost: next.cost, resolve: next.resolve });
      slot.worker.postMessage(next.job);
    }
  }
}
