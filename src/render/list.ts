import { Board, BoardCategory, NotificationItem, Topic } from '../api/types';
import { Route, routeFallbackTitle, supportsPaging, withPage } from '../model/route';
import { formatCompact, formatCount } from '../util/time';
import { DocBuilder, RenderedDocument, Segment, finish } from './document';

export interface TopicListInput {
  route: Route;
  title: string;
  subtitle?: string;
  topics: Topic[];
  page: number;
  /** 已知总页数时给出；不知道就留空，靠 hasNext 判断。 */
  totalPages?: number;
  hasNext: boolean;
  /** 版面内的列表不必每行重复版面名。 */
  showBoard: boolean;
  emptyHint?: string;
}

/**
 * 「层级列表」：一行标题 + 一行缩进元信息。标题本身不写成 Markdown 链接语法，
 * 而是由 DocumentLinkProvider 把这段文字标成可点击范围 —— 源码里看不到任何
 * URL，更像一份手写索引。
 */
export function renderTopicList(input: TopicListInput): RenderedDocument {
  const builder = new DocBuilder();
  builder.push(`# ${input.title}`);
  if (input.subtitle) {
    builder.push(`<!-- ${input.subtitle} -->`);
  }
  builder.blank();

  if (!input.topics.length) {
    builder.push(input.emptyHint ?? '<!-- 这里还没有内容 -->');
  }

  for (const topic of input.topics) {
    builder.push('- ', {
      label: cleanTitle(topic.title),
      route: { kind: 'topic', topicId: topic.id, page: 1 },
      tooltip: topicTooltip(topic)
    });
    builder.push(`  ${topicMeta(topic, input.showBoard)}`);
  }

  builder.blank();
  builder.push(...pagerComment(input.route, input.page, input.totalPages, input.hasNext));
  return finish(builder, input.route, input.title);
}

export function renderBoardList(route: Route, categories: BoardCategory[]): RenderedDocument {
  const builder = new DocBuilder();
  builder.push('# 版面列表');
  const total = categories.reduce((sum, category) => sum + category.boards.length, 0);
  builder.push(`<!-- ${categories.length} 个分区 · ${total} 个版面 -->`);
  builder.blank();

  for (const category of categories) {
    builder.push(`## ${category.name}`);
    builder.blank();
    for (const board of category.boards) {
      builder.push('- ', {
        label: board.name,
        route: { kind: 'board', boardId: board.id, page: 1 },
        tooltip: board.description || `打开版面：${board.name}`
      });
      builder.push(`  ${boardMeta(board)}`);
    }
    builder.blank();
  }

  return finish(builder, route, '版面列表');
}

export interface NotificationListInput {
  route: Extract<Route, { kind: 'notifications' }>;
  title: string;
  items: NotificationItem[];
  page: number;
  hasNext: boolean;
  pageSize: number;
}

export function renderNotificationList(input: NotificationListInput): RenderedDocument {
  const builder = new DocBuilder();
  builder.push(`# ${input.title}`);
  builder.blank();

  if (!input.items.length) {
    builder.push('<!-- 没有新的提醒 -->');
  }

  // 系统通知的 title 只是「系统通知 / 转账通知」这类分类名，正文在 content 里；
  // 回复和 @ 通知反过来，title 是帖子标题、content 是摘要。
  const isSystem = input.route.type === 'system';
  for (const item of input.items) {
    const page = item.floor > 0 ? Math.max(1, Math.ceil(item.floor / input.pageSize)) : 1;
    const label = cleanTitle((isSystem ? oneLine(item.content, 90) || item.title : item.title || item.content) || '(无标题)');
    const prefix = !isSystem && item.userName ? `- ${item.userName} · ` : '- ';
    if (item.topicId) {
      builder.push(prefix, {
        label,
        route: { kind: 'topic', topicId: item.topicId, page },
        tooltip: item.content ? oneLine(item.content, 160) : undefined
      });
    } else {
      builder.push(`${prefix}${label}`);
    }
    const meta = [
      formatCompact(item.time),
      item.isRead ? '' : '未读',
      isSystem ? item.title : item.content ? oneLine(item.content, 60) : ''
    ]
      .filter(Boolean)
      .join(' · ');
    if (meta) {
      builder.push(`  ${meta}`);
    }
  }

  builder.blank();
  builder.push(...pagerComment(input.route, input.page, undefined, input.hasNext));
  return finish(builder, input.route, input.title);
}

// ---------- 片段 ----------

function topicMeta(topic: Topic, showBoard: boolean): string {
  const parts: string[] = [];
  if (topic.userName) {
    parts.push(topic.userName);
  }
  if (showBoard && topic.boardName) {
    parts.push(topic.boardName);
  }
  if (topic.tags.length) {
    parts.push(topic.tags.join('/'));
  }
  parts.push(`${formatCount(topic.replyCount)} 回复`);
  if (topic.hitCount) {
    parts.push(`${formatCount(topic.hitCount)} 浏览`);
  }
  // 十大这类接口不返回最后回复信息，那就老实显示发帖时间，别硬安一个「最后」。
  if (topic.lastPostTime) {
    const last = formatCompact(topic.lastPostTime);
    parts.push(topic.lastPostUser ? `最后 ${topic.lastPostUser} ${last}` : `最后 ${last}`);
  } else if (topic.time) {
    parts.push(formatCompact(topic.time));
  }
  return parts.join(' · ');
}

function boardMeta(board: Board): string {
  const parts: string[] = [];
  if (board.todayCount) {
    parts.push(`今日 ${formatCount(board.todayCount)}`);
  }
  if (board.topicCount) {
    parts.push(`主题 ${formatCount(board.topicCount)}`);
  }
  if (board.boardMasters.length) {
    parts.push(`版主 ${board.boardMasters.slice(0, 3).join('、')}`);
  }
  return parts.join(' · ') || '—';
}

function topicTooltip(topic: Topic): string {
  const parts = [topic.title];
  if (topic.boardName) {
    parts.push(topic.boardName);
  }
  parts.push(`${formatCount(topic.replyCount)} 回复`);
  return parts.join(' · ');
}

function pagerComment(route: Route, page: number, totalPages: number | undefined, hasNext: boolean): Segment[] {
  if (!supportsPaging(route)) {
    return ['<!-- 到底了 -->'];
  }
  const label = totalPages ? `第 ${page} / ${Math.max(totalPages, page)} 页` : `第 ${page} 页`;
  const segments: Segment[] = [`<!-- ${label}`];
  if (page > 1) {
    segments.push(' · ');
    segments.push({ label: '上一页', route: withPage(route, page - 1), tooltip: '上一页' });
  }
  if (hasNext && (!totalPages || page < totalPages)) {
    segments.push(' · ');
    segments.push({ label: '下一页', route: withPage(route, page + 1), tooltip: '下一页' });
  }
  segments.push(' -->');
  return segments;
}

function cleanTitle(value: string): string {
  return (value || routeFallbackTitle({ kind: 'boards' })).replace(/\s+/g, ' ').trim() || '(无标题)';
}

function oneLine(value: string, limit: number): string {
  const text = value.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}
