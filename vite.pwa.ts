import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { precacheList } from './src/lib/precache.ts';

/**
 * Writes `sw.js` from `src/workers/service-worker.js` once the build is on disk, because the file list has to include
 * what isn't in the main bundle: worker chunks, their WASM, and libheif (emitted by `vite.libheif.ts`).
 * The version hashes file contents, the headers and the template, so any change reaches installed copies. Without the
 * headers, a CSP change alone would leave the cached `/` on the old CSP.
 */
export function serviceWorkerFile(): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'service-worker-file',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const paths = readdirSync(outDir, { recursive: true, encoding: 'utf8' }).filter((p) => statSync(resolve(outDir, p)).isFile());
      const { files, large } = precacheList(paths);
      const template = readFileSync(resolve(root, 'src/workers/service-worker.js'), 'utf8');
      const hash = createHash('sha256');
      hash.update(template);
      hash.update(readFileSync(resolve(root, 'vercel.json')));
      for (const url of files) {
        hash.update(url);
        hash.update(readFileSync(resolve(outDir, url === '/' ? 'index.html' : url.slice(1))));
      }
      const values: Record<string, string> = {
        __VERSION__: JSON.stringify(hash.digest('hex').slice(0, 12)),
        __FILES__: JSON.stringify(files),
        __LARGE__: JSON.stringify(large),
      };
      writeFileSync(resolve(outDir, 'sw.js'), template.replace(/__(VERSION|FILES|LARGE)__/g, (name) => values[name]));
    },
  };
}
