import * as esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const stub = path.join(here, 'vscode-stub.mjs');
const outfile = path.join(here, '.build', 'render.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'entry.ts')],
  bundle: true,
  outfile,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning',
  plugins: [
    {
      name: 'vscode-stub',
      setup(build) {
        build.onResolve({ filter: /^vscode$/ }, () => ({ path: stub }));
      }
    }
  ]
});

export const bundlePath = outfile;
