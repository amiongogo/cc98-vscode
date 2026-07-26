import * as vscode from 'vscode';
import { Cc98Client } from '../api/client';
import { config } from '../config';

const DRAFTS_KEY = 'cc98.replyDrafts';

export interface ReplyTarget {
  topicId: number;
  title: string;
}

interface DraftMap {
  [topicId: string]: string;
}

/**
 * 侧边栏回复框。刻意做得像一个普通的「批注」面板：没有论坛配色，
 * 全部用 VSCode 主题变量，折叠起来就是资源管理器里的一个小节。
 */
export class Cc98ReplyViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'cc98.reply';

  private view: vscode.WebviewView | undefined;
  private target: ReplyTarget | undefined;
  private drafts: DraftMap;

  constructor(
    private readonly client: Cc98Client,
    private readonly memento: vscode.Memento,
    private readonly onSent: (topicId: number) => Promise<void>
  ) {
    this.drafts = memento.get<DraftMap>(DRAFTS_KEY, {});
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage(message => this.handle(message));
    view.onDidDispose(() => {
      this.view = undefined;
    });
    this.postContext();
  }

  setTarget(target: ReplyTarget | undefined): void {
    if (this.target?.topicId === target?.topicId) {
      return;
    }
    this.target = target;
    this.postContext();
  }

  async focus(): Promise<void> {
    await vscode.commands.executeCommand('cc98.reply.focus');
    this.view?.show?.(true);
    this.post({ type: 'focus' });
  }

  /** 把引用文本插到草稿开头，并把焦点交给输入框。 */
  async insertQuote(text: string): Promise<void> {
    if (!this.target) {
      return;
    }
    const existing = this.drafts[String(this.target.topicId)] ?? '';
    const next = existing.startsWith(text) ? existing : `${text}${existing}`;
    await this.setDraft(this.target.topicId, next);
    await this.focus();
    this.post({ type: 'value', value: next });
  }

  private async handle(message: { type?: string; value?: string; anonymous?: boolean; notifyAll?: boolean }): Promise<void> {
    switch (message?.type) {
      case 'ready':
        this.postContext();
        return;
      case 'draft':
        if (this.target) {
          await this.setDraft(this.target.topicId, message.value ?? '');
        }
        return;
      case 'send':
        await this.send(message.value ?? '', Boolean(message.anonymous), Boolean(message.notifyAll));
        return;
      default:
        return;
    }
  }

  private async send(content: string, anonymous: boolean, notifyAll: boolean): Promise<void> {
    const target = this.target;
    if (!target) {
      this.post({ type: 'status', text: '先打开一个帖子', tone: 'warn' });
      return;
    }
    const body = content.trim();
    if (!body) {
      this.post({ type: 'status', text: '内容是空的', tone: 'warn' });
      return;
    }
    if (body.length > 8000) {
      this.post({ type: 'status', text: '内容超过 8000 字', tone: 'warn' });
      return;
    }
    this.post({ type: 'busy', busy: true });
    try {
      await this.client.reply(target.topicId, {
        content: body,
        contentType: config.replyContentType === 'ubb' ? 0 : 1,
        isAnonymous: anonymous,
        notifyAllReplier: notifyAll
      });
      await this.setDraft(target.topicId, '');
      this.post({ type: 'value', value: '' });
      this.post({ type: 'status', text: '已发送', tone: 'ok' });
      await this.onSent(target.topicId);
    } catch (error) {
      this.post({ type: 'status', text: error instanceof Error ? error.message : String(error), tone: 'warn' });
    } finally {
      this.post({ type: 'busy', busy: false });
    }
  }

  private async setDraft(topicId: number, value: string): Promise<void> {
    const key = String(topicId);
    if (value) {
      this.drafts[key] = value;
    } else {
      delete this.drafts[key];
    }
    await this.memento.update(DRAFTS_KEY, this.drafts);
  }

  private postContext(): void {
    const value = this.target ? this.drafts[String(this.target.topicId)] ?? '' : '';
    this.post({
      type: 'context',
      title: this.target?.title ?? '',
      enabled: Boolean(this.target),
      value,
      notifyAll: config.notifyAllReplier
    });
  }

  private post(message: unknown): void {
    void this.view?.webview.postMessage(message);
  }

  private html(webview: vscode.Webview): string {
    const nonce = makeNonce();
    return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 6px 8px 10px; }
  .subject { color: var(--vscode-descriptionForeground); font-size: 0.9em; margin-bottom: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  textarea {
    width: 100%; box-sizing: border-box; min-height: 96px; resize: vertical;
    font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size);
    color: var(--vscode-input-foreground); background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; padding: 6px;
  }
  textarea:focus { outline: 1px solid var(--vscode-focusBorder); }
  textarea:disabled { opacity: 0.6; }
  .row { display: flex; align-items: center; gap: 10px; margin-top: 6px; flex-wrap: wrap; }
  label { display: inline-flex; align-items: center; gap: 4px; color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  button {
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
    border: none; padding: 4px 12px; border-radius: 2px; cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: 0.5; cursor: default; }
  .status { margin-left: auto; font-size: 0.9em; color: var(--vscode-descriptionForeground); }
  .status.warn { color: var(--vscode-errorForeground); }
</style>
</head>
<body>
  <div class="subject" id="subject">未打开文档</div>
  <textarea id="editor" placeholder="写点什么…（Ctrl+Enter 提交）" disabled></textarea>
  <div class="row">
    <button id="send" disabled>提交</button>
    <label><input type="checkbox" id="anonymous"> 匿名</label>
    <label><input type="checkbox" id="notifyAll"> 通知回复者</label>
    <span class="status" id="status"></span>
  </div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const editor = document.getElementById('editor');
  const send = document.getElementById('send');
  const subject = document.getElementById('subject');
  const status = document.getElementById('status');
  const anonymous = document.getElementById('anonymous');
  const notifyAll = document.getElementById('notifyAll');
  let busy = false;

  function setStatus(text, tone) {
    status.textContent = text || '';
    status.className = 'status' + (tone === 'warn' ? ' warn' : '');
    if (text) { setTimeout(() => { if (status.textContent === text) { status.textContent = ''; } }, 4000); }
  }

  function sync() {
    const ready = !editor.disabled && !busy && editor.value.trim().length > 0;
    send.disabled = !ready;
  }

  editor.addEventListener('input', () => {
    vscode.postMessage({ type: 'draft', value: editor.value });
    sync();
  });
  editor.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
  send.addEventListener('click', submit);

  function submit() {
    if (send.disabled) { return; }
    vscode.postMessage({ type: 'send', value: editor.value, anonymous: anonymous.checked, notifyAll: notifyAll.checked });
  }

  window.addEventListener('message', event => {
    const message = event.data || {};
    if (message.type === 'context') {
      subject.textContent = message.title || '未打开文档';
      editor.disabled = !message.enabled;
      editor.value = message.value || '';
      notifyAll.checked = Boolean(message.notifyAll);
      sync();
    } else if (message.type === 'value') {
      editor.value = message.value || '';
      sync();
    } else if (message.type === 'busy') {
      busy = Boolean(message.busy);
      sync();
    } else if (message.type === 'status') {
      setStatus(message.text, message.tone);
    } else if (message.type === 'focus') {
      editor.focus();
    }
  });

  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
  }
}

function makeNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let value = '';
  for (let index = 0; index < 32; index += 1) {
    value += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return value;
}
