import type { InputFormat } from '../lib/detectFormat';
import type { OutputFormat, Settings } from '../lib/presets';

export interface JobRequest {
  id: string;
  /**
   * 'encode' (default) optimises; 'reference' returns the resized, unencoded crop as an ImageBitmap for comparison;
   * 'resize' decodes once and returns the full-size output's pixels plus those of each width in `widths` below it.
   */
  kind?: 'encode' | 'reference' | 'resize';
  widths?: number[];
  /** 'encode' only: pixels from a 'resize' job, used instead of decoding `file`. */
  source?: ResizedSource;
  file: Blob;
  inputFormat: InputFormat;
  settings: Settings;
}

/** One decoded, cropped and resized output, not yet encoded. */
export interface Resized {
  img: ImageData;
  notes: string[];
}

export interface ResizedSource extends Resized {
  /** Dimensions of the decoded original. */
  inWidth: number;
  inHeight: number;
  /** Shrink to this size first: a fallback must match a full-size output that target mode made smaller. */
  size?: { width: number; height: number };
  /** No other job needs these pixels, so they can be moved to the worker instead of copied. */
  last?: boolean;
}

export interface JobSuccess {
  id: string;
  ok: true;
  kind: 'encode';
  buffer: ArrayBuffer;
  format: OutputFormat;
  inWidth: number;
  inHeight: number;
  width: number;
  height: number;
  quality?: number;
  ssim?: number;
  /** The original (metadata-stripped) file was returned because re-encoding didn't help. */
  fallback: boolean;
  notes: string[];
  ms: number;
}

export interface ReferenceSuccess {
  id: string;
  ok: true;
  kind: 'reference';
  bitmap: ImageBitmap;
}

export interface ResizeSuccess {
  id: string;
  ok: true;
  kind: 'resize';
  inWidth: number;
  inHeight: number;
  /** Ascending by width; the last is the full-size output. */
  sizes: Resized[];
  /** Of the full-size output, for `chooseFormat`. */
  alpha: boolean;
  fewColors: boolean;
  ms: number;
}

export interface JobFailure {
  id: string;
  ok: false;
  error: string;
  /** The worker can't be trusted with another job (its WASM memory may be corrupt): the pool replaces it. */
  fatal?: boolean;
}

export type JobResponse = JobSuccess | ReferenceSuccess | ResizeSuccess | JobFailure;

/** Sent once when the worker's script has loaded, so the pool can tell a failed start from a crash during a job. */
export interface WorkerReady {
  ready: true;
}

/** Hard cap on decoded source size (megapixels). */
export const MAX_SOURCE_MP = 200;
export const TOO_MANY_MEGAPIXELS = `Larger than ${MAX_SOURCE_MP} megapixels.`;
export const OUT_OF_MEMORY = 'The image is too large for this device (out of memory).';
export const WORKER_START_FAILED = "Couldn't load the image encoder. Check your connection, reload the page and try again.";
export const CODEC_LOAD_FAILED = "Couldn't download the encoder for this format. Check your connection and try again.";

/** The failure to report for an error caught in the worker. */
export function workerFailure(err: unknown): Pick<JobFailure, 'error' | 'fatal'> {
  const msg = err instanceof Error ? err.message : String(err);
  // Lazy codec chunks and WASM. Checked first: Emscripten reports a failed WASM fetch as a RuntimeError, not a crash.
  // Fatal because jSquash and the module map keep the failed load, so only a new worker can succeed on retry.
  if (/failed to fetch|networkerror|load failed|imported module|importing a module|fetching of the wasm/i.test(msg)) return { error: CODEC_LOAD_FAILED, fatal: true };
  // A WASM trap leaves the module unusable, and these modules are cached for the worker's lifetime.
  if (err instanceof WebAssembly.RuntimeError) return { error: 'The encoder crashed on this image, probably out of memory.', fatal: true };
  if (/out of memory/i.test(msg)) return { error: OUT_OF_MEMORY, fatal: true };
  return { error: /decode|source image|InvalidState/i.test(msg) ? 'Could not decode this image (corrupt or unsupported).' : msg };
}

export const MIME: Record<OutputFormat, string> = { jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png', avif: 'image/avif' };
export const EXT: Record<OutputFormat, string> = { jpeg: 'jpg', webp: 'webp', png: 'png', avif: 'avif' };
