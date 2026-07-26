import { MAX_PAGE_SIZE, clampPageSize, config } from '../config';
import { logInfo, logWarn } from '../log';
import { updateWebvpnCookies, webvpnCookie } from '../webvpn';
import { Auth } from './auth';
import {
  Board,
  BoardCategory,
  LikeAction,
  LikeState,
  NotificationItem,
  Post,
  RawRecord,
  Topic,
  UserProfile,
  toBoard,
  toBoardCategory,
  toLikeState,
  toNotification,
  toPost,
  toTopic,
  toUserProfile
} from './types';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly detail?: string) {
    super(message);
    this.name = 'ApiError';
  }

  get needsSignIn(): boolean {
    return this.status === 401;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** 为 true 时不带 Authorization，也不会因为未登录而报错。 */
  anonymous?: boolean;
  /** 内部使用：401 之后只重试一次。 */
  retried?: boolean;
}

export interface Page<T> {
  items: T[];
  /** API 不返回总数时为 undefined，翻页靠「本页是否满」判断。 */
  total?: number;
}

function asArray(value: unknown): RawRecord[] {
  if (Array.isArray(value)) {
    return value as RawRecord[];
  }
  if (value && typeof value === 'object') {
    const record = value as RawRecord;
    for (const key of ['items', 'data', 'list', 'topics', 'posts', 'boards']) {
      if (Array.isArray(record[key])) {
        return record[key] as RawRecord[];
      }
    }
  }
  return [];
}

/**
 * 有的榜单（精选）返回的是 `{topic, content}` 包一层，有的（热榜、版面）是裸的
 * Topic。统一在这里拆开，上层只见到 Topic。
 */
function asTopicList(value: unknown): Topic[] {
  return asArray(value).map(item => {
    const inner = item.topic;
    return toTopic(inner && typeof inner === 'object' ? (inner as RawRecord) : item);
  });
}

export class Cc98Client {
  /** 列表接口不返回版面名，只好自己维护一份 id -> 名字。 */
  private boardNames: Promise<Map<number, string>> | undefined;
  private readonly topicTitles = new Map<number, string>();

  constructor(private readonly auth: Auth) {}

  // ---------- 底层 ----------

  private async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (config.webvpnEnabled && webvpnCookie()) {
      headers.Cookie = webvpnCookie();
    }
    if (!options.anonymous) {
      const authorization = await this.auth.getAuthorization();
      if (authorization) {
        headers.Authorization = authorization;
      }
    }
    let body: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    const method = options.method ?? 'GET';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.requestTimeout);
    let response: Response;
    try {
      response = await fetch(`${config.apiBaseUrl}${path}`, {
        method,
        headers,
        body,
        signal: controller.signal
      });
      if (config.webvpnEnabled && updateWebvpnCookies(response.headers)) {
        logInfo('webvpn 会话凭据已更新');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        logWarn(`${method} ${path} -> 超时`);
        throw new ApiError('请求超时，检查网络或 cc98.apiBaseUrl 设置', 0);
      }
      logWarn(`${method} ${path} -> ${error instanceof Error ? error.message : String(error)}`);
      throw new ApiError(`无法连接 CC98：${error instanceof Error ? error.message : String(error)}`, 0);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401 && !options.retried && !options.anonymous) {
      const refreshed = await this.auth.refresh();
      if (refreshed) {
        logInfo(`${method} ${path} -> 401，已刷新令牌重试`);
        return this.request(path, { ...options, retried: true });
      }
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logWarn(`${method} ${path} -> ${response.status} ${detail.slice(0, 120)}`);
      throw new ApiError(describeStatus(response.status, detail), response.status, detail);
    }
    logInfo(`${method} ${path} -> ${response.status}`);
    return response;
  }

  private async json(path: string, options?: RequestOptions): Promise<unknown> {
    const response = await this.request(path, options);
    if (response.status === 204) {
      return undefined;
    }
    const text = await response.text();
    if (!text) {
      return undefined;
    }
    try {
      return JSON.parse(text);
    } catch {
      const message = config.webvpnEnabled && /^\s*(?:<!doctype html|<html\b)/i.test(text)
        ? 'webvpn 返回了登录页面：凭据无效、已过期，或未粘贴 wengine_vpn_ticketwebvpn_zju_edu_cn 的值'
        : '接口返回的不是 JSON，可能被网关拦截了';
      throw new ApiError(message, response.status, text.slice(0, 200));
    }
  }

  // ---------- 版面 ----------

  async getBoardCategories(): Promise<BoardCategory[]> {
    const data = await this.json('/board/all');
    const list = asArray(data);
    if (!list.length) {
      return [];
    }
    // 兼容两种形态：分类数组（含 boards）或直接一层版面数组。
    if (list.some(item => Array.isArray(item.boards))) {
      return list.map(toBoardCategory).filter(category => category.boards.length);
    }
    return [{ id: 0, name: '全部版面', boards: list.map(toBoard) }];
  }

  async getBoard(boardId: number): Promise<Board> {
    return toBoard((await this.json(`/board/${boardId}`)) as RawRecord);
  }

  async getBoardTopics(boardId: number, from: number, size: number): Promise<Page<Topic>> {
    const data = await this.json(`/board/${boardId}/topic?from=${from}&size=${size}`);
    return { items: asTopicList(data) };
  }

  /** 版面 id -> 名字。整站只拉一次 /board/all，失败时退化成空表。 */
  async getBoardNames(): Promise<Map<number, string>> {
    if (!this.boardNames) {
      this.boardNames = this.getBoardCategories()
        .then(categories => {
          const map = new Map<number, string>();
          for (const category of categories) {
            for (const board of category.boards) {
              map.set(board.id, board.name);
            }
          }
          return map;
        })
        .catch(() => new Map<number, string>());
    }
    return this.boardNames;
  }

  /** 就地补上列表接口缺失的版面名。 */
  async fillBoardNames(topics: Topic[]): Promise<Topic[]> {
    if (!topics.some(topic => !topic.boardName && topic.boardId)) {
      return topics;
    }
    const names = await this.getBoardNames();
    for (const topic of topics) {
      if (!topic.boardName && topic.boardId) {
        topic.boardName = names.get(topic.boardId) ?? '';
      }
    }
    return topics;
  }

  // ---------- 帖子 ----------

  async getTopic(topicId: number): Promise<Topic> {
    const topic = toTopic((await this.json(`/topic/${topicId}`)) as RawRecord);
    if (topic.title) {
      this.topicTitles.set(topic.id, topic.title);
    }
    if (!topic.boardName && topic.boardId) {
      topic.boardName = (await this.getBoardNames()).get(topic.boardId) ?? '';
    }
    return topic;
  }

  async getTopicPosts(topicId: number, from: number, size: number): Promise<Page<Post>> {
    const data = await this.json(`/topic/${topicId}/post?from=${from}&size=${size}`);
    return { items: asArray(data).map(toPost) };
  }

  private async getTopicTitle(topicId: number): Promise<string> {
    const cached = this.topicTitles.get(topicId);
    if (cached !== undefined) {
      return cached;
    }
    try {
      const topic = toTopic((await this.json(`/topic/${topicId}`)) as RawRecord);
      this.topicTitles.set(topicId, topic.title);
      return topic.title;
    } catch {
      this.topicTitles.set(topicId, '');
      return '';
    }
  }

  // ---------- 列表 ----------

  async getHotTopics(span: 'daily' | 'weekly' | 'monthly' | 'history'): Promise<Topic[]> {
    // 「今日十大」在网页上只存在于首页，没有独立页面，也没有 /topic/hot-daily
    // （那个接口返回 400）。它在首页数据里，固定 10 条。
    if (span === 'daily') {
      const index = (await this.json('/config/index')) as RawRecord | undefined;
      return this.fillBoardNames(asTopicList(index?.hotTopic));
    }
    return this.fillBoardNames(asTopicList(await this.json(`/topic/hot-${span}`)));
  }

  async getNewTopics(from: number, size: number): Promise<Page<Topic>> {
    const capped = clampPageSize(size, MAX_PAGE_SIZE);
    const data = await this.json(`/topic/new?from=${from}&size=${capped}`);
    return { items: await this.fillBoardNames(asTopicList(data)) };
  }

  async getFollowedTopics(from: number, size: number): Promise<Page<Topic>> {
    const data = await this.json(`/me/followee/topic?from=${from}&size=${size}`);
    return { items: await this.fillBoardNames(asTopicList(data)) };
  }

  async getRecommendedTopics(size: number): Promise<Topic[]> {
    const capped = clampPageSize(size, MAX_PAGE_SIZE);
    return this.fillBoardNames(asTopicList(await this.json(`/topic/random-recommendation?size=${capped}`)));
  }

  async getFavoriteTopics(from: number, size: number): Promise<Page<Topic>> {
    const data = await this.json(`/topic/me/favorite?from=${from}&size=${size}`);
    return { items: await this.fillBoardNames(asTopicList(data)) };
  }

  async isFavorite(topicId: number): Promise<boolean> {
    const data = await this.json(`/topic/${topicId}/isfavorite`);
    return data === true || (typeof data === 'object' && data !== null && (data as RawRecord).isFavorite === true);
  }

  async addFavorite(topicId: number): Promise<void> {
    await this.request(`/me/favorite/${topicId}`, { method: 'POST' });
  }

  async removeFavorite(topicId: number): Promise<void> {
    await this.request(`/me/favorite/${topicId}`, { method: 'DELETE' });
  }

  // ---------- 通知 ----------

  async getNotifications(kind: 'reply' | 'at' | 'system', from: number, size: number): Promise<Page<NotificationItem>> {
    const data = await this.json(`/notification/${kind}?from=${from}&size=${size}`);
    const items = asArray(data).map(toNotification);
    // 回复 / @ 通知不带帖子标题，补一轮（并发 + 缓存，一般只有头几条要真请求）。
    const missing = [...new Set(items.filter(item => !item.title && item.topicId).map(item => item.topicId))];
    if (missing.length) {
      const titles = await Promise.all(missing.map(topicId => this.getTopicTitle(topicId)));
      const lookup = new Map(missing.map((topicId, index) => [topicId, titles[index]]));
      for (const item of items) {
        if (!item.title) {
          item.title = lookup.get(item.topicId) ?? '';
        }
      }
    }
    return { items };
  }

  async markNotificationsRead(kind: 'reply' | 'at' | 'system'): Promise<void> {
    const path = kind === 'reply' ? '/notification/read-all-reply' : kind === 'at' ? '/notification/read-all-at' : '/notification/read-all-system';
    await this.request(path, { method: 'POST' });
  }

  async getUnreadCount(): Promise<Record<string, number>> {
    const data = (await this.json('/me/unread-count')) as RawRecord | undefined;
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(data ?? {})) {
      if (typeof value === 'number') {
        result[key] = value;
      }
    }
    return result;
  }

  // ---------- 我 ----------

  async getMe(): Promise<UserProfile> {
    return toUserProfile((await this.json('/me')) as RawRecord);
  }

  async getCustomBoards(): Promise<number[]> {
    const data = (await this.json('/me')) as RawRecord | undefined;
    const boards = data?.customBoards;
    return Array.isArray(boards) ? boards.map(item => Number(item)).filter(Number.isFinite) : [];
  }

  async addCustomBoard(boardId: number): Promise<void> {
    await this.request(`/me/custom-board/${boardId}`, { method: 'POST' });
  }

  async removeCustomBoard(boardId: number): Promise<void> {
    await this.request(`/me/custom-board/${boardId}`, { method: 'DELETE' });
  }

  // ---------- 交互 ----------

  async getLikeState(postId: number): Promise<LikeState> {
    return toLikeState((await this.json(`/post/${postId}/like`)) as RawRecord);
  }

  /**
   * 表态。实测语义（不是「重复点击即取消」）：
   *   1 = 赞，2 = 踩，3 = 取消当前表态；提交与当前相同的值会被服务端 403 拒绝。
   *   读回来的 likeState 里，0 表示从未表态，3 表示表过又取消了，两者都算中立。
   */
  async setLikeState(postId: number, state: LikeAction): Promise<LikeState> {
    await this.request(`/post/${postId}/like`, { method: 'PUT', body: String(state) });
    return this.getLikeState(postId);
  }

  /** 返回新楼层的 postId（服务端把它作为响应体原样吐回来）；解析不出来时返回 0。 */
  async reply(topicId: number, options: {
    content: string;
    contentType: number;
    isAnonymous: boolean;
    notifyAllReplier: boolean;
    parentId?: number;
  }): Promise<number> {
    const response = await this.request(`/topic/${topicId}/post`, {
      method: 'POST',
      body: {
        content: options.content,
        contentType: options.contentType,
        title: '',
        ...(options.parentId ? { parentId: options.parentId } : {}),
        isAnonymous: options.isAnonymous,
        notifyAllReplier: options.notifyAllReplier,
        clientType: 1
      }
    });
    const postId = Number.parseInt((await response.text()).trim().replace(/^"|"$/g, ''), 10);
    return Number.isFinite(postId) ? postId : 0;
  }
}

function describeStatus(status: number, detail: string): string {
  const trimmed = detail.trim().replace(/^"|"$/g, '');
  switch (status) {
    case 400:
      // 服务端只回一个 error code，翻译成人话，省得下次再对着它猜。
      if (trimmed === 'invalid_from_or_size') {
        return `分页参数超出范围（CC98 限制每页最多 ${MAX_PAGE_SIZE} 条）`;
      }
      return trimmed ? `请求被拒绝：${trimmed}` : '请求被拒绝';
    case 401:
      return '未登录或登录已过期';
    case 402:
      return trimmed ? `操作被拒绝：${trimmed}` : '操作被拒绝（财富值或权限不足）';
    case 403:
      return trimmed ? `没有权限：${trimmed}` : '没有访问权限';
    case 404:
      return '内容不存在或已被删除';
    case 429:
      return '操作太快，稍等一会儿再试';
    default:
      return status >= 500 ? `CC98 服务端返回 ${status}` : `请求失败（HTTP ${status}）`;
  }
}
