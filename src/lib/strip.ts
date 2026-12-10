/**
 * Lossless metadata stripping used by the "already optimal" fallback. Every format uses an allowlist: only what's
 * needed to display the image correctly is kept, so unknown metadata (C2PA, motion photos, MPF images…) can't get through.
 * Returns null if the file can't be safely stripped (caller keeps the re-encoded output).
 */

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Length of a JFIF APP0 segment without a thumbnail (marker included). */
const JFIF_LENGTH = 18;

/** The bytes to keep of an APPn/COM segment (marker included): JFIF without its thumbnail, ICC profile, Adobe colour transform. */
function keptJpegSegment(marker: number, seg: Uint8Array): Uint8Array | null {
  if (marker === 0xe0 && seg.length >= JFIF_LENGTH && ascii(seg, 4, 5) === 'JFIF\0') {
    const jfif = seg.slice(0, JFIF_LENGTH);
    jfif[2] = 0;
    jfif[3] = JFIF_LENGTH - 2;
    jfif[16] = jfif[17] = 0;
    return jfif;
  }
  if (marker === 0xe2 && ascii(seg, 4, 12) === 'ICC_PROFILE\0') return seg;
  if (marker === 0xee && ascii(seg, 4, 5) === 'Adobe') return seg;
  return null;
}

/** Offset of the next marker after entropy-coded data at `o` (FF 00 is a stuffed byte, FF D0–D7 are restarts). -1 if none. */
function nextMarker(buf: Uint8Array, o: number): number {
  for (let i = o; i + 1 < buf.length; i++) {
    if (buf[i] !== 0xff) continue;
    const m = buf[i + 1];
    if (m !== 0 && (m < 0xd0 || m > 0xd7)) return i;
  }
  return -1;
}

/**
 * JPEG: keep only the allowlisted APPn segments and the image data, through every scan of a progressive file, and cut
 * everything after EOI (motion photos and MPF images live there). Refuses if EXIF orientation ≠ 1 (stripping would
 * rotate the image) and if the structure can't be followed (including no EOI: the end of the image is then unknown).
 */
export function stripJpeg(buf: Uint8Array): Uint8Array | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 2)];
  let scanned = false;
  let o = 2;
  while (o + 2 <= buf.length) {
    if (buf[o] !== 0xff) return null;
    const marker = buf[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd9) {
      if (!scanned) return null;
      keep.push(buf.subarray(o, o + 2));
      return concat(keep);
    }
    // Markers without a length have no place outside entropy-coded data.
    if (marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd8) || o + 4 > buf.length) return null;
    const len = (buf[o + 2] << 8) | buf[o + 3];
    const end = o + 2 + len;
    if (len < 2 || end > buf.length) return null;
    const seg = buf.subarray(o, end);
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      if (marker === 0xe1 && exifOrientation(seg) > 1) return null;
      const kept = keptJpegSegment(marker, seg);
      if (kept) keep.push(kept);
      o = end;
    } else if (marker === 0xda) {
      const next = nextMarker(buf, end);
      if (next < 0) return null;
      keep.push(buf.subarray(o, next));
      scanned = true;
      o = next;
    } else {
      keep.push(seg);
      o = end;
    }
  }
  return null;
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

/** Orientation of an EXIF payload, with or without the "Exif\\0\\0" prefix. 1 if absent or unreadable. */
const payloadOrientation = (p: Uint8Array) => tiffOrientation(p, ascii(p, 0, 4) === 'Exif' ? 6 : 0);

/** Image data, colour and animation chunks. */
const PNG_KEEP = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP', 'mDCV', 'cLLI', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT',
]);

/**
 * PNG: keep only the allowlisted chunks and cut everything after IEND. Refuses an unknown critical chunk (the image may
 * need it), EXIF orientation ≠ 1, and a file without IEND.
 */
export function stripPng(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 8 || buf[0] !== 0x89) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 8)];
  let o = 8;
  while (o + 12 <= buf.length) {
    const len = ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
    const type = ascii(buf, o + 4, 4);
    const end = o + 12 + len;
    if (end > buf.length) return null;
    if (PNG_KEEP.has(type)) keep.push(buf.subarray(o, end));
    else if ((buf[o + 4] & 0x20) === 0) return null;
    else if (type === 'eXIf' && payloadOrientation(buf.subarray(o + 8, o + 8 + len)) > 1) return null;
    if (type === 'IEND') return concat(keep);
    o = end;
  }
  return null;
}

/** VP8X flag bits for the EXIF and XMP chunks. */
const VP8X_META = 0x08 | 0x04;

/** Image data, colour and animation chunks. */
const WEBP_KEEP = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);
const WEBP_IMAGE = new Set(['VP8 ', 'VP8L', 'ANMF']);

/**
 * WebP: keep only the allowlisted chunks, clear the VP8X EXIF and XMP flags, and cut everything after the RIFF size.
 * Refuses if EXIF orientation ≠ 1 (like JPEG), a truncated file, and one with no image data.
 */
export function stripWebp(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 20 || ascii(buf, 0, 4) !== 'RIFF' || ascii(buf, 8, 4) !== 'WEBP') return null;
  const limit = 8 + u32le(buf, 4);
  if (limit > buf.length) return null;
  const keep: Uint8Array[] = [];
  let hasImage = false;
  let o = 12;
  while (o + 8 <= limit) {
    const type = ascii(buf, o, 4);
    const len = u32le(buf, o + 4);
    if (o + 8 + len > limit) return null;
    // Chunks are padded to an even length; tolerate a missing pad byte on the last one.
    const end = Math.min(limit, o + 8 + len + (len & 1));
    if (type === 'EXIF') {
      if (payloadOrientation(buf.subarray(o + 8, o + 8 + len)) > 1) return null;
    } else if (type === 'VP8X') {
      const chunk = buf.slice(o, end);
      chunk[8] &= ~VP8X_META;
      keep.push(chunk);
    } else if (WEBP_KEEP.has(type)) {
      hasImage ||= WEBP_IMAGE.has(type);
      keep.push(buf.subarray(o, end));
    }
    o = end;
  }
  if (!hasImage) return null;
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
