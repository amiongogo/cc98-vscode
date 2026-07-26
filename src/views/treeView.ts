import * as vscode from 'vscode';
import { Cc98Client } from '../api/client';
import { Board } from '../api/types';
import { HOT_SPANS, Route, hotTitle } from '../model/route';
import { UriFactory } from '../model/uri';

type NodeKind = 'group' | 'category' | 'board' | 'page';

export interface TreeNode {
  kind: NodeKind;
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  route?: Route;
  boardId?: number;
  children?: TreeNode[];
  /** category 节点延迟展开时用。 */
  loader?: () => Promise<TreeNode[]>;
}

/**
 * 侧边栏挂在资源管理器里，分区当文件夹、版面/榜单当 .md 文件，
 * 整体看上去就是一个普通文档工程的目录树。
 */
export class Cc98TreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly changeEmitter = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  private categoriesCache: TreeNode[] | undefined;
  private customBoardsCache: TreeNode[] | undefined;

  constructor(
    private readonly client: Cc98Client,
    private readonly uris: UriFactory,
    private readonly isSignedIn: () => boolean
  ) {}

  refresh(): void {
    this.categoriesCache = undefined;
    this.customBoardsCache = undefined;
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const collapsible = node.kind === 'group' || node.kind === 'category'
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(node.label, collapsible);
    item.id = node.id;
    if (node.description) {
      item.description = node.description;
    }
    item.tooltip = node.tooltip ?? node.label;
    if (collapsible === vscode.TreeItemCollapsibleState.None && node.route) {
      item.resourceUri = this.uris.uriFor(node.route);
      item.iconPath = vscode.ThemeIcon.File;
      item.label = node.label;
      item.command = { command: 'cc98.open', title: '打开', arguments: [node.route] };
    } else {
      item.iconPath = vscode.ThemeIcon.Folder;
    }
    if (node.kind === 'board' && node.boardId) {
      item.contextValue = node.id.startsWith('custom:') ? 'cc98.customBoard' : 'cc98.board';
    }
    return item;
  }

  async getChildren(node?: TreeNode): Promise<TreeNode[]> {
    if (!node) {
      return this.roots();
    }
    if (node.children) {
      return node.children;
    }
    if (node.loader) {
      try {
        return await node.loader();
      } catch (error) {
        return [{
          kind: 'page',
          id: `${node.id}:error`,
          label: '(读取失败)',
          description: error instanceof Error ? error.message : String(error)
        }];
      }
    }
    return [];
  }

  private roots(): TreeNode[] {
    const nodes: TreeNode[] = [
      {
        kind: 'group',
        id: 'group:hot',
        label: '热门',
        children: HOT_SPANS.map(span => ({
          kind: 'page' as const,
          id: `hot:${span}`,
          label: hotTitle(span),
          route: { kind: 'hot' as const, span }
        }))
      }
    ];

    if (this.isSignedIn()) {
      nodes.push(
        { kind: 'page', id: 'new-topics', label: '新帖', route: { kind: 'newTopics', page: 1 } },
        { kind: 'page', id: 'followed', label: '关注', route: { kind: 'followed', page: 1 } },
        { kind: 'page', id: 'favorites', label: '收藏', route: { kind: 'favorites', page: 1 } }
      );
      nodes.push({
        kind: 'group',
        id: 'group:custom',
        label: '我的版面',
        loader: () => this.customBoards()
      });
    }

    nodes.push({ kind: 'page', id: 'recommended', label: '精选', route: { kind: 'recommended' } });
    nodes.push({
      kind: 'group',
      id: 'group:boards',
      label: '全部版面',
      loader: () => this.categories()
    });
    return nodes;
  }

  private async categories(): Promise<TreeNode[]> {
    if (!this.categoriesCache) {
      const categories = await this.client.getBoardCategories();
      this.categoriesCache = categories.map(category => ({
        kind: 'category' as const,
        id: `category:${category.id}:${category.name}`,
        label: category.name,
        description: `${category.boards.length}`,
        children: category.boards.map(board => this.boardNode(board, 'all'))
      }));
    }
    return this.categoriesCache;
  }

  private async customBoards(): Promise<TreeNode[]> {
    if (!this.customBoardsCache) {
      const ids = await this.client.getCustomBoards();
      if (!ids.length) {
        return [{ kind: 'page', id: 'custom:empty', label: '(还没有关注版面)' }];
      }
      const boards = await Promise.all(ids.map(id => this.client.getBoard(id).catch(() => undefined)));
      this.customBoardsCache = boards
        .filter((board): board is Board => Boolean(board?.id))
        .map(board => this.boardNode(board, 'custom'));
    }
    return this.customBoardsCache;
  }

  private boardNode(board: Board, scope: 'all' | 'custom'): TreeNode {
    return {
      kind: 'board',
      id: `${scope}:board:${board.id}`,
      label: board.name,
      description: board.todayCount ? `+${board.todayCount}` : undefined,
      tooltip: board.description || board.name,
      boardId: board.id,
      route: { kind: 'board', boardId: board.id, page: 1 }
    };
  }
}
