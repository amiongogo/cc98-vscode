// package.json 是纯声明，tsc 管不到。上一轮 cc98.open 被 `enablement: "false"`
// 禁掉、导致整个侧边栏点不动，就是这里没人看着。
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');

// 构建真正的扩展产物，下面据此校验「装进 vsix 的到底是不是这份源码」。
const { extensionBundle } = await import('./build.mjs');
const bundle = fs.readFileSync(extensionBundle, 'utf8');

const declared = new Set(manifest.contributes.commands.map(item => item.command));
const registered = new Set([...source.matchAll(/register\('([\w.]+)'/g)].map(match => match[1]));
const viewIds = new Set(Object.values(manifest.contributes.views).flat().map(view => view.id));

test('声明的命令都有实现', () => {
  const missing = [...declared].filter(id => !registered.has(id));
  assert.deepEqual(missing, [], `package.json 里声明了但 extension.ts 没注册：${missing.join(', ')}`);
});

test('实现的命令都已声明', () => {
  const missing = [...registered].filter(id => !declared.has(id));
  assert.deepEqual(missing, [], `extension.ts 注册了但 package.json 没声明：${missing.join(', ')}`);
});

test('构建产物里包含每一个声明的命令', () => {
  // `vsce package` 不会自己构建，曾经把好几个版本之前的 dist/extension.js
  // 打进 vsix：命令面板从新 manifest 读到条目，执行却报 command not found。
  const missing = [...declared].filter(id => !bundle.includes(id));
  assert.deepEqual(missing, [], `产物里找不到这些命令，dist 可能是旧的：${missing.join(', ')}`);
});

test('构建产物里没有已删除的命令残留', () => {
  const stale = ['cc98.history.refresh', 'cc98.history.clear'].filter(id => bundle.includes(id));
  assert.deepEqual(stale, [], `产物里还有已删除的命令，说明它是旧的：${stale.join(', ')}`);
});

test('命令标题不重复 category 前缀', () => {
  // 命令面板显示的是 "<category>: <title>"，标题里再写一遍就成了 "CC98: CC98: 登录"。
  const doubled = manifest.contributes.commands
    .filter(item => item.category && item.title.startsWith(`${item.category}:`))
    .map(item => `${item.category}: ${item.title}`);
  assert.deepEqual(doubled, [], `标题重复了 category：${doubled.join(' / ')}`);
});

test('activate 是同步的', () => {
  // activate 只要是 async，就可能在注册命令前 await；那一步一旦失败，
  // 所有命令都不会注册，而命令面板仍从 manifest 显示它们 —— 表现为
  // command not found。保持同步，剩下的由 tsc 强制（同步函数不能 await）。
  assert.match(source, /export function activate\(/, 'activate 必须是同步函数，异步初始化放进 bootstrap()');
  assert.doesNotMatch(source, /export async function activate\(/);
});

test('没有命令被 enablement 全局禁用', () => {
  // enablement 会连带禁掉 TreeItem.command，想从命令面板隐藏应该用
  // menus.commandPalette 的 when: false。
  const disabled = manifest.contributes.commands
    .filter(item => String(item.enablement).trim() === 'false')
    .map(item => item.command);
  assert.deepEqual(disabled, [], `这些命令被 enablement:false 禁用了：${disabled.join(', ')}`);
});

test('菜单和快捷键引用的命令都存在', () => {
  const referenced = [
    ...Object.values(manifest.contributes.menus).flat().map(entry => ({ id: entry.command, from: 'menus' })),
    ...manifest.contributes.keybindings.map(entry => ({ id: entry.command, from: 'keybindings' }))
  ];
  const dangling = referenced.filter(entry => entry.id && !declared.has(entry.id));
  assert.deepEqual(dangling, [], `引用了不存在的命令：${dangling.map(e => `${e.from}:${e.id}`).join(', ')}`);
});

test('菜单里的 view 条件指向真实存在的视图', () => {
  const dangling = [];
  for (const entries of Object.values(manifest.contributes.menus)) {
    for (const entry of entries) {
      for (const [, id] of String(entry.when ?? '').matchAll(/view == ([\w.]+)/g)) {
        if (!viewIds.has(id)) {
          dangling.push(id);
        }
      }
    }
  }
  assert.deepEqual(dangling, [], `菜单指向了不存在的视图：${dangling.join(', ')}`);
});

test('每个视图都注册了数据提供者', () => {
  const provided = new Set([
    ...[...source.matchAll(/registerTreeDataProvider\('([\w.]+)'/g)].map(match => match[1]),
    ...(source.includes('Cc98ReplyViewProvider.viewType') ? ['cc98.reply'] : [])
  ]);
  const missing = [...viewIds].filter(id => !provided.has(id));
  assert.deepEqual(missing, [], `视图声明了但没有提供者：${missing.join(', ')}`);
});

test('快捷键的 when 用的是真实的资源协议', () => {
  const scheme = 'cc98';
  for (const binding of manifest.contributes.keybindings) {
    if (binding.when?.includes('resourceScheme')) {
      assert.match(binding.when, new RegExp(`resourceScheme == ${scheme}\\b`), `${binding.command} 的 when 协议名不对`);
    }
  }
});
