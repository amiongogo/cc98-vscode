import * as vscode from 'vscode';
import { ApiError, Cc98Client } from './api/client';
import { Auth } from './api/auth';
import { LikeAction } from './api/types';
import { config, detectEndpoints } from './config';
import { DocumentStore } from './documents';
import { createLog, logInfo, logWarn, showLog } from './log';
import { createWebvpnCookie, hasWebvpnRoute, setWebvpnCookie, webvpnCookie } from './webvpn';
import { Route, parseWebPath, routeToWebPath } from './model/route';
import { SCHEME, UriFactory, isCc98Uri, routeOf } from './model/uri';
import { Navigator } from './navigation';
import { Cc98CodeLensProvider, Cc98HoverProvider, Cc98LinkProvider, anchorAtCursor } from './providers';
import { PostAnchor, RenderedDocument } from './render/document';
import { totalTopicPages } from './render/topic';
import { Cc98FavoritesProvider } from './views/favoritesView';
import { Cc98NotificationProvider } from './views/notificationsView';
import { Cc98ReplyViewProvider } from './views/replyView';
import { Cc98TreeProvider } from './views/treeView';

const WEBVPN_COOKIE_KEY = 'cc98.webvpnCookie';

/**
 * 刻意保持同步到「命令全部注册完」为止。之前在这里 await 读 SecretStorage，
 * 一旦它 reject，activate 直接抛出、所有命令都没注册，而命令面板照样从
 * manifest 里读到条目 —— 表现为「命令存在但 command not found」。
 * 异步初始化统一挪到最后的 bootstrap()，且每一步都不许把异常漏出去。
 */
export function activate(context: vscode.ExtensionContext): void {
  createLog(context);
  logInfo(`激活 ${context.extension.packageJSON.name} ${context.extension.packageJSON.version}`);

  const auth = new Auth(context.secrets, context.globalState);
  const client = new Cc98Client(auth);
  const uris = new UriFactory(context.globalState);
  const store = new DocumentStore(client, uris);
  const navigator = new Navigator(store, uris);

  const linkProvider = new Cc98LinkProvider(store, uris);
  const codeLensProvider = new Cc98CodeLensProvider(store);
  const hoverProvider = new Cc98HoverProvider(store);

  const tree = new Cc98TreeProvider(client, uris, () => auth.isSignedIn);
  const notifications = new Cc98NotificationProvider(client, uris);
  const favoritesView = new Cc98FavoritesProvider(client, uris, () => auth.isSignedIn);
  const reply = new Cc98ReplyViewProvider(client, context.globalState, async topicId => {
    await afterReply(topicId);
  });

  const selector: vscode.DocumentSelector = { scheme: SCHEME };

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, store),
    vscode.languages.registerDocumentLinkProvider(selector, linkProvider),
    vscode.languages.registerCodeLensProvider(selector, codeLensProvider),
    vscode.languages.registerHoverProvider(selector, hoverProvider),
    vscode.window.registerTreeDataProvider('cc98.tree', tree),
    vscode.window.registerTreeDataProvider('cc98.notifications', notifications),
    vscode.window.registerTreeDataProvider('cc98.favorites', favoritesView),
    vscode.window.registerWebviewViewProvider(Cc98ReplyViewProvider.viewType, reply)
  );

  auth.onDidChange(() => {
    void setSignedInContext().then(() => {
      store.invalidateAll();
      tree.refresh();
      notifications.refresh();
      favoritesView.refresh();
    });
  });

  // ---------- 生命周期 ----------

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => syncReplyTarget()),
    store.onDidRender(rendered => {
      syncReplyTarget(rendered);
      codeLensProvider.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('cc98.postActions')) {
        codeLensProvider.refresh();
      }
      if (event.affectsConfiguration('cc98.showImages')
        || event.affectsConfiguration('cc98.listPageSize')
        || event.affectsConfiguration('cc98.postPageSize')
        || event.affectsConfiguration('cc98.showSignature')
        || event.affectsConfiguration('cc98.webvpn')) {
        store.invalidateAll();
        tree.refresh();
        notifications.refresh();
        favoritesView.refresh();
      }
    })
  );

  // ---------- 辅助 ----------

  async function setSignedInContext(): Promise<void> {
    const signedIn = auth.isSignedIn || (await auth.hasCredentials());
    await vscode.commands.executeCommand('setContext', 'cc98.signedIn', signedIn);
  }

  /** 命令注册完之后才跑，且每一步都自己吞异常。 */
  async function bootstrap(): Promise<void> {
    try {
      setWebvpnCookie((await context.secrets.get(WEBVPN_COOKIE_KEY)) ?? '');
      if (webvpnCookie() && !hasWebvpnRoute()) {
        logWarn('webvpn 凭据缺少 route：请重新设置并粘贴完整 Cookie 行，否则请求会时好时坏');
      }
    } catch (error) {
      logWarn(`读取 webvpn 凭据失败：${describe(error)}`);
    }
    try {
      await vscode.commands.executeCommand('setContext', 'cc98.active', true);
      await setSignedInContext();
    } catch (error) {
      logWarn(`设置上下文失败：${describe(error)}`);
    }
    if (!config.restoreTabsOnStartup) {
      try {
        await closeCc98Tabs();
      } catch (error) {
        logWarn(`清理遗留标签失败：${describe(error)}`);
      }
    }
    void detectEndpoints();
    logInfo('初始化完成');
  }

  function syncReplyTarget(rendered?: RenderedDocument): void {
    const uri = navigator.activeUri();
    const doc = rendered && uri && uris.uriFor(rendered.route).toString() === uri.toString()
      ? rendered
      : uri
        ? store.peek(uri)
        : undefined;
    if (doc?.route.kind === 'topic' && doc.topicId) {
      reply.setTarget({ topicId: doc.topicId, title: doc.title });
    } else {
      reply.setTarget(undefined);
    }
  }

  /**
   * 发完回复跳到最后一页 —— 在第 1 页回复时，新楼层通常不在当前页，
   * 只刷新当前页会让人以为没发出去。
   */
  async function afterReply(topicId: number): Promise<void> {
    try {
      const topic = await client.getTopic(topicId);
      const route: Route = { kind: 'topic', topicId, page: totalTopicPages(topic, config.postPageSize) };
      store.invalidate(uris.uriFor(route));
      await navigator.open(route);
    } catch {
      const uri = navigator.activeUri();
      const route = uri ? routeOf(uri) : undefined;
      if (route?.kind === 'topic' && route.topicId === topicId) {
        await navigator.refresh(uri);
      }
    }
  }

  async function requireSignIn(): Promise<boolean> {
    if (auth.isSignedIn || (await auth.hasCredentials())) {
      return true;
    }
    const choice = await vscode.window.showInformationMessage('这个操作需要先登录 CC98。', '登录');
    if (choice === '登录') {
      await signIn();
      return auth.isSignedIn;
    }
    return false;
  }

  async function signIn(): Promise<void> {
    const userName = await vscode.window.showInputBox({
      title: 'CC98 登录',
      prompt: '用户名',
      value: auth.userName ?? '',
      ignoreFocusOut: true
    });
    if (!userName) {
      return;
    }
    const password = await vscode.window.showInputBox({
      title: 'CC98 登录',
      prompt: '密码（只用于换取令牌，不会保存）',
      password: true,
      ignoreFocusOut: true
    });
    if (!password) {
      return;
    }
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: '正在登录…' },
        () => auth.signIn(userName, password)
      );
      vscode.window.setStatusBarMessage(`已登录：${userName}`, 3000);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }

  /** 取出某一层的正文，用来生成引用。 */
  function quoteFor(uri: vscode.Uri, anchor: PostAnchor): string {
    const rendered = store.peek(uri);
    if (!rendered) {
      return '';
    }
    const lines = rendered.text.split('\n');
    const next = rendered.posts
      .map(item => item.line)
      .filter(line => line > anchor.line)
      .sort((a, b) => a - b)[0] ?? lines.length;
    const body = lines
      .slice(anchor.line + 1, next)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('<!--'))
      .join(' ')
      .slice(0, 200);
    const head = `#${anchor.floor} ${anchor.userName}`;
    if (config.replyContentType === 'ubb') {
      return `[quote][b]${head}[/b]\n${body}[/quote]\n`;
    }
    return `> ${head}\n> ${body.replace(/\n/g, ' ')}\n\n`;
  }

  async function resolveAnchor(args: unknown[]): Promise<{ uri: vscode.Uri; anchor: PostAnchor } | undefined> {
    const [rawUri, rawPostId] = args;
    if (typeof rawUri === 'string' && typeof rawPostId === 'number') {
      const uri = vscode.Uri.parse(rawUri);
      const anchor = store.peek(uri)?.posts.find(item => item.postId === rawPostId);
      if (anchor) {
        return { uri, anchor };
      }
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isCc98Uri(editor.document.uri)) {
      return undefined;
    }
    const anchor = anchorAtCursor(store, editor);
    return anchor ? { uri: editor.document.uri, anchor } : undefined;
  }

  async function vote(state: 1 | 2, args: unknown[]): Promise<void> {
    if (!(await requireSignIn())) {
      return;
    }
    const found = await resolveAnchor(args);
    if (!found) {
      vscode.window.setStatusBarMessage('把光标放到某一层上再试', 2000);
      return;
    }
    // 已经是这个态度时再点一次表示取消（服务端用 3 表示取消，重复提交同一值会 403）。
    const action: LikeAction = found.anchor.likeState === state ? 3 : state;
    try {
      const next = await client.setLikeState(found.anchor.postId, action);
      store.patchPost(found.uri, found.anchor.postId, next);
      codeLensProvider.refresh();
      const verb = action === 3 ? '已取消' : action === 1 ? '已赞' : '已踩';
      vscode.window.setStatusBarMessage(`${verb} · 赞 ${next.likeCount} · 踩 ${next.dislikeCount}`, 2000);
    } catch (error) {
      void vscode.window.showWarningMessage(describe(error));
    }
  }

  async function closeCc98Tabs(): Promise<void> {
    const tabs = vscode.window.tabGroups.all
      .flatMap(group => group.tabs)
      .filter(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.scheme === SCHEME);
    if (tabs.length) {
      await vscode.window.tabGroups.close(tabs, true);
    }
  }

  // ---------- 命令 ----------

  const register = (id: string, handler: (...args: any[]) => unknown) => {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  };

  register('cc98.logIn', signIn);
  register('cc98.logOut', async () => {
    await auth.signOut();
    await closeCc98Tabs();
    vscode.window.setStatusBarMessage('已退出登录', 2000);
  });

  register('cc98.open', async (target: Route | string) => {
    const route = typeof target === 'string' ? parseWebPath(target) : target;
    if (!route) {
      void vscode.window.showWarningMessage('无法识别的链接');
      return;
    }
    await navigator.open(route);
  });

  register('cc98.openHome', () => navigator.open({ kind: 'hot', span: 'daily' }));
  register('cc98.openNewTopics', async () => {
    if (await requireSignIn()) {
      await navigator.open({ kind: 'newTopics', page: 1 });
    }
  });
  register('cc98.openBoards', () => navigator.open({ kind: 'boards' }));
  register('cc98.openFollowed', async () => {
    if (await requireSignIn()) {
      await navigator.open({ kind: 'followed', page: 1 });
    }
  });
  register('cc98.openRecommended', () => navigator.open({ kind: 'recommended' }));
  register('cc98.openFavorites', async () => {
    if (await requireSignIn()) {
      await navigator.open({ kind: 'favorites', page: 1 });
    }
  });

  register('cc98.goto', async () => {
    const input = await vscode.window.showInputBox({
      title: '跳转',
      prompt: '帖子编号、版面编号（b459）或 CC98 链接',
      ignoreFocusOut: true
    });
    if (!input) {
      return;
    }
    const trimmed = input.trim();
    const board = trimmed.match(/^b(\d+)$/i);
    const route = board
      ? ({ kind: 'board', boardId: Number(board[1]), page: 1 } as Route)
      : /^\d+$/.test(trimmed)
        ? ({ kind: 'topic', topicId: Number(trimmed), page: 1 } as Route)
        : parseWebPath(trimmed);
    if (!route) {
      void vscode.window.showWarningMessage('没看懂这个地址');
      return;
    }
    await navigator.open(route);
  });

  // Ctrl+点击链接是主路径；这条命令是不依赖编辑器链接行为的兜底。
  register('cc98.openAtCursor', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isCc98Uri(editor.document.uri)) {
      return;
    }
    const rendered = store.peek(editor.document.uri);
    const position = editor.selection.active;
    const onLine = (rendered?.links ?? []).filter(link => link.line === position.line);
    const target = onLine.find(link => position.character >= link.start && position.character <= link.end)
      ?? onLine.find(link => link.start >= position.character)
      ?? onLine[0];
    if (!target) {
      vscode.window.setStatusBarMessage('这一行没有链接', 1500);
      return;
    }
    await navigator.open(target.route);
  });

  register('cc98.back', () => navigator.goBack());
  register('cc98.forward', () => navigator.goForward());
  register('cc98.refresh', async () => {
    await navigator.refresh();
    codeLensProvider.refresh();
  });
  register('cc98.nextPage', () => navigator.turnPage(1));
  register('cc98.prevPage', () => navigator.turnPage(-1));

  register('cc98.like', (...args: unknown[]) => vote(1, args));
  register('cc98.dislike', (...args: unknown[]) => vote(2, args));
  register('cc98.quote', async (...args: unknown[]) => {
    const found = await resolveAnchor(args);
    if (!found) {
      vscode.window.setStatusBarMessage('把光标放到某一层上再试', 2000);
      return;
    }
    await reply.insertQuote(quoteFor(found.uri, found.anchor));
  });
  register('cc98.replyFocus', () => reply.focus());

  register('cc98.toggleFavorite', async () => {
    if (!(await requireSignIn())) {
      return;
    }
    const route = navigator.activeRoute();
    if (route?.kind !== 'topic') {
      vscode.window.setStatusBarMessage('先打开一个帖子', 2000);
      return;
    }
    try {
      const favorited = await client.isFavorite(route.topicId).catch(() => false);
      if (favorited) {
        await client.removeFavorite(route.topicId);
        vscode.window.setStatusBarMessage('已取消收藏', 2000);
      } else {
        await client.addFavorite(route.topicId);
        vscode.window.setStatusBarMessage('已收藏', 2000);
      }
      favoritesView.refresh();
    } catch (error) {
      void vscode.window.showWarningMessage(describe(error));
    }
  });

  register('cc98.openInBrowser', async () => {
    const route = navigator.activeRoute();
    if (!route) {
      return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(`${config.webBaseUrl}${routeToWebPath(route)}`));
  });

  register('cc98.panic', async () => {
    await closeCc98Tabs();
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
  });

  register('cc98.tree.refresh', () => tree.refresh());
  register('cc98.tree.addBoard', async () => {
    if (!(await requireSignIn())) {
      return;
    }
    const input = await vscode.window.showInputBox({ title: '关注版面', prompt: '版面编号', ignoreFocusOut: true });
    const boardId = Number((input ?? '').trim());
    if (!Number.isFinite(boardId) || boardId <= 0) {
      return;
    }
    try {
      await client.addCustomBoard(boardId);
      tree.refresh();
    } catch (error) {
      void vscode.window.showWarningMessage(describe(error));
    }
  });
  register('cc98.tree.removeBoard', async (node?: { boardId?: number }) => {
    if (!node?.boardId || !(await requireSignIn())) {
      return;
    }
    try {
      await client.removeCustomBoard(node.boardId);
      tree.refresh();
    } catch (error) {
      void vscode.window.showWarningMessage(describe(error));
    }
  });

  register('cc98.notifications.refresh', () => notifications.refresh());
  register('cc98.notifications.markAllRead', async () => {
    if (!(await requireSignIn())) {
      return;
    }
    await Promise.all(
      (['reply', 'at', 'system'] as const).map(kind => client.markNotificationsRead(kind).catch(() => undefined))
    );
    notifications.refresh();
  });

  register('cc98.favorites.refresh', () => favoritesView.refresh());
  register('cc98.showLog', () => showLog());

  register('cc98.toggleImages', async () => {
    const next = !config.showImages;
    await vscode.workspace.getConfiguration('cc98').update('showImages', next, vscode.ConfigurationTarget.Global);
    store.invalidateAll();
    await navigator.refresh();
    vscode.window.setStatusBarMessage(next ? '已开启图片（在预览里才看得到）' : '已关闭图片', 2500);
  });

  register('cc98.showPreview', async () => {
    // 源码视图不渲染图片，要看图只能开内置 Markdown 预览。
    if (!isCc98Uri(vscode.window.activeTextEditor?.document.uri)) {
      vscode.window.setStatusBarMessage('先打开一个文档', 2000);
      return;
    }
    if (!config.showImages) {
      const choice = await vscode.window.showInformationMessage('当前是无图模式，预览里不会有图片。', '开启图片并预览', '仅预览');
      if (choice === '开启图片并预览') {
        await vscode.commands.executeCommand('cc98.toggleImages');
      } else if (!choice) {
        return;
      }
    }
    await vscode.commands.executeCommand('markdown.showPreviewToSide');
  });

  register('cc98.setWebvpnCookie', async () => {
    const ticket = await vscode.window.showInputBox({
      title: 'webvpn ticket',
      prompt: '粘贴 wengine_vpn_ticketwebvpn_zju_edu_cn 的值（留空则清除凭据）',
      password: true,
      ignoreFocusOut: true
    });
    if (ticket === undefined) {
      return;
    }
    if (!ticket.trim()) {
      await context.secrets.delete(WEBVPN_COOKIE_KEY);
      setWebvpnCookie('');
      store.invalidateAll();
      vscode.window.setStatusBarMessage('已清除 webvpn 凭据', 2500);
      return;
    }
    const route = await vscode.window.showInputBox({
      title: 'webvpn route',
      prompt: '粘贴 route 的值（与 ticket 同属 webvpn.zju.edu.cn 的 Cookie）',
      password: true,
      ignoreFocusOut: true
    });
    if (route === undefined) {
      return;
    }
    const cookie = createWebvpnCookie(ticket, route);
    if (!cookie) {
      void vscode.window.showWarningMessage('ticket 和 route 都不能为空。');
      return;
    }
    await context.secrets.store(WEBVPN_COOKIE_KEY, cookie);
    setWebvpnCookie(cookie);
    store.invalidateAll();
    vscode.window.setStatusBarMessage('已保存 webvpn 凭据', 2500);
  });

  register('cc98.toggleWebvpn', async () => {
    const next = !config.webvpnEnabled;
    await vscode.workspace.getConfiguration('cc98').update('webvpn.enabled', next, vscode.ConfigurationTarget.Global);
    store.invalidateAll();
    tree.refresh();
    notifications.refresh();
    favoritesView.refresh();
    await navigator.refresh();
    const credentialHint = next && !webvpnCookie() ? '；还需设置 webvpn 凭据' : '';
    vscode.window.setStatusBarMessage(`已${next ? '开启' : '关闭'} webvpn${credentialHint}`, 3000);
  });

  register('cc98.testConnection', async () => {
    showLog();
    logInfo('---- 连接自检 ----');
    const webvpnState = !webvpnCookie() ? '未设置' : hasWebvpnRoute() ? '已设置' : '不完整：缺少 route';
    logInfo(`webvpn ${config.webvpnEnabled ? `开启（凭据${webvpnState}）` : '关闭'}`);
    logInfo(`openId  ${config.openIdBaseUrl}`);
    logInfo(`api     ${config.apiBaseUrl}`);
    const checks: Array<[string, () => Promise<unknown>]> = [
      ['版面列表 /board/all', () => client.getBoardCategories()],
      ['今日十大 /config/index', () => client.getHotTopics('daily')],
      ['本周热门 /topic/hot-weekly', () => client.getHotTopics('weekly')],
      ['我 /me', () => client.getMe()]
    ];
    const failures: string[] = [];
    for (const [name, run] of checks) {
      try {
        const value = await run();
        logInfo(`OK   ${name}${Array.isArray(value) ? ` (${value.length} 条)` : ''}`);
      } catch (error) {
        logWarn(`FAIL ${name}  ${describe(error)}`);
        failures.push(name);
      }
    }
    logInfo(`---- 自检结束：失败 ${failures.length} / ${checks.length} ----`);
    if (failures.length) {
      void vscode.window.showWarningMessage(`自检失败 ${failures.length} 项，详情见输出面板。`);
    } else {
      vscode.window.setStatusBarMessage('自检全部通过', 3000);
    }
  });

  syncReplyTarget();
  logInfo(`已注册命令，开始异步初始化`);
  void bootstrap();
}

export function deactivate(): void {
  // 没有需要显式释放的资源：全部挂在 context.subscriptions 上。
}

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
