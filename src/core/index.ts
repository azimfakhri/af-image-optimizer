/**
 * Framework-free API. Used by the app, the npm library, the web component and the input enhancer.
 *
 *   import { optimize } from 'af-image-optimizer';
 *   const r = await optimize(file, { preset: 'og' });
 *   upload(r.file);
 */
import { detectFormat, type InputFormat } from '../lib/detectFormat';
import { PROBE_BYTES, readDimensions, readOrientation } from '../lib/dimensions';
import { formatAspect, parseAspect, type AspectInput, type CropPosition } from '../lib/geometry';
import { outputName } from '../lib/naming';
import { Pool, type PoolOptions } from '../lib/pipeline';
import { getPreset, mergeSettings, PRESETS, type OutputFormat, type Preset, type Settings } from '../lib/presets';
import { SRCSET_WIDTHS, srcsetHtml, variantSettings, variantWidths, type SnippetOptions, type SrcsetSource } from '../lib/srcset';
import { EXT, MIME } from '../workers/protocol';

export { PRESETS, getPreset, detectFormat, parseAspect, formatAspect, SRCSET_WIDTHS };
export type { InputFormat, OutputFormat, Preset, Settings, PoolOptions, AspectInput, CropPosition, SnippetOptions };

export const MAX_FILE_BYTES = 100 * 1024 * 1024;
/** Hard cap on decoded source size (megapixels). */
export const MAX_SOURCE_MP = 200;

export interface OptimizeOptions extends Omit<Partial<Settings>, 'minAspect' | 'maxAspect'> {
  /** Preset id to start from (default: 'content'). Other fields override it. */
  preset?: string;
  /** Crop images narrower/taller than this width/height ratio: `4 / 3` or `'4:3'`. Wider images are untouched. */
  minAspect?: AspectInput;
  /** Crop images wider than this width/height ratio: `16 / 9` or `'16:9'`. */
  maxAspect?: AspectInput;
}

export interface OptimizeResult {
  /** Optimised file with its new name (e.g. photo.jfif → photo.webp). */
  file: File;
  format: OutputFormat;
  inputFormat: InputFormat;
  originalSize: number;
  width: number;
  height: number;
  inWidth: number;
  inHeight: number;
  quality?: number;
  ssim?: number;
  /** True if the original (metadata stripped) was kept because re-encoding didn't help. */
  fallback: boolean;
  notes: string[];
  ms: number;
}

export type ErrorCode = 'unsupported' | 'too-large' | 'decode' | 'memory' | 'cancelled' | 'failed';

export class OptimizeError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'OptimizeError';
    this.code = code;
  }
}

export interface Probe {
  format: InputFormat;
  /** Stored dimensions from the header, if readable (not rotation-corrected). */
  width?: number;
  height?: number;
  /** EXIF orientation (1–8; JPEG only). 5–8 mean the photo displays rotated 90°. */
  orientation?: number;
  /** Dimensions as displayed, after EXIF rotation. Use these to tell portrait from landscape. */
  displayWidth?: number;
  displayHeight?: number;
}

/** Sniff the format (magic bytes) and header dimensions. Throws OptimizeError('unsupported' | 'too-large'). */
export async function probe(file: Blob): Promise<Probe> {
  if (file.size > MAX_FILE_BYTES) throw new OptimizeError('too-large', 'Larger than 100 MB.');
  const head = new Uint8Array(await file.slice(0, PROBE_BYTES).arrayBuffer());
  const d = detectFormat(head);
  if (!d.ok) throw new OptimizeError('unsupported', d.reason);
  const dims = readDimensions(head, d.format);
  if (dims && (dims.width * dims.height) / 1e6 > MAX_SOURCE_MP)
    throw new OptimizeError('too-large', `Larger than ${MAX_SOURCE_MP} megapixels.`);
  if (!dims) return { format: d.format };
  const orientation = d.format === 'jpeg' ? readOrientation(head) : undefined;
  const swap = orientation !== undefined && orientation >= 5;
  return {
    format: d.format,
    ...dims,
    ...(orientation !== undefined && { orientation }),
    displayWidth: swap ? dims.height : dims.width,
    displayHeight: swap ? dims.width : dims.height,
  };
}

/** Fields where an explicit `undefined` means "off/unbounded" instead of "use the preset's value". */
const CLEARABLE = new Set(['maxWidth', 'maxHeight', 'minAspect', 'maxAspect']);

export function resolveSettings(opts: OptimizeOptions = {}): Settings {
  const { preset, minAspect, maxAspect, ...rest } = opts;
  const overrides: Partial<Settings> = { ...rest };
  if ('minAspect' in opts) overrides.minAspect = minAspect === undefined ? undefined : parseAspect(minAspect);
  if ('maxAspect' in opts) overrides.maxAspect = maxAspect === undefined ? undefined : parseAspect(maxAspect);
  const defined = Object.fromEntries(Object.entries(overrides).filter(([k, v]) => v !== undefined || CLEARABLE.has(k)));
  const s: Settings = mergeSettings(getPreset(preset ?? 'content').settings, defined);
  if (s.minAspect && s.maxAspect && s.minAspect > s.maxAspect)
    throw new TypeError(`minAspect (${s.minAspect}) is larger than maxAspect (${s.maxAspect}).`);
  return s;
}

export interface CallOptions {
  signal?: AbortSignal;
  /** Output name base; defaults to the File's name. */
  name?: string;
  /** Skip probing when the caller already did it. */
  probe?: Probe;
}

export interface SrcsetCallOptions extends CallOptions {
  /** Widths below the full-size output to also export. Default 600, 1200, 1800, 2400. */
  widths?: readonly number[];
  /** Also export every width as JPEG (PNG for flat transparent images) for a `<picture>` fallback. Skipped when it would be the output's format anyway. */
  fallback?: 'jpeg';
}

export interface SrcsetSet {
  format: OutputFormat;
  /**
   * Ascending by width; the last is the full-size output. All in `format`. Widths not smaller in bytes than a
   * wider one are left out. Files are named `photo-600w.webp`, …
   */
  variants: OptimizeResult[];
}

export interface SrcsetResult {
  /** The chosen format first, then the fallback (if any). */
  sets: SrcsetSet[];
  /** Widths or sets that were left out, and why. A failed width or fallback doesn't fail the whole call. */
  notes: string[];
  /** `<img srcset>`, or `<picture>` when there's a fallback. */
  html(options?: SnippetOptions): string;
}

export interface Optimizer {
  optimize(file: Blob, options?: OptimizeOptions, call?: CallOptions): Promise<OptimizeResult>;
  /**
   * Responsive variants: the full-size output (as `options` would produce it) plus each smaller width,
   * one pool job per width, and the HTML to use them.
   */
  srcset(file: Blob, options?: OptimizeOptions, call?: SrcsetCallOptions): Promise<SrcsetResult>;
  /** The resized, unencoded crop (what the optimised file is compared against). Caller must close() it. */
  reference(file: Blob, options?: OptimizeOptions, call?: CallOptions): Promise<ImageBitmap>;
  optimizeAll(
    files: Blob[],
    options?: OptimizeOptions,
    onEach?: (index: number, result: OptimizeResult | OptimizeError) => void,
    call?: Omit<CallOptions, 'name' | 'probe'>,
  ): Promise<(OptimizeResult | OptimizeError)[]>;
  dispose(): void;
}

let seq = 0;

function toError(msg: string): OptimizeError {
  if (msg === 'cancelled') return new OptimizeError('cancelled', 'Cancelled.');
  if (/out of memory/i.test(msg)) return new OptimizeError('memory', msg);
  if (/decode/i.test(msg)) return new OptimizeError('decode', msg);
  return new OptimizeError('failed', msg);
}

export function createOptimizer(poolOptions: PoolOptions = {}): Optimizer {
  let pool: Pool | null = null;
  const getPool = () => (pool ??= new Pool(poolOptions));

  async function submit(kind: 'encode' | 'reference', file: Blob, options: OptimizeOptions | undefined, call: CallOptions = {}) {
    if (call.signal?.aborted) throw new OptimizeError('cancelled', 'Cancelled.');
    const info = call.probe ?? (await probe(file));
    const settings = resolveSettings(options);
    const id = `j${++seq}`;
    const cost = info.width && info.height ? (info.width * info.height) / 1e6 : Math.max(4, file.size / 250_000);
    const onAbort = () => pool?.cancel(id);
    call.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await getPool().run({ id, kind, file, inputFormat: info.format, settings }, cost);
      if (!res.ok) throw toError(res.error);
      return { res, info, settings };
    } finally {
      call.signal?.removeEventListener('abort', onAbort);
    }
  }

  const api: Optimizer = {
    async optimize(file, options, call = {}) {
      const { res, info, settings } = await submit('encode', file, options, call);
      if (res.kind !== 'encode') throw new OptimizeError('failed', 'Unexpected worker response.');
      const base = call.name ?? (file instanceof File ? file.name : 'image');
      const out = new File([res.buffer], outputName(base, EXT[res.format], settings.suffix), { type: MIME[res.format] });
      return {
        file: out,
        format: res.format,
        inputFormat: info.format,
        originalSize: file.size,
        width: res.width,
        height: res.height,
        inWidth: res.inWidth,
        inHeight: res.inHeight,
        quality: res.quality,
        ssim: res.ssim,
        fallback: res.fallback,
        notes: res.notes,
        ms: res.ms,
      };
    },
    async srcset(file, options, call = {}) {
      const { widths = SRCSET_WIDTHS, fallback, ...rest } = call;
      const info = rest.probe ?? (await probe(file));
      const base = resolveSettings(options);
      const name = rest.name ?? (file instanceof File ? file.name : 'image');
      const c: CallOptions = { ...rest, probe: info, name };
      // Name by the actual width: target mode may downscale further (encodeSet drops the duplicates).
      const named = (rs: OptimizeResult[]): OptimizeResult[] =>
        rs.map((r) => ({
          ...r,
          file: new File([r.file], outputName(name, EXT[r.format], `${base.suffix}-${r.width}w`), { type: MIME[r.format] }),
        }));

      const notes: string[] = [];
      const label = (f: OutputFormat) => f.toUpperCase();
      /** A cancel aborts the whole srcset; any other failure only drops that width or set (with a note). */
      const tolerate = <T,>(e: unknown, what: string, value: T): T => {
        if (e instanceof OptimizeError && e.code === 'cancelled') throw e;
        notes.push(`${what} skipped: ${e instanceof Error ? e.message : String(e)}`);
        return value;
      };

      /**
       * The smaller widths of a set whose full-size encode is `top`. Every width is pinned to `top`'s format:
       * chosen per width, a downscaled flat graphic gains blended edge colours and would switch from palette PNG
       * to WebP mid-set. Widths that aren't smaller in bytes than a larger one are dropped (no use to a browser).
       */
      const encodeSet = async (s: Settings, top: OptimizeResult): Promise<SrcsetSet> => {
        const pinned: Settings = { ...s, format: top.format };
        const ws = variantWidths(top.width, widths).slice(0, -1);
        const smaller = await Promise.all(
          ws.map((w) => api.optimize(file, variantSettings(pinned, top, w), c).catch((e) => tolerate(e, `${label(top.format)} ${w}w`, null))),
        );
        const all = [...smaller.filter((r): r is OptimizeResult => r !== null), top].sort((a, b) => a.width - b.width || (a === top ? 1 : -1));
        const unique = all.filter((r, i) => all.findLastIndex((x) => x.width === r.width) === i);
        const kept: OptimizeResult[] = [];
        const pruned: number[] = [];
        for (let i = unique.length - 1; i >= 0; i--) {
          const r = unique[i];
          if (kept.length && r.file.size >= kept[0].file.size) pruned.push(r.width);
          else kept.unshift(r);
        }
        if (pruned.length)
          notes.push(`${label(top.format)} ${pruned.reverse().map((w) => `${w}w`).join(', ')} skipped: not smaller than a wider variant.`);
        return { format: top.format, variants: named(kept) };
      };

      const full = await api.optimize(file, base, c);
      const fbSettings = mergeSettings(base, { format: 'jpeg' });
      const [primary, backup] = await Promise.all([
        encodeSet(base, full),
        fallback === 'jpeg' && full.format !== 'jpeg'
          ? api.optimize(file, variantSettings(fbSettings, full, full.width), c).then(
              // A transparent photo asked for as JPEG comes back as WebP (or PNG): only a different format is a fallback.
              (top) => (top.format === full.format ? null : encodeSet(fbSettings, top)),
              (e) => tolerate(e, 'Fallback', null),
            )
          : null,
      ]);
      const sets: SrcsetSet[] = backup ? [primary, backup] : [primary];
      const sources: SrcsetSource[] = sets.map((s) => ({
        mime: MIME[s.format],
        candidates: s.variants.map((v) => ({ name: v.file.name, width: v.width, height: v.height })),
      }));
      return { sets, notes, html: (o) => srcsetHtml(sources, o) };
    },
    async reference(file, options, call = {}) {
      const { res } = await submit('reference', file, options, call);
      if (res.kind !== 'reference') throw new OptimizeError('failed', 'Unexpected worker response.');
      return res.bitmap;
    },
    async optimizeAll(files, options, onEach, call = {}) {
      return Promise.all(
        files.map((f, i) =>
          api.optimize(f, options, call).then(
            (r) => (onEach?.(i, r), r),
            (e: unknown) => {
              const err = e instanceof OptimizeError ? e : new OptimizeError('failed', String(e));
              onEach?.(i, err);
              return err;
            },
          ),
        ),
      );
    },
    dispose() {
      pool?.dispose();
      pool = null;
    },
  };
  return api;
}

let shared: Optimizer | null = null;

/** Optimise one image with a shared default optimizer. */
export function optimize(file: Blob, options?: OptimizeOptions, call?: CallOptions): Promise<OptimizeResult> {
  return (shared ??= createOptimizer()).optimize(file, options, call);
}
