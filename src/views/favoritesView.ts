import * as vscode from 'vscode';
import { Cc98Client } from '../api/client';
import { config } from '../config';
import { Route } from '../model/route';
import { UriFactory } from '../model/uri';
import { formatCompact } from '../util/time';

export interface FavoriteNode {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  route?: Route;
}

/** 收藏夹。数据来自 CC98 自己的收藏，不在本地留任何浏览痕迹。 */
export class Cc98FavoritesProvider implements vscode.TreeDataProvider<FavoriteNode> {
  private readonly changeEmitter = new vscode.EventEmitter<FavoriteNode | undefined>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  constructor(
    private readonly client: Cc98Client,
    private readonly uris: UriFactory,
    private readonly isSignedIn: () => boolean
  ) {}

  refresh(): void {
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: FavoriteNode): vscode.TreeItem {
    const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    item.id = node.id;
    item.description = node.description;
    item.tooltip = node.tooltip ?? node.label;
    if (node.route) {
      item.resourceUri = this.uris.uriFor(node.route);
      item.iconPath = vscode.ThemeIcon.File;
      item.label = node.label;
      item.command = { command: 'cc98.open', title: '打开', arguments: [node.route] };
    }
    return item;
  }

  async getChildren(node?: FavoriteNode): Promise<FavoriteNode[]> {
    if (node) {
      return [];
    }
    if (!this.isSignedIn()) {
      return [{ id: 'fav:anonymous', label: '(未登录)' }];
    }
    try {
      const page = await this.client.getFavoriteTopics(0, config.listPageSize);
      if (!page.items.length) {
        return [{ id: 'fav:empty', label: '(收藏夹是空的)' }];
      }
      return page.items.map(topic => ({
        id: `fav:${topic.id}`,
        label: topic.title,
        description: [topic.boardName, formatCompact(topic.lastPostTime || topic.time)].filter(Boolean).join(' · '),
        tooltip: topic.title,
        route: { kind: 'topic' as const, topicId: topic.id, page: 1 }
      }));
    } catch (error) {
      return [{
        id: 'fav:error',
        label: '(读取失败)',
        description: error instanceof Error ? error.message : String(error)
      }];
    }
  }
}
