import * as vscode from 'vscode';
import { DocumentStore } from './documents';
import { BrowseHistory } from './history';
import { Route, routePage, supportsPaging, withPage } from './model/route';
import { RouteHints, UriFactory, isCc98Uri, routeOf } from './model/uri';

/**
 * 前进 / 后退用会话内的两个栈实现，语义和浏览器一致：
 * 打开新页面把当前页压进 back 栈并清空 forward 栈。
 */
export class Navigator {
  private readonly backStack: vscode.Uri[] = [];
  private readonly forwardStack: vscode.Uri[] = [];
  private navigating = false;

  constructor(
    private readonly store: DocumentStore,
    private readonly uris: UriFactory,
    private readonly history: BrowseHistory
  ) {}

  /** 当前激活的 cc98 文档；没有就返回 undefined。 */
  activeUri(): vscode.Uri | undefined {
    const active = vscode.window.activeTextEditor?.document.uri;
    if (isCc98Uri(active)) {
      return active;
    }
    // 焦点在侧边栏时 activeTextEditor 可能为空，退回可见编辑器里的第一个。
    return vscode.window.visibleTextEditors.map(editor => editor.document.uri).find(isCc98Uri);
  }

  activeRoute(): Route | undefined {
    const uri = this.activeUri();
    return uri ? routeOf(uri) : undefined;
  }

  async open(route: Route, hints?: RouteHints): Promise<void> {
    const current = this.activeUri();
    const uri = this.uris.uriFor(route, hints);
    if (current && current.toString() !== uri.toString() && !this.navigating) {
      this.backStack.push(current);
      this.forwardStack.length = 0;
    }
    await this.show(uri);
  }

  async goBack(): Promise<void> {
    const target = this.backStack.pop();
    if (!target) {
      vscode.window.setStatusBarMessage('已经是第一页', 1500);
      return;
    }
    const current = this.activeUri();
    if (current) {
      this.forwardStack.push(current);
    }
    await this.withoutTracking(() => this.show(target));
  }

  async goForward(): Promise<void> {
    const target = this.forwardStack.pop();
    if (!target) {
      vscode.window.setStatusBarMessage('没有可前进的页面', 1500);
      return;
    }
    const current = this.activeUri();
    if (current) {
      this.backStack.push(current);
    }
    await this.withoutTracking(() => this.show(target));
  }

  async refresh(uri = this.activeUri()): Promise<void> {
    if (!uri) {
      return;
    }
    this.store.invalidate(uri);
    await this.store.load(uri);
  }

  async turnPage(delta: number): Promise<void> {
    const route = this.activeRoute();
    if (!route) {
      return;
    }
    if (!supportsPaging(route)) {
      vscode.window.setStatusBarMessage('这一页没有翻页', 1500);
      return;
    }
    const next = routePage(route) + delta;
    if (next < 1) {
      vscode.window.setStatusBarMessage('已经是第一页', 1500);
      return;
    }
    await this.open(withPage(route, next));
  }

  private async withoutTracking(action: () => Promise<void>): Promise<void> {
    this.navigating = true;
    try {
      await action();
    } finally {
      this.navigating = false;
    }
  }

  private async show(uri: vscode.Uri): Promise<void> {
    const rendered = await this.store.load(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    if (document.languageId !== 'markdown') {
      await vscode.languages.setTextDocumentLanguage(document, 'markdown');
    }
    await vscode.window.showTextDocument(document, {
      preview: true,
      preserveFocus: false,
      viewColumn: vscode.ViewColumn.Active
    });
    await this.history.record(rendered.route, rendered.title);
  }
}
