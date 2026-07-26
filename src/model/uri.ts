import * as vscode from 'vscode';
import { config } from '../config';
import { Route, decodeRoute, encodeRoute, routeFallbackTitle, routeKey, routeListId, routePage } from './route';

export const SCHEME = 'cc98';

const TITLE_CACHE_KEY = 'cc98.titleCache';

export interface RouteHints {
  title?: string;
  board?: string;
  boardId?: number;
}

interface CacheEntry {
  title?: string;
  board?: string;
  boardId?: number;
}

/**
 * 标签页上显示的是文件名，所以同一个路由必须永远映射到同一个 URI，
 * 否则会出现两个内容一样的标签。注册表保证这一点，标题缓存让文件名在
 * 重启后也保持稳定（当用户把模板改成含 {title} 时尤其重要）。
 */
export class UriFactory {
  private readonly byRoute = new Map<string, vscode.Uri>();
  private readonly byPath = new Map<string, string>();
  private titles: Record<string, CacheEntry> = {};

  constructor(private readonly memento: vscode.Memento) {
    this.titles = memento.get<Record<string, CacheEntry>>(TITLE_CACHE_KEY, {});
  }

  /** 渲染拿到真实标题后回填，供文件名模板与树视图复用。 */
  async remember(route: Route, hints: RouteHints): Promise<void> {
    const key = routeKey(route);
    const previous = this.titles[key] ?? {};
    const next: CacheEntry = {
      title: hints.title ?? previous.title,
      board: hints.board ?? previous.board,
      boardId: hints.boardId ?? previous.boardId
    };
    if (next.title === previous.title && next.board === previous.board && next.boardId === previous.boardId) {
      return;
    }
    this.titles[key] = next;
    const keys = Object.keys(this.titles);
    // 只留最近的一批，避免 globalState 无限膨胀。
    if (keys.length > 400) {
      for (const stale of keys.slice(0, keys.length - 400)) {
        delete this.titles[stale];
      }
    }
    await this.memento.update(TITLE_CACHE_KEY, this.titles);
  }

  hintsFor(route: Route): CacheEntry {
    return this.titles[routeKey(route)] ?? {};
  }

  uriFor(route: Route, hints?: RouteHints): vscode.Uri {
    const key = routeKey(route);
    const existing = this.byRoute.get(key);
    if (existing) {
      return existing;
    }
    const path = this.uniquePath(this.buildPath(route, hints), key);
    const uri = vscode.Uri.from({ scheme: SCHEME, path: `/${path}`, query: encodeRoute(route) });
    this.byRoute.set(key, uri);
    this.byPath.set(path, key);
    return uri;
  }

  private uniquePath(path: string, key: string): string {
    const owner = this.byPath.get(path);
    if (!owner || owner === key) {
      return path;
    }
    const dot = path.lastIndexOf('.');
    const stem = dot > 0 ? path.slice(0, dot) : path;
    const ext = dot > 0 ? path.slice(dot) : '';
    for (let index = 2; index < 100; index += 1) {
      const candidate = `${stem}-${index}${ext}`;
      if (!this.byPath.has(candidate)) {
        return candidate;
      }
    }
    return `${stem}-${Date.now()}${ext}`;
  }

  private buildPath(route: Route, hints?: RouteHints): string {
    const cached = this.titles[routeKey(route)] ?? {};
    const title = hints?.title ?? cached.title ?? routeFallbackTitle(route);
    const board = hints?.board ?? cached.board ?? '';
    const boardId = hints?.boardId ?? cached.boardId ?? (route.kind === 'board' ? route.boardId : 0);
    const template = route.kind === 'topic' ? config.topicFileNameTemplate : config.listFileNameTemplate;
    const values: Record<string, string> = {
      topicId: route.kind === 'topic' ? String(route.topicId) : '0',
      listId: routeListId(route),
      page: String(routePage(route)),
      boardId: String(boardId),
      board: board,
      title: title,
      date: isoDate()
    };
    const rendered = template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = values[name];
      return value === undefined ? match : sanitizeSegment(value);
    });
    return normalizePath(rendered);
  }
}

function isoDate(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** 占位符替换进来的值不能带路径分隔符或 Windows 非法字符。 */
function sanitizeSegment(value: string): string {
  return value
    .replace(/[\\/:*?"<>|#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '') || 'note';
}

function normalizePath(value: string): string {
  const cleaned = value
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean)
    .join('/');
  const path = cleaned || 'notes/note.md';
  return /\.[a-z0-9]+$/i.test(path) ? path : `${path}.md`;
}

export function routeOf(uri: vscode.Uri): Route | undefined {
  return uri.scheme === SCHEME ? decodeRoute(uri.query) : undefined;
}

export function isCc98Uri(uri: vscode.Uri | undefined): boolean {
  return uri?.scheme === SCHEME;
}
