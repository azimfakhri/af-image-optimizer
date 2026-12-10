import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

/**
 * Ships libheif (LGPL) as the upstream file, byte for byte. Importing it would re-minify it, and `?url` inlines it as a
 * data: URL in library mode, so it's emitted next to the worker's chunks and `src/workers/heic.ts` loads it by name.
 */
export function libheifFile(): Plugin {
  const source = readFileSync(createRequire(import.meta.url).resolve('libheif-js/libheif-wasm/libheif-bundle.mjs'));
  const file = `libheif-bundle-${createHash('sha256').update(source).digest('hex').slice(0, 8)}.mjs`;
  return {
    name: 'libheif-file',
    config: () => ({ define: { __LIBHEIF_FILE__: JSON.stringify(`./${file}`) } }),
    // The dev server has no assets folder: the URL resolves next to heic.ts.
    configureServer(server) {
      server.middlewares.use(`/src/workers/${file}`, (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(source);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: `assets/${file}`, source });
    },
  };
}
