export type HotSpan = 'daily' | 'weekly' | 'monthly' | 'history';
export type NotificationKind = 'reply' | 'at' | 'system';

export type Route =
  | { kind: 'boards' }
  | { kind: 'board'; boardId: number; page: number }
  | { kind: 'topic'; topicId: number; page: number; anchorPostId?: number }
  | { kind: 'hot'; span: HotSpan }
  | { kind: 'newTopics'; page: number }
  | { kind: 'followed'; page: number }
  | { kind: 'recommended' }
  | { kind: 'favorites'; page: number }
  | { kind: 'notifications'; type: NotificationKind; page: number };

export const HOT_SPANS: HotSpan[] = ['daily', 'weekly', 'monthly', 'history'];

/** 帖子页之外的路由都是「列表」，共用同一套渲染与翻页逻辑。 */
export function isListRoute(route: Route): boolean {
  return route.kind !== 'topic';
}

/** 路由的规范化字符串，用作缓存键与文档注册表的键。 */
export function routeKey(route: Route): string {
  switch (route.kind) {
    case 'boards':
      return 'boards';
    case 'board':
      return `board:${route.boardId}:${route.page}`;
    case 'topic':
      return `topic:${route.topicId}:${route.page}`;
    case 'hot':
      return `hot:${route.span}`;
    case 'newTopics':
      return `new:${route.page}`;
    case 'followed':
      return `followed:${route.page}`;
    case 'recommended':
      return 'recommended';
    case 'favorites':
      return `favorites:${route.page}`;
    case 'notifications':
      return `notify:${route.type}:${route.page}`;
  }
}

/** 列表页文件名模板里的 `{listId}`。 */
export function routeListId(route: Route): string {
  switch (route.kind) {
    case 'boards':
      return 'boards';
    case 'board':
      return `b${route.boardId}`;
    case 'topic':
      return `t${route.topicId}`;
    case 'hot':
      return `hot-${route.span}`;
    case 'newTopics':
      return 'new-topics';
    case 'followed':
      return 'followed';
    case 'recommended':
      return 'picked';
    case 'favorites':
      return 'starred';
    case 'notifications':
      return `inbox-${route.type}`;
  }
}

const HOT_TITLES: Record<HotSpan, string> = {
  daily: '今日热门话题',
  weekly: '本周热门话题',
  monthly: '本月热门话题',
  history: '历史上的今天'
};

const NOTIFICATION_TITLES: Record<NotificationKind, string> = {
  reply: '回复我的',
  at: '@ 我的',
  system: '系统通知'
};

export function hotTitle(span: HotSpan): string {
  return HOT_TITLES[span];
}

export function notificationTitle(kind: NotificationKind): string {
  return NOTIFICATION_TITLES[kind];
}

/** 文档正文一级标题的兜底值；版面 / 帖子会在拿到数据后替换成真实标题。 */
export function routeFallbackTitle(route: Route): string {
  switch (route.kind) {
    case 'boards':
      return '版面列表';
    case 'board':
      return `版面 ${route.boardId}`;
    case 'topic':
      return `帖子 ${route.topicId}`;
    case 'hot':
      return hotTitle(route.span);
    case 'newTopics':
      return '新帖';
    case 'followed':
      return '关注';
    case 'recommended':
      return '精选';
    case 'favorites':
      return '收藏';
    case 'notifications':
      return notificationTitle(route.type);
  }
}

export function routePage(route: Route): number {
  return 'page' in route ? route.page : 1;
}

/** 翻页：不支持翻页的路由（精选 / 版面列表）原样返回。 */
export function withPage(route: Route, page: number): Route {
  const next = Math.max(1, Math.floor(page));
  switch (route.kind) {
    case 'board':
      return { ...route, page: next };
    case 'topic':
      return { kind: 'topic', topicId: route.topicId, page: next };
    case 'newTopics':
      return { ...route, page: next };
    case 'followed':
      return { ...route, page: next };
    case 'favorites':
      return { ...route, page: next };
    case 'notifications':
      return { ...route, page: next };
    default:
      return route;
  }
}

export function supportsPaging(route: Route): boolean {
  return route.kind === 'board' || route.kind === 'topic' || route.kind === 'newTopics' || route.kind === 'followed' || route.kind === 'favorites' || route.kind === 'notifications';
}

function num(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** 路由编码进 URI 的 query，标签页上看不到，但保证不同路由是不同文档。 */
export function encodeRoute(route: Route): string {
  const params = new URLSearchParams();
  params.set('k', route.kind);
  switch (route.kind) {
    case 'board':
      params.set('id', String(route.boardId));
      params.set('p', String(route.page));
      break;
    case 'topic':
      params.set('id', String(route.topicId));
      params.set('p', String(route.page));
      break;
    case 'hot':
      params.set('s', route.span);
      break;
    case 'followed':
    case 'newTopics':
    case 'favorites':
      params.set('p', String(route.page));
      break;
    case 'notifications':
      params.set('t', route.type);
      params.set('p', String(route.page));
      break;
    default:
      break;
  }
  return params.toString();
}

export function decodeRoute(query: string): Route | undefined {
  const params = new URLSearchParams(query);
  const kind = params.get('k');
  const page = num(params.get('p') ?? undefined, 1);
  switch (kind) {
    case 'boards':
      return { kind: 'boards' };
    case 'board': {
      const boardId = num(params.get('id') ?? undefined, 0);
      return boardId ? { kind: 'board', boardId, page } : undefined;
    }
    case 'topic': {
      const topicId = num(params.get('id') ?? undefined, 0);
      return topicId ? { kind: 'topic', topicId, page } : undefined;
    }
    case 'hot': {
      const span = params.get('s') as HotSpan | null;
      return span && HOT_SPANS.includes(span) ? { kind: 'hot', span } : undefined;
    }
    case 'newTopics':
      return { kind: 'newTopics', page };
    case 'followed':
      return { kind: 'followed', page };
    case 'recommended':
      return { kind: 'recommended' };
    case 'favorites':
      return { kind: 'favorites', page };
    case 'notifications': {
      const type = params.get('t') as NotificationKind | null;
      return type && ['reply', 'at', 'system'].includes(type) ? { kind: 'notifications', type, page } : undefined;
    }
    default:
      return undefined;
  }
}

/** 从 CC98 网页地址解析路由，供「跳转」命令和帖子正文里的站内链接使用。 */
export function parseWebPath(input: string): Route | undefined {
  let path = (input || '').trim();
  if (!path) {
    return undefined;
  }
  try {
    if (/^https?:\/\//i.test(path)) {
      const url = new URL(path);
      path = url.pathname;
    }
  } catch {
    return undefined;
  }
  // webvpn 会在真实路径前面挂一段固定前缀。
  path = path.replace(/^\/https\/[0-9a-f]+/i, '');
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }

  const topic = path.match(/^\/topic\/(\d+)(?:\/(\d+))?/i);
  if (topic) {
    return { kind: 'topic', topicId: Number(topic[1]), page: num(topic[2], 1) };
  }
  const board = path.match(/^\/board\/(\d+)(?:\/(\d+))?/i);
  if (board) {
    return { kind: 'board', boardId: Number(board[1]), page: num(board[2], 1) };
  }
  if (/^\/boardlist/i.test(path)) {
    return { kind: 'boards' };
  }
  const hot = path.match(/^\/topic\/hot-(weekly|monthly|history)/i);
  if (hot) {
    return { kind: 'hot', span: hot[1].toLowerCase() as HotSpan };
  }
  if (/^\/newtopics/i.test(path)) {
    return { kind: 'newTopics', page: 1 };
  }
  if (/^\/focus/i.test(path)) {
    return { kind: 'followed', page: 1 };
  }
  if (/^\/recommendedtopics/i.test(path)) {
    return { kind: 'recommended' };
  }
  if (/^\/message\/response/i.test(path)) {
    return { kind: 'notifications', type: 'reply', page: 1 };
  }
  if (/^\/message\/at/i.test(path)) {
    return { kind: 'notifications', type: 'at', page: 1 };
  }
  if (/^\/message\/system/i.test(path)) {
    return { kind: 'notifications', type: 'system', page: 1 };
  }
  if (/^\/?$/.test(path)) {
    return { kind: 'hot', span: 'daily' };
  }
  return undefined;
}

/**
 * 正文里的链接只在指向 CC98 时才接管；外站链接留给 Markdown 自己处理。
 * 不能直接用 parseWebPath —— 否则 `https://example.com/topic/1` 也会被认成帖子。
 */
export function parseCc98Link(target: string): Route | undefined {
  const value = (target || '').trim();
  if (!value) {
    return undefined;
  }
  if (value.startsWith('/')) {
    return parseWebPath(value);
  }
  if (!/^https?:\/\//i.test(value)) {
    return undefined;
  }
  try {
    const url = new URL(value);
    const isCc98 = url.hostname === 'cc98.org' || url.hostname.endsWith('.cc98.org') || url.hostname === 'webvpn.zju.edu.cn';
    return isCc98 ? parseWebPath(value) : undefined;
  } catch {
    return undefined;
  }
}

/** 反向映射：给「在浏览器中打开」用。 */
export function routeToWebPath(route: Route): string {
  switch (route.kind) {
    case 'boards':
      return '/boardList';
    case 'board':
      return `/board/${route.boardId}/${route.page}`;
    case 'topic':
      return `/topic/${route.topicId}/${route.page}`;
    case 'hot':
      return route.span === 'daily' ? '/' : `/topic/hot-${route.span}`;
    case 'newTopics':
      return '/newTopics';
    case 'followed':
      return '/focus';
    case 'recommended':
      return '/recommendedTopics';
    case 'favorites':
      return '/usercenter/myfavorites';
    case 'notifications':
      return route.type === 'reply' ? '/message/response' : route.type === 'at' ? '/message/at' : '/message/system';
  }
}
