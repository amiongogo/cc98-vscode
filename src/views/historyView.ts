import * as vscode from 'vscode';
import { Cc98Client } from '../api/client';
import { config } from '../config';
import { BrowseHistory } from '../history';
import { Route } from '../model/route';
import { UriFactory } from '../model/uri';
import { formatCompact } from '../util/time';

export interface HistoryNode {
  kind: 'group' | 'item';
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  route?: Route;
  group?: 'recent' | 'favorites';
}

/** 「最近与收藏」：最近是本地记录，收藏走 CC98 的收藏夹接口。 */
export class Cc98HistoryProvider implements vscode.TreeDataProvider<HistoryNode> {
  private readonly changeEmitter = new vscode.EventEmitter<HistoryNode | undefined>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  constructor(
    private readonly client: Cc98Client,
    private readonly uris: UriFactory,
    private readonly history: BrowseHistory,
    private readonly isSignedIn: () => boolean
  ) {}

  refresh(): void {
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: HistoryNode): vscode.TreeItem {
    const collapsible = node.kind === 'group'
      ? vscode.TreeItemCollapsibleState.Expanded
      : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(node.label, collapsible);
    item.id = node.id;
    item.description = node.description;
    item.tooltip = node.tooltip ?? node.label;
    if (node.kind === 'group') {
      item.iconPath = vscode.ThemeIcon.Folder;
    } else if (node.route) {
      item.resourceUri = this.uris.uriFor(node.route);
      item.iconPath = vscode.ThemeIcon.File;
      item.label = node.label;
      item.command = { command: 'cc98.open', title: '打开', arguments: [node.route] };
    }
    return item;
  }

  async getChildren(node?: HistoryNode): Promise<HistoryNode[]> {
    if (!node) {
      const groups: HistoryNode[] = [{ kind: 'group', id: 'history:recent', label: '最近浏览', group: 'recent' }];
      if (this.isSignedIn()) {
        groups.push({ kind: 'group', id: 'history:favorites', label: '收藏', group: 'favorites' });
      }
      return groups;
    }
    if (node.group === 'recent') {
      const entries = this.history.list();
      if (!entries.length) {
        return [{ kind: 'item', id: 'history:recent:empty', label: '(还没有记录)' }];
      }
      return entries.map((entry, index) => ({
        kind: 'item' as const,
        id: `history:recent:${index}`,
        label: entry.title || '(无标题)',
        description: formatCompact(new Date(entry.at).toISOString()),
        route: entry.route
      }));
    }
    if (node.group === 'favorites') {
      try {
        const page = await this.client.getFavoriteTopics(0, Math.min(config.listPageSize, 20));
        if (!page.items.length) {
          return [{ kind: 'item', id: 'history:fav:empty', label: '(收藏夹是空的)' }];
        }
        return page.items.map(topic => ({
          kind: 'item' as const,
          id: `history:fav:${topic.id}`,
          label: topic.title,
          description: [topic.boardName, formatCompact(topic.lastPostTime || topic.time)].filter(Boolean).join(' · '),
          route: { kind: 'topic' as const, topicId: topic.id, page: 1 }
        }));
      } catch (error) {
        return [{
          kind: 'item',
          id: 'history:fav:error',
          label: '(读取失败)',
          description: error instanceof Error ? error.message : String(error)
        }];
      }
    }
    return [];
  }
}
