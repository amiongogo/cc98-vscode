import { Post, Topic } from '../api/types';
import { config } from '../config';
import { Route } from '../model/route';
import { formatCount, formatCompact, formatFull } from '../util/time';
import { DocBuilder, RenderedDocument, Segment, finish } from './document';
import { markdownContent, ubbToMarkdown } from './ubb';

export interface TopicRenderInput {
  route: Extract<Route, { kind: 'topic' }>;
  topic: Topic;
  posts: Post[];
  page: number;
  totalPages: number;
}

/**
 * 「注释元信息风」：楼层、作者、时间全部塞进 HTML 注释里（编辑器里显示为灰色），
 * 正文保持连贯，远看就是一篇普通的 Markdown 文档。
 */
export function renderTopic(input: TopicRenderInput): RenderedDocument {
  const { route, topic, posts, page, totalPages } = input;
  const builder = new DocBuilder();
  const ubbOptions = {
    showImages: config.showImages,
    rewriteUrl: (url: string) => config.rewriteResourceUrl(url)
  };

  builder.push(`# ${sanitizeHeading(topic.title)}`);
  builder.push(...headerComment(topic));
  builder.blank();

  if (!posts.length) {
    builder.push('<!-- 本页没有内容 -->');
  }

  for (const post of posts) {
    const name = displayName(post);
    const floor = post.floor > 0 ? post.floor : 1;
    const marks: string[] = [];
    if (post.isLZ) {
      marks.push('op');
    }
    if (post.lastUpdateTime && post.lastUpdateTime !== post.time) {
      marks.push(`edited=${formatFull(post.lastUpdateTime)}`);
    }

    const line = builder.push(
      `<!-- #${floor} ${name} ${formatFull(post.time)}${marks.length ? ` ${marks.join(' ')}` : ''} -->`
    );
    builder.anchorPost({
      line,
      postId: post.id,
      topicId: topic.id,
      floor,
      userName: name,
      likeCount: post.likeCount,
      dislikeCount: post.dislikeCount,
      likeState: post.likeState
    });

    if (post.isDeleted) {
      builder.push('*(该楼层已被删除)*');
    } else {
      const body = post.contentType === 1
        ? markdownContent(post.content, ubbOptions)
        : ubbToMarkdown(post.content, ubbOptions);
      builder.pushBlock(body || '*(空)*');
    }
    builder.blank();
  }

  builder.push(...footerComment(route, page, totalPages));

  return finish(builder, route, topic.title, {
    topicId: topic.id,
    boardId: topic.boardId,
    boardName: topic.boardName
  });
}

function headerComment(topic: Topic): Segment[] {
  const segments: Segment[] = ['<!-- '];
  if (topic.boardName && topic.boardId) {
    segments.push('board=');
    segments.push({
      label: topic.boardName,
      route: { kind: 'board', boardId: topic.boardId, page: 1 },
      tooltip: `打开版面：${topic.boardName}`
    });
    segments.push(' ');
  } else if (topic.boardName) {
    segments.push(`board=${topic.boardName} `);
  }
  segments.push(`author=${topic.userName} `);
  segments.push(`replies=${formatCount(topic.replyCount)} `);
  segments.push(`views=${formatCount(topic.hitCount)}`);
  if (topic.lastPostTime) {
    segments.push(` last=${formatCompact(topic.lastPostTime)}`);
  }
  segments.push(' -->');
  return segments;
}

function footerComment(route: Extract<Route, { kind: 'topic' }>, page: number, totalPages: number): Segment[] {
  const segments: Segment[] = [`<!-- 第 ${page} / ${Math.max(totalPages, page)} 页`];
  if (page > 1) {
    segments.push(' · ');
    segments.push({
      label: '上一页',
      route: { kind: 'topic', topicId: route.topicId, page: page - 1 },
      tooltip: '上一页'
    });
  }
  if (page < totalPages) {
    segments.push(' · ');
    segments.push({
      label: '下一页',
      route: { kind: 'topic', topicId: route.topicId, page: page + 1 },
      tooltip: '下一页'
    });
  }
  segments.push(' -->');
  return segments;
}

function displayName(post: Post): string {
  return post.userName || (post.isAnonymous ? '匿名' : '未知用户');
}

/** 标题进一级标题，换行和 `#` 会破坏结构。 */
function sanitizeHeading(title: string): string {
  return (title || '(无标题)').replace(/\s+/g, ' ').trim();
}

export function totalTopicPages(topic: Topic, pageSize: number): number {
  const posts = Math.max(1, topic.replyCount + 1);
  return Math.max(1, Math.ceil(posts / pageSize));
}
