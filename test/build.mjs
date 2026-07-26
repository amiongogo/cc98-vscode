import * as esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const stub = path.join(here, 'vscode-stub.mjs');
const outfile = path.join(here, '.build', 'render.mjs');

/**
 * 顺带把真正的扩展产物也构建一遍。`vsce package` 自己不做构建，
 * 曾经因此把好几个版本之前的 dist/extension.js 打进了 vsix；
 * 让 `npm test` 强制刷新它，manifest 测试就能校验命令确实进了产物。
 */
export const extensionBundle = path.join(root, 'dist', 'extension.js');

await esbuild.build({
  entryPoints: [path.join(root, 'src', 'extension.ts')],
  bundle: true,
  outfile: extensionBundle,
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning'
});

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
