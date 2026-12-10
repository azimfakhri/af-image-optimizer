# Third-party notices

Image Optimizer's own code is MIT (see [LICENSE](LICENSE)). The site and the npm package bundle these components. Their full licence texts are in [licenses/THIRD_PARTY_LICENSES.txt](licenses/THIRD_PARTY_LICENSES.txt), and libheif's in [licenses/libheif-LICENSE.txt](licenses/libheif-LICENSE.txt):

| Component | Used for | License |
|---|---|---|
| [jSquash](https://github.com/jamsinclair/jSquash) (`@jsquash/jpeg`, `webp`, `avif`, `oxipng`, `resize`), wrapping MozJPEG, libwebp, libavif + libaom, oxipng and a Lanczos3 resizer | Encoding, resizing | Apache-2.0 (wrapped codecs: BSD-style / IJG / MIT) |
| [libavif](https://github.com/AOMediaCodec/libavif) 1.0.1, with [libaom](https://aomedia.googlesource.com/aom/) 3.7.0 and libsharpyuv (from libwebp), compiled to WebAssembly in `@jsquash/avif` | AVIF encoding (separate chunk, loaded only when AVIF is chosen) | libavif: BSD-2-Clause. libaom: BSD-2-Clause plus the [Alliance for Open Media Patent License 1.0](https://aomedia.org/license/patent-license/) ([LICENSE](https://aomedia.googlesource.com/aom/+/refs/tags/v3.7.0/LICENSE), [PATENTS](https://aomedia.googlesource.com/aom/+/refs/tags/v3.7.0/PATENTS)). libsharpyuv: BSD-3-Clause |
| [fflate](https://github.com/101arrowz/fflate) | ZIP | MIT |
| [React](https://react.dev), including scheduler | UI, web component | MIT |
| [wasm-feature-detect](https://github.com/GoogleChromeLabs/wasm-feature-detect) | Picking the right codec build | Apache-2.0 |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7: [libheif](https://github.com/strukturag/libheif) + [libde265](https://github.com/strukturag/libde265) compiled to WebAssembly | HEIC/HEIF decoding in browsers without native support | **LGPL-3.0** |

## libheif (LGPL-3.0)

- **Separate file, unmodified.** libheif ships as its own file, `assets/libheif-bundle-*.mjs` (on the site and in the npm package's `dist-lib/assets/`). It's the upstream `libheif-js/libheif-wasm/libheif-bundle.mjs` as published, byte for byte (CI checks this; packages up to 0.4.0 shipped a re-minified copy of its JavaScript around the same WebAssembly), and it's loaded with a dynamic `import()` only when a HEIC file needs decoding and the browser can't do it natively (Chrome, Firefox; Safari decodes HEIC itself).
- **Source:** https://github.com/catdad-experiments/libheif-js (build scripts), https://github.com/strukturag/libheif and https://github.com/strukturag/libde265.
- **Replacing it:** you may swap that file for your own build of libheif-js. It must default-export a factory returning an object with `HeifDecoder` (the libheif-js API). Keep the file name, or update the URL in `assets/heic-*.js`.
- **License text:** full LGPL-3.0 and GPL-3.0 texts in [licenses/libheif-LICENSE.txt](licenses/libheif-LICENSE.txt).

AV1 (AVIF) is royalty-free: libaom's PATENTS file grants a patent licence from AOMedia's members, which ends for anyone who sues over AV1 patents.

HEIC images are HEVC (H.265)-compressed. HEVC is covered by patents held by patent pools; software copyright licences don't grant patent rights.
