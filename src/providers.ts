import * as vscode from 'vscode';
import { config } from './config';
import { DocumentStore } from './documents';
import { PostAnchor } from './render/document';
import { UriFactory } from './model/uri';

/** 列表标题、翻页、版面名都是靠它变成可 Ctrl+点击的范围——正文里不留任何 URL。 */
export class Cc98LinkProvider implements vscode.DocumentLinkProvider {
  constructor(private readonly store: DocumentStore, private readonly uris: UriFactory) {}

  provideDocumentLinks(document: vscode.TextDocument): vscode.DocumentLink[] {
    const rendered = this.store.peek(document.uri);
    if (!rendered) {
      return [];
    }
    const links: vscode.DocumentLink[] = [];
    for (const span of rendered.links) {
      if (span.line >= document.lineCount) {
        continue;
      }
      const range = new vscode.Range(span.line, span.start, span.line, span.end);
      const link = new vscode.DocumentLink(range, this.uris.uriFor(span.route));
      if (span.tooltip) {
        link.tooltip = span.tooltip;
      }
      links.push(link);
    }
    return links;
  }
}

export class Cc98CodeLensProvider implements vscode.CodeLensProvider {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changeEmitter.event;

  constructor(private readonly store: DocumentStore) {}

  refresh(): void {
    this.changeEmitter.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (config.postActions !== 'codelens') {
      return [];
    }
    const rendered = this.store.peek(document.uri);
    if (!rendered?.posts.length) {
      return [];
    }
    const lenses: vscode.CodeLens[] = [];
    for (const anchor of rendered.posts) {
      if (anchor.line >= document.lineCount) {
        continue;
      }
      const range = new vscode.Range(anchor.line, 0, anchor.line, 0);
      const args = [document.uri.toString(), anchor.postId];
      lenses.push(new vscode.CodeLens(range, {
        title: likeLabel(anchor),
        command: 'cc98.like',
        arguments: args
      }));
      lenses.push(new vscode.CodeLens(range, {
        title: dislikeLabel(anchor),
        command: 'cc98.dislike',
        arguments: args
      }));
      lenses.push(new vscode.CodeLens(range, {
        title: '引用',
        command: 'cc98.quote',
        arguments: args
      }));
    }
    return lenses;
  }
}

/** postActions=hover 时的入口：悬停到楼层注释上才出现，平时完全看不到。 */
export class Cc98HoverProvider implements vscode.HoverProvider {
  constructor(private readonly store: DocumentStore) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (config.postActions !== 'hover') {
      return undefined;
    }
    const rendered = this.store.peek(document.uri);
    const anchor = rendered?.posts.find(item => item.line === position.line);
    if (!anchor) {
      return undefined;
    }
    const args = encodeURIComponent(JSON.stringify([document.uri.toString(), anchor.postId]));
    const markdown = new vscode.MarkdownString(
      [
        `[${likeLabel(anchor)}](command:cc98.like?${args})`,
        `[${dislikeLabel(anchor)}](command:cc98.dislike?${args})`,
        `[引用](command:cc98.quote?${args})`
      ].join(' · ')
    );
    markdown.isTrusted = true;
    return new vscode.Hover(markdown, document.lineAt(position.line).range);
  }
}

function likeLabel(anchor: PostAnchor): string {
  return `${anchor.likeState === 1 ? '已赞' : '赞'} ${anchor.likeCount}`;
}

function dislikeLabel(anchor: PostAnchor): string {
  return `${anchor.likeState === 2 ? '已踩' : '踩'} ${anchor.dislikeCount}`;
}

/** 光标所在（或最近的上方）楼层，供快捷键使用。 */
export function anchorAtCursor(store: DocumentStore, editor: vscode.TextEditor | undefined): PostAnchor | undefined {
  if (!editor) {
    return undefined;
  }
  const rendered = store.peek(editor.document.uri);
  if (!rendered?.posts.length) {
    return undefined;
  }
  const line = editor.selection.active.line;
  let best: PostAnchor | undefined;
  for (const anchor of rendered.posts) {
    if (anchor.line <= line && (!best || anchor.line > best.line)) {
      best = anchor;
    }
  }
  return best ?? rendered.posts[0];
}
