/**
 * Lossless metadata stripping used by the "already optimal" fallback.
 * Returns null if the file can't be safely stripped (caller keeps the re-encoded output).
 */

/** JPEG: drop APP1 (EXIF/XMP), APP13 (IPTC) and COM. Refuses if EXIF orientation ≠ 1 (stripping would rotate the image). */
export function stripJpeg(buf: Uint8Array): Uint8Array | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 2)];
  let o = 2;
  while (o + 4 <= buf.length) {
    if (buf[o] !== 0xff) return null;
    const marker = buf[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    // SOS: the rest is entropy-coded data + EOI; keep it all.
    if (marker === 0xda) {
      keep.push(buf.subarray(o));
      break;
    }
    const len = (buf[o + 2] << 8) | buf[o + 3];
    const seg = buf.subarray(o, o + 2 + len);
    if (marker === 0xe1) {
      if (exifOrientation(seg) > 1) return null;
    } else if (marker !== 0xed && marker !== 0xfe) {
      keep.push(seg);
    }
    o += 2 + len;
  }
  return concat(keep);
}

/** Read EXIF orientation from an APP1 segment (marker included). 1 if absent. */
export function exifOrientation(seg: Uint8Array): number {
  // FF E1 len(2) "Exif\0\0" TIFF...
  if (seg.length < 18 || String.fromCharCode(...seg.subarray(4, 8)) !== 'Exif') return 1;
  return tiffOrientation(seg, 10);
}

/** Orientation tag of the TIFF block (EXIF payload) starting at `t`. 1 if absent or unreadable. */
function tiffOrientation(seg: Uint8Array, t: number): number {
  if (t + 8 > seg.length) return 1;
  const le = seg[t] === 0x49;
  const u16 = (o: number) => (le ? seg[t + o] | (seg[t + o + 1] << 8) : (seg[t + o] << 8) | seg[t + o + 1]);
  const u32 = (o: number) =>
    le
      ? (seg[t + o] | (seg[t + o + 1] << 8) | (seg[t + o + 2] << 16) | (seg[t + o + 3] << 24)) >>> 0
      : ((seg[t + o] << 24) | (seg[t + o + 1] << 16) | (seg[t + o + 2] << 8) | seg[t + o + 3]) >>> 0;
  const ifd = u32(4);
  if (t + ifd + 2 > seg.length) return 1;
  const n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (t + e + 12 > seg.length) break;
    if (u16(e) === 0x0112) return u16(e + 8);
  }
  return 1;
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

/** PNG: drop text, EXIF and time chunks. */
export function stripPng(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 8 || buf[0] !== 0x89) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 8)];
  let o = 8;
  while (o + 12 <= buf.length) {
    const len = ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
    const type = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7]);
    const end = o + 12 + len;
    if (end > buf.length) return null;
    if (!PNG_DROP.has(type)) keep.push(buf.subarray(o, end));
    o = end;
    if (type === 'IEND') break;
  }
  return concat(keep);
}

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** VP8X flag bits for the EXIF and XMP chunks. */
const VP8X_META = 0x08 | 0x04;

/**
 * WebP: drop the EXIF and XMP chunks and clear their VP8X flags (ICC profile kept, like PNG's iCCP).
 * Refuses if EXIF orientation ≠ 1, like JPEG.
 */
export function stripWebp(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 20 || ascii(buf, 0, 4) !== 'RIFF' || ascii(buf, 8, 4) !== 'WEBP') return null;
  const keep: Uint8Array[] = [];
  let o = 12;
  while (o + 8 <= buf.length) {
    const type = ascii(buf, o, 4);
    const len = u32le(buf, o + 4);
    if (o + 8 + len > buf.length) return null;
    // Chunks are padded to an even length; tolerate a missing pad byte on the last one.
    const end = Math.min(buf.length, o + 8 + len + (len & 1));
    if (type === 'EXIF') {
      const payload = buf.subarray(o + 8, o + 8 + len);
      if (tiffOrientation(payload, ascii(payload, 0, 4) === 'Exif' ? 6 : 0) > 1) return null;
    } else if (type === 'VP8X') {
      const chunk = buf.slice(o, end);
      chunk[8] &= ~VP8X_META;
      keep.push(chunk);
    } else if (type !== 'XMP ') {
      keep.push(buf.subarray(o, end));
    }
    o = end;
  }
  const body = concat(keep);
  const out = new Uint8Array(12 + body.length);
  out.set(buf.subarray(0, 12));
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(body, 12);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
