import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { createOptimizer, OptimizeError, probe, type Optimizer, type Probe } from './core';
import type { InputFormat } from './lib/detectFormat';
import type { Picked } from './lib/folderInput';
import { baseName, reserveName } from './lib/naming';
import { DEFAULT_PRESET_ID, getPreset, mergeSettings, type OutputFormat, type Settings } from './lib/presets';

export const MAX_FILES = 500;

export interface Variant {
  file: File;
  /** Output path relative to the picked root. */
  path: string;
  width: number;
  height: number;
}

export interface VariantSet {
  format: OutputFormat;
  /** Ascending by width; the last is `Result.blob`'s size. */
  variants: Variant[];
}

/** Responsive export: extra widths below the full-size output, optional JPEG fallback set. */
export interface SrcsetConfig {
  widths: number[];
  fallback: boolean;
}

export interface Result {
  /** The full-size output (the largest variant in srcset mode). */
  blob: File;
  url: string;
  /** Output path relative to the picked root (folders kept). */
  path: string;
  format: OutputFormat;
  width: number;
  height: number;
  inWidth: number;
  inHeight: number;
  quality?: number;
  ssim?: number;
  fallback: boolean;
  notes: string[];
  ms: number;
  /** Srcset mode only: chosen format first, then the fallback. */
  sets?: VariantSet[];
  /** Srcset mode only: `<img srcset>` / `<picture>` HTML for the given `sizes`. */
  html?: (sizes: string) => string;
}

/** Every file a result produces (all variants in srcset mode). */
export function resultFiles(r: Result): { path: string; blob: Blob }[] {
  return r.sets ? r.sets.flatMap((s) => s.variants.map((v) => ({ path: v.path, blob: v.file }))) : [{ path: r.path, blob: r.blob }];
}

export type Status = 'detecting' | 'queued' | 'processing' | 'done' | 'error' | 'rejected';

export interface Item {
  id: string;
  file: File;
  relativePath: string;
  /** Output name base, unique per folder among the items (see `reserveName`). */
  outName: string;
  status: Status;
  probe?: Probe;
  inputFormat?: InputFormat;
  /** Per-file fixed quality set from the compare view. */
  override?: number;
  error?: string;
  result?: Result;
}

type Action =
  | { type: 'add'; items: Item[] }
  | { type: 'patch'; id: string; patch: Partial<Item> }
  | { type: 'patchAll'; patch: (it: Item) => Partial<Item> | null }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

function revoke(it: Item | undefined, next?: Result) {
  if (it?.result && it.result !== next) URL.revokeObjectURL(it.result.url);
}

function reducer(state: Item[], a: Action): Item[] {
  switch (a.type) {
    case 'add':
      return [...state, ...a.items];
    case 'patch':
      return state.map((it) => {
        if (it.id !== a.id) return it;
        if ('result' in a.patch) revoke(it, a.patch.result);
        return { ...it, ...a.patch };
      });
    case 'patchAll':
      return state.map((it) => {
        const p = a.patch(it);
        return p ? { ...it, ...p } : it;
      });
    case 'remove':
      revoke(state.find((x) => x.id === a.id));
      return state.filter((x) => x.id !== a.id);
    case 'clear':
      for (const it of state) revoke(it);
      return [];
  }
}

const IMAGE_NAME = /\.(jpe?g|jfif|jpe|pjpe?g|pjp|png|webp|avif|heic|heif)$/i;

type Runnable = Pick<Item, 'id' | 'file' | 'relativePath' | 'outName' | 'probe' | 'override'>;

let seq = 0;

/**
 * @param fixed Settings an embedder pins (web component attributes, iframe URL parameters). They're applied on top of
 *   the initial preset and every preset the user picks later.
 */
export function useOptimizer(initialPresetId = DEFAULT_PRESET_ID, fixed?: Partial<Settings>) {
  const [items, dispatch] = useReducer(reducer, []);
  const [presetId, setPresetId] = useState(initialPresetId);
  const [pinned] = useState<Partial<Settings>>(() => fixed ?? {});
  const [settings, setSettingsState] = useState<Settings>(() => mergeSettings(getPreset(initialPresetId).settings, pinned));
  const [notice, setNotice] = useState<string | null>(null);
  const [srcset, setSrcset] = useState<SrcsetConfig | null>(null);

  const optimizer = useRef<Optimizer | null>(null);
  const settingsRef = useRef(settings);
  const srcsetRef = useRef(srcset);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  /** AbortController of each item's latest run; superseded runs are aborted and their results dropped. */
  const runs = useRef(new Map<string, AbortController>());

  const process = useCallback(async (it: Runnable) => {
    if (!it.probe) return;
    runs.current.get(it.id)?.abort();
    const ctl = new AbortController();
    runs.current.set(it.id, ctl);
    const base = settingsRef.current;
    const s: Settings = it.override === undefined ? base : { ...base, mode: 'fixed', quality: it.override };
    dispatch({ type: 'patch', id: it.id, patch: { status: 'processing', error: undefined } });
    try {
      optimizer.current ??= createOptimizer();
      const call = { signal: ctl.signal, probe: it.probe, name: it.outName };
      const cfg = srcsetRef.current;
      const set = cfg ? await optimizer.current.srcset(it.file, s, { ...call, widths: cfg.widths, fallback: cfg.fallback ? 'jpeg' : undefined }) : null;
      const r = set ? set.sets[0].variants[set.sets[0].variants.length - 1] : await optimizer.current.optimize(it.file, s, call);
      if (runs.current.get(it.id) !== ctl) return;
      const dir = it.relativePath.slice(0, it.relativePath.lastIndexOf('/') + 1);
      const result: Result = {
        blob: r.file,
        url: URL.createObjectURL(r.file),
        path: dir + r.file.name,
        format: r.format,
        width: r.width,
        height: r.height,
        inWidth: r.inWidth,
        inHeight: r.inHeight,
        quality: r.quality,
        ssim: r.ssim,
        fallback: r.fallback,
        notes: set ? [...r.notes, ...set.notes] : r.notes,
        ms: r.ms,
        ...(set && {
          sets: set.sets.map((x) => ({
            format: x.format,
            variants: x.variants.map((v) => ({ file: v.file, path: dir + v.file.name, width: v.width, height: v.height })),
          })),
          // Paths relative to the export root (ZIP / Save to folder), so files from a picked folder keep their subfolder.
          html: (sizes: string) => set.html({ sizes, base: dir.split('/').map(encodeURIComponent).join('/') }),
        }),
      };
      dispatch({ type: 'patch', id: it.id, patch: { status: 'done', result } });
    } catch (e) {
      if (runs.current.get(it.id) !== ctl) return;
      const err = e instanceof OptimizeError ? e : new OptimizeError('failed', String(e));
      dispatch({ type: 'patch', id: it.id, patch: { status: 'error', error: err.message } });
    }
  }, []);

  const addFiles = useCallback(
    async (picked: Picked[]) => {
      const room = Math.max(0, MAX_FILES - itemsRef.current.length);
      if (picked.length > room) {
        setNotice(`Only ${MAX_FILES} files per batch; ${picked.length - room} ignored.`);
        picked = picked.slice(0, room);
      }
      let skipped = 0;
      const fresh: Item[] = [];
      // Reserve output names now, so ZIP/folder export never has to rename a file behind the srcset snippet's back.
      const folder = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
      const taken = new Set(itemsRef.current.map((i) => (folder(i.relativePath) + baseName(i.outName)).toLowerCase()));
      for (const p of picked) {
        // Quietly skip non-images found while walking folders (.DS_Store, .txt…).
        if (p.relativePath.includes('/') && !IMAGE_NAME.test(p.file.name) && !p.file.type.startsWith('image/')) {
          skipped++;
          continue;
        }
        fresh.push({ id: `f${++seq}`, file: p.file, relativePath: p.relativePath, outName: reserveName(p.relativePath, taken), status: 'detecting' });
      }
      if (skipped) setNotice(`${skipped} non-image file${skipped > 1 ? 's' : ''} skipped.`);
      dispatch({ type: 'add', items: fresh });
      await Promise.all(
        fresh.map(async (it) => {
          try {
            const info = await probe(it.file);
            dispatch({ type: 'patch', id: it.id, patch: { status: 'queued', probe: info, inputFormat: info.format } });
            await process({ ...it, probe: info });
          } catch (e) {
            dispatch({ type: 'patch', id: it.id, patch: { status: 'rejected', error: e instanceof Error ? e.message : String(e) } });
          }
        }),
      );
    },
    [process],
  );

  // Re-run every processable file when global settings or the srcset config change (debounced). Per-file overrides are cleared.
  const firstRun = useRef(true);
  useEffect(() => {
    settingsRef.current = settings;
    srcsetRef.current = srcset;
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => {
      dispatch({ type: 'patchAll', patch: (it) => (it.override !== undefined ? { override: undefined } : null) });
      for (const it of itemsRef.current) if (it.probe && it.status !== 'rejected') process({ ...it, override: undefined });
    }, 350);
    return () => clearTimeout(t);
  }, [settings, srcset, process]);

  useEffect(() => () => optimizer.current?.dispose(), []);

  const selectPreset = useCallback((id: string) => {
    setPresetId(id);
    setSettingsState(mergeSettings(getPreset(id).settings, pinned));
  }, [pinned]);

  /** Editing any field turns the selection into Custom, keeping the edited values. */
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setPresetId('custom');
    setSettingsState((s) => mergeSettings(s, patch));
  }, []);

  const setOverride = useCallback(
    (id: string, quality: number | undefined) => {
      const it = itemsRef.current.find((x) => x.id === id);
      if (!it) return;
      dispatch({ type: 'patch', id, patch: { override: quality } });
      process({ ...it, override: quality });
    },
    [process],
  );

  const retry = useCallback(
    (id: string) => {
      const it = itemsRef.current.find((x) => x.id === id);
      if (it?.probe) process(it);
    },
    [process],
  );

  const cancelAll = useCallback(() => {
    for (const it of itemsRef.current) {
      if (it.status === 'queued' || it.status === 'processing') {
        runs.current.get(it.id)?.abort();
        runs.current.delete(it.id);
        dispatch({ type: 'patch', id: it.id, patch: { status: 'error', error: 'Cancelled.' } });
      }
    }
  }, []);

  const remove = useCallback((id: string) => {
    runs.current.get(id)?.abort();
    runs.current.delete(id);
    dispatch({ type: 'remove', id });
  }, []);

  const clear = useCallback(() => {
    for (const c of runs.current.values()) c.abort();
    runs.current.clear();
    dispatch({ type: 'clear' });
    setNotice(null);
  }, []);

  /** Resized, unencoded original for the compare view. Caller closes the bitmap. */
  const reference = useCallback((it: Item) => {
    optimizer.current ??= createOptimizer();
    return optimizer.current.reference(it.file, settingsRef.current, { probe: it.probe });
  }, []);

  return {
    items, presetId, settings, notice, setNotice, srcset, setSrcset,
    addFiles, selectPreset, updateSettings, setOverride, retry, cancelAll, remove, clear, reference,
  };
}

export type OptimizerStore = ReturnType<typeof useOptimizer>;
