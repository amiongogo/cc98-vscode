import * as vscode from 'vscode';
import { config } from './config';
import { Route, encodeRoute, decodeRoute, routeKey } from './model/route';

const HISTORY_KEY = 'cc98.browseHistory';

export interface HistoryEntry {
  query: string;
  title: string;
  at: number;
}

/** 持久化的浏览历史，只服务侧边栏；前进后退用的是 Navigator 里的会话栈。 */
export class BrowseHistory {
  private entries: HistoryEntry[];
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  constructor(private readonly memento: vscode.Memento) {
    this.entries = memento.get<HistoryEntry[]>(HISTORY_KEY, []).filter(entry => entry && typeof entry.query === 'string');
  }

  list(): Array<HistoryEntry & { route: Route }> {
    const result: Array<HistoryEntry & { route: Route }> = [];
    for (const entry of this.entries) {
      const route = decodeRoute(entry.query);
      if (route) {
        result.push({ ...entry, route });
      }
    }
    return result;
  }

  async record(route: Route, title: string): Promise<void> {
    const limit = config.historyLimit;
    if (limit <= 0) {
      if (this.entries.length) {
        await this.clear();
      }
      return;
    }
    // 只记帖子；列表页记进去只会把历史刷满。
    if (route.kind !== 'topic') {
      return;
    }
    const key = routeKey({ kind: 'topic', topicId: route.topicId, page: 1 });
    const query = encodeRoute({ kind: 'topic', topicId: route.topicId, page: route.page });
    const filtered = this.entries.filter(entry => {
      const existing = decodeRoute(entry.query);
      return !existing || existing.kind !== 'topic' || routeKey({ kind: 'topic', topicId: existing.topicId, page: 1 }) !== key;
    });
    filtered.unshift({ query, title, at: Date.now() });
    this.entries = filtered.slice(0, limit);
    await this.memento.update(HISTORY_KEY, this.entries);
    this.changeEmitter.fire();
  }

  async clear(): Promise<void> {
    this.entries = [];
    await this.memento.update(HISTORY_KEY, this.entries);
    this.changeEmitter.fire();
  }
}
