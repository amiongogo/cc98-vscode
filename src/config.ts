import * as vscode from 'vscode';

export type PostActionStyle = 'codelens' | 'hover' | 'none';
export type ReplyContentType = 'markdown' | 'ubb';

const SECTION = 'cc98';

/**
 * CC98 所有分页接口都把 size 卡在 20，超了直接 400 invalid_from_or_size。
 * 在这里统一夹一次，免得某个调用点漏了、或者用户设置里留着旧的大数值。
 */
export const MAX_PAGE_SIZE = 20;

export function clampPageSize(value: number, fallback: number): number {
  const size = Math.floor(Number(value));
  if (!Number.isFinite(size) || size < 1) {
    return fallback;
  }
  return Math.min(size, MAX_PAGE_SIZE);
}

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

/** 去掉结尾斜杠，避免和以 `/` 开头的接口路径拼出双斜杠。 */
function trimSlash(value: string, fallback: string): string {
  const trimmed = (value || '').trim().replace(/\/+$/, '');
  return trimmed || fallback;
}

/**
 * 站点地址会被 `autoDetectEndpoints` 在启动时校正一次；校正结果只放在内存里，
 * 不写回设置，这样用户手动改过的配置不会被覆盖。
 */
let detectedApiBaseUrl: string | undefined;
let detectedOpenIdBaseUrl: string | undefined;

export function setDetectedEndpoints(api?: string, openId?: string): void {
  if (api) {
    detectedApiBaseUrl = trimSlash(api, '');
  }
  if (openId) {
    detectedOpenIdBaseUrl = trimSlash(openId, '');
  }
}

export const config = {
  get apiBaseUrl(): string {
    const explicit = trimSlash(cfg().get<string>('apiBaseUrl', ''), '');
    if (explicit && explicit !== 'https://api.cc98.org') {
      return explicit;
    }
    return detectedApiBaseUrl || explicit || 'https://api.cc98.org';
  },
  get openIdBaseUrl(): string {
    const explicit = trimSlash(cfg().get<string>('openIdBaseUrl', ''), '');
    if (explicit && explicit !== 'https://openid.cc98.org') {
      return explicit;
    }
    return detectedOpenIdBaseUrl || explicit || 'https://openid.cc98.org';
  },
  get webBaseUrl(): string {
    return trimSlash(cfg().get<string>('webBaseUrl', ''), 'https://www.cc98.org');
  },
  get autoDetectEndpoints(): boolean {
    return cfg().get<boolean>('autoDetectEndpoints', true);
  },
  get requestTimeout(): number {
    return cfg().get<number>('requestTimeout', 15000);
  },
  get topicFileNameTemplate(): string {
    return cfg().get<string>('fileNameTemplate.topic', 'notes/note-{topicId}.md');
  },
  get listFileNameTemplate(): string {
    return cfg().get<string>('fileNameTemplate.list', 'notes/index-{listId}.md');
  },
  get listPageSize(): number {
    return clampPageSize(cfg().get<number>('listPageSize', 20), 20);
  },
  get postPageSize(): number {
    return clampPageSize(cfg().get<number>('postPageSize', 10), 10);
  },
  get postActions(): PostActionStyle {
    return cfg().get<PostActionStyle>('postActions', 'codelens');
  },
  get showImages(): boolean {
    return cfg().get<boolean>('showImages', false);
  },
  get showSignature(): boolean {
    return cfg().get<boolean>('showSignature', false);
  },
  get replyContentType(): ReplyContentType {
    return cfg().get<ReplyContentType>('replyContentType', 'markdown');
  },
  get notifyAllReplier(): boolean {
    return cfg().get<boolean>('notifyAllReplier', false);
  },
  get restoreTabsOnStartup(): boolean {
    return cfg().get<boolean>('restoreTabsOnStartup', false);
  },
  get historyLimit(): number {
    return cfg().get<number>('historyLimit', 50);
  }
};

/**
 * CC98 站点把真正的接口地址放在 /static/config.json 里，正式环境还会再叠一层
 * config.Production.json。这里复刻同样的读取顺序，读不到就沉默回退。
 */
export async function detectEndpoints(): Promise<void> {
  if (!config.autoDetectEndpoints) {
    return;
  }
  const base = config.webBaseUrl;
  const merged: Record<string, unknown> = {};
  for (const name of ['config.json', 'config.Production.json']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.requestTimeout);
      try {
        const response = await fetch(`${base}/static/${name}`, { signal: controller.signal });
        if (!response.ok) {
          continue;
        }
        Object.assign(merged, (await response.json()) as Record<string, unknown>);
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // 探测失败不是错误：可能不在校园网，也可能站点改了结构。
    }
  }
  const api = typeof merged.apiUrl === 'string' ? merged.apiUrl : undefined;
  const openId = typeof merged.openIdUrl === 'string' ? merged.openIdUrl : undefined;
  setDetectedEndpoints(api, openId);
}
