/**
 * HEIC/HEIF decoding for browsers without native support (Chrome, Firefox).
 * libheif (LGPL-3.0) is emitted as a plain file (vite.libheif.ts), not bundled, so the build ships the upstream file
 * byte for byte (scripts/check-libheif.mjs verifies it). It's a separate, replaceable file that is only downloaded
 * when someone actually drops a HEIC. See THIRD_PARTY_NOTICES.md.
 */

/** Relative URL of the libheif file, set by vite.libheif.ts. */
declare const __LIBHEIF_FILE__: string;
const LIBHEIF_FILE = __LIBHEIF_FILE__;

interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: ImageData, cb: (result: ImageData | null) => void): void;
  free(): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
}

let lib: Promise<Libheif> | null = null;

function load(): Promise<Libheif> {
  lib ??= (import(/* @vite-ignore */ new URL(LIBHEIF_FILE, import.meta.url).href) as Promise<{ default: () => Libheif | Promise<Libheif> }>).then((m) => m.default());
  lib.catch(() => (lib = null));
  return lib;
}

/** Decodes the primary image to RGBA. libheif applies the HEIF rotation/mirror transforms itself. */
export async function decodeHeic(file: Blob): Promise<ImageData> {
  const libheif = await load();
  const images = new libheif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
  if (!images.length) throw new Error("Couldn't decode this HEIC file.");
  try {
    const img = images.find((i) => i.is_primary()) ?? images[0];
    const out = new ImageData(img.get_width(), img.get_height());
    await new Promise<void>((resolve, reject) =>
      img.display(out, (r) => (r ? resolve() : reject(new Error("Couldn't decode this HEIC file.")))),
    );
    return out;
  } finally {
    for (const i of images) i.free();
  }
}
