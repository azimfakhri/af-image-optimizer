import { uniquePath } from './naming';

interface DirHandle {
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>;
}

type PickerWindow = Window & { showDirectoryPicker?: (o?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<DirHandle> };

export function canSaveToFolder(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

/** Whether the folder already has this file. Looks without creating anything. */
async function exists(root: DirHandle, parts: string[], name: string): Promise<boolean> {
  try {
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError' || (e as DOMException).name === 'TypeMismatchError') return false;
    throw e;
  }
}

/**
 * Write files into a user-chosen folder, recreating sub-folders (Chromium only).
 * Existing files (which may be the originals) are only replaced if `confirmReplace` agrees.
 * Returns the number written, or null if the user cancelled the picker or declined to replace.
 */
export async function saveToFolder(
  files: { path: string; blob: Blob }[],
  onProgress?: (done: number) => void,
  confirmReplace: (paths: string[]) => boolean = () => false,
): Promise<number | null> {
  let root: DirHandle;
  try {
    root = await (window as PickerWindow).showDirectoryPicker!({ mode: 'readwrite', id: 'optimized' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
  const taken = new Set<string>();
  const planned = files.map((f) => {
    const parts = uniquePath(f.path, taken)
      .split('/')
      .filter((p) => p && p !== '.' && p !== '..');
    return { blob: f.blob, parts, name: parts.pop()! };
  });
  const existing: string[] = [];
  for (const p of planned) if (await exists(root, p.parts, p.name)) existing.push([...p.parts, p.name].join('/'));
  if (existing.length && !confirmReplace(existing)) return null;

  const dirs = new Map<string, DirHandle>([['', root]]);
  let done = 0;
  for (const { blob, parts, name } of planned) {
    let dirKey = '';
    let dir = root;
    for (const part of parts) {
      dirKey += part + '/';
      let next = dirs.get(dirKey);
      if (!next) {
        next = await dir.getDirectoryHandle(part, { create: true });
        dirs.set(dirKey, next);
      }
      dir = next;
    }
    const handle = await dir.getFileHandle(name, { create: true });
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    // Not `onProgress?.(++done)`: without a callback, the arguments aren't evaluated and nothing is counted.
    done++;
    onProgress?.(done);
  }
  return done;
}
