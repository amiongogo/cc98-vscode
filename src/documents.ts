import * as vscode from 'vscode';
import { ApiError, Cc98Client } from './api/client';
import { Post } from './api/types';
import { config } from './config';
import { Route, notificationTitle, routeFallbackTitle, routeKey } from './model/route';
import { SCHEME, UriFactory, routeOf } from './model/uri';
import { DocBuilder, RenderedDocument, finish } from './render/document';
import { renderBoardList, renderNotificationList, renderTopicList } from './render/list';
import { renderTopic, totalTopicPages } from './render/topic';

/**
 * 虚拟文档的唯一来源：负责取数、渲染、缓存，以及把渲染出的行级元数据
 * （链接范围、楼层锚点）留给 LinkProvider / CodeLensProvider 复用。
 */
export class DocumentStore implements vscode.TextDocumentContentProvider {
  private readonly cache = new Map<string, RenderedDocument>();
  private readonly inflight = new Map<string, Promise<RenderedDocument>>();

  private readonly changeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changeEmitter.event;

  private readonly documentEmitter = new vscode.EventEmitter<RenderedDocument>();
  /** 渲染完成事件，侧边栏靠它同步「当前帖子」。 */
  readonly onDidRender = this.documentEmitter.event;

  constructor(private readonly client: Cc98Client, private readonly uris: UriFactory) {}

  async provideTextDocumentContent(uri: vscode.Uri, token: vscode.CancellationToken): Promise<string> {
    const rendered = await this.load(uri, token);
    return rendered.text;
  }

  /** 已经渲染过的文档；LinkProvider 等同步接口用它，不会触发网络请求。 */
  peek(uri: vscode.Uri): RenderedDocument | undefined {
    return this.cache.get(uri.toString());
  }

  async load(uri: vscode.Uri, token?: vscode.CancellationToken): Promise<RenderedDocument> {
    const key = uri.toString();
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const running = this.inflight.get(key);
    if (running) {
      return running;
    }
    const route = routeOf(uri);
    const task = (route ? this.render(route, token) : Promise.resolve(errorDocument({ kind: 'boards' }, '无法识别的链接')))
      .then(async rendered => {
        this.cache.set(key, rendered);
        await this.uris.remember(rendered.route, {
          title: rendered.title,
          board: rendered.boardName,
          boardId: rendered.boardId
        });
        this.documentEmitter.fire(rendered);
        return rendered;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, task);
    return task;
  }

  /** 丢掉缓存并通知 VSCode 重新拉取内容。 */
  invalidate(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
    this.changeEmitter.fire(uri);
  }

  invalidateAll(): void {
    const uris = [...this.cache.keys()].map(key => vscode.Uri.parse(key));
    this.cache.clear();
    for (const uri of uris) {
      this.changeEmitter.fire(uri);
    }
  }

  /** 赞踩之后只更新计数，不重新拉整页。 */
  patchPost(uri: vscode.Uri, postId: number, state: { likeCount: number; dislikeCount: number; likeState: number }): void {
    const rendered = this.cache.get(uri.toString());
    const anchor = rendered?.posts.find(item => item.postId === postId);
    if (!anchor) {
      return;
    }
    anchor.likeCount = state.likeCount;
    anchor.dislikeCount = state.dislikeCount;
    anchor.likeState = state.likeState;
  }

  private async render(route: Route, token?: vscode.CancellationToken): Promise<RenderedDocument> {
    try {
      const rendered = await this.dispatch(route);
      if (token?.isCancellationRequested) {
        return rendered;
      }
      return rendered;
    } catch (error) {
      return errorDocument(route, describe(error));
    }
  }

  private async dispatch(route: Route): Promise<RenderedDocument> {
    const listSize = config.listPageSize;
    switch (route.kind) {
      case 'boards': {
        const categories = await this.client.getBoardCategories();
        return renderBoardList(route, categories);
      }
      case 'board': {
        const from = (route.page - 1) * listSize;
        const [board, page] = await Promise.all([
          this.client.getBoard(route.boardId).catch(() => undefined),
          this.client.getBoardTopics(route.boardId, from, listSize)
        ]);
        const title = board?.name || `版面 ${route.boardId}`;
        const totalPages = board?.topicCount ? Math.max(1, Math.ceil(board.topicCount / listSize)) : undefined;
        const rendered = renderTopicList({
          route,
          title,
          subtitle: board ? [board.todayCount ? `今日 ${board.todayCount}` : '', board.topicCount ? `主题 ${board.topicCount}` : ''].filter(Boolean).join(' · ') : undefined,
          topics: page.items,
          page: route.page,
          totalPages,
          hasNext: page.items.length >= listSize,
          showBoard: false
        });
        return { ...rendered, boardId: route.boardId, boardName: title };
      }
      case 'topic':
        return this.renderTopicRoute(route);
      case 'hot': {
        const topics = await this.client.getHotTopics(route.span);
        return renderTopicList({
          route,
          title: routeFallbackTitle(route),
          topics,
          page: 1,
          hasNext: false,
          showBoard: true
        });
      }
      case 'newTopics': {
        const from = (route.page - 1) * listSize;
        const page = await this.client.getNewTopics(from, listSize);
        return renderTopicList({
          route,
          title: '新帖',
          topics: page.items,
          page: route.page,
          hasNext: page.items.length >= listSize,
          showBoard: true,
          emptyHint: '<!-- 暂时没有新帖 -->'
        });
      }
      case 'followed': {
        const from = (route.page - 1) * listSize;
        const page = await this.client.getFollowedTopics(from, listSize);
        return renderTopicList({
          route,
          title: '关注',
          topics: page.items,
          page: route.page,
          hasNext: page.items.length >= listSize,
          showBoard: true,
          emptyHint: '<!-- 还没有关注任何人或版面 -->'
        });
      }
      case 'recommended': {
        const topics = await this.client.getRecommendedTopics(listSize);
        return renderTopicList({
          route,
          title: '精选',
          subtitle: '每次刷新都会换一批',
          topics,
          page: 1,
          hasNext: false,
          showBoard: true
        });
      }
      case 'favorites': {
        const from = (route.page - 1) * listSize;
        const page = await this.client.getFavoriteTopics(from, listSize);
        return renderTopicList({
          route,
          title: '收藏',
          topics: page.items,
          page: route.page,
          hasNext: page.items.length >= listSize,
          showBoard: true,
          emptyHint: '<!-- 收藏夹是空的 -->'
        });
      }
      case 'notifications': {
        const from = (route.page - 1) * listSize;
        const page = await this.client.getNotifications(route.type, from, listSize);
        return renderNotificationList({
          route,
          title: notificationTitle(route.type),
          items: page.items,
          page: route.page,
          hasNext: page.items.length >= listSize,
          pageSize: config.postPageSize
        });
      }
    }
  }

  private async renderTopicRoute(route: Extract<Route, { kind: 'topic' }>): Promise<RenderedDocument> {
    const size = config.postPageSize;
    const from = (route.page - 1) * size;
    const [topic, page] = await Promise.all([
      this.client.getTopic(route.topicId),
      this.client.getTopicPosts(route.topicId, from, size)
    ]);
    const posts: Post[] = page.items;
    return renderTopic({
      route,
      topic,
      posts,
      page: route.page,
      totalPages: totalTopicPages(topic, size)
    });
  }
}

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** 出错时也给一份长得像文档的东西，而不是弹一个显眼的错误框。 */
function errorDocument(route: Route, reason: string): RenderedDocument {
  const builder = new DocBuilder();
  builder.push(`# ${routeFallbackTitle(route)}`);
  builder.push(`<!-- 未能载入：${reason.replace(/-->/g, '- ->')} -->`);
  builder.blank();
  builder.push('<!-- alt+shift+r 重试；未登录时先执行命令「CC98: 登录」 -->');
  return finish(builder, route, routeFallbackTitle(route));
}

export function documentKey(route: Route): string {
  return `${SCHEME}:${routeKey(route)}`;
}
