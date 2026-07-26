import * as vscode from 'vscode';
import { Cc98Client } from '../api/client';
import { NotificationKind, Route, notificationTitle } from '../model/route';
import { UriFactory } from '../model/uri';
import { config } from '../config';
import { formatCompact } from '../util/time';

const KINDS: NotificationKind[] = ['reply', 'at', 'system'];

/** 未读数的字段名各版本不一致，能匹配上就用，匹配不上就不显示角标。 */
const UNREAD_FIELDS: Record<NotificationKind, string[]> = {
  reply: ['replyCount', 'reply'],
  at: ['atCount', 'at'],
  system: ['systemCount', 'system', 'messageCount']
};

export interface NotificationNode {
  kind: 'group' | 'item';
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  route?: Route;
  group?: NotificationKind;
  unread?: boolean;
}

export class Cc98NotificationProvider implements vscode.TreeDataProvider<NotificationNode> {
  private readonly changeEmitter = new vscode.EventEmitter<NotificationNode | undefined>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  private unread: Record<string, number> = {};

  constructor(private readonly client: Cc98Client, private readonly uris: UriFactory) {}

  refresh(): void {
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: NotificationNode): vscode.TreeItem {
    const collapsible = node.kind === 'group'
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(node.label, collapsible);
    item.id = node.id;
    item.description = node.description;
    item.tooltip = node.tooltip ?? node.label;
    if (node.kind === 'group') {
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = `cc98.inbox.${node.group}`;
    } else if (node.route) {
      item.resourceUri = this.uris.uriFor(node.route);
      item.iconPath = vscode.ThemeIcon.File;
      item.label = node.label;
      item.command = { command: 'cc98.open', title: '打开', arguments: [node.route] };
    }
    return item;
  }

  async getChildren(node?: NotificationNode): Promise<NotificationNode[]> {
    if (!node) {
      this.unread = await this.client.getUnreadCount().catch(() => ({}));
      return KINDS.map(kind => ({
        kind: 'group' as const,
        id: `inbox:${kind}`,
        label: notificationTitle(kind),
        group: kind,
        description: this.unreadLabel(kind)
      }));
    }
    if (node.kind !== 'group' || !node.group) {
      return [];
    }
    const group = node.group;
    try {
      const page = await this.client.getNotifications(group, 0, 15);
      if (!page.items.length) {
        return [{ kind: 'item', id: `${node.id}:empty`, label: '(没有新的提醒)' }];
      }
      const isSystem = group === 'system';
      return page.items.map((item, index) => {
        // 楼层从 1 开始，所以是 ceil(floor / size) 而不是 ceil((floor+1) / size)。
        const topicPage = item.floor > 0 ? Math.max(1, Math.ceil(item.floor / config.postPageSize)) : 1;
        const label = (isSystem ? item.content || item.title : item.title || item.content) || '(无标题)';
        return {
          kind: 'item' as const,
          id: `${node.id}:${item.id || index}`,
          label: `${item.isRead ? '' : '● '}${label.replace(/\s+/g, ' ').trim()}`,
          description: [isSystem ? item.title : item.userName, formatCompact(item.time)].filter(Boolean).join(' · '),
          tooltip: item.content || label,
          unread: !item.isRead,
          ...(item.topicId ? { route: { kind: 'topic' as const, topicId: item.topicId, page: topicPage } } : {})
        };
      });
    } catch (error) {
      return [{
        kind: 'item',
        id: `${node.id}:error`,
        label: '(读取失败)',
        description: error instanceof Error ? error.message : String(error)
      }];
    }
  }

  private unreadLabel(kind: NotificationKind): string | undefined {
    for (const field of UNREAD_FIELDS[kind]) {
      const value = this.unread[field];
      if (typeof value === 'number' && value > 0) {
        return String(value);
      }
    }
    return undefined;
  }
}
