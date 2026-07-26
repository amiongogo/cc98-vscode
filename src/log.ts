import * as vscode from 'vscode';

/**
 * 输出面板日志。上两轮问题（分页 size 越界、命令被 enablement 禁用）都只能靠
 * 猜，因为运行时什么都看不到。这里记下每次请求的结果和扩展版本，出问题时
 * 「输出 → Notes Reader」一眼就能定位。
 *
 * 频道名跟 displayName 保持中性，免得 Output 下拉框里冒出个 CC98。
 */
let channel: vscode.LogOutputChannel | undefined;

export function createLog(context: vscode.ExtensionContext): void {
  channel = vscode.window.createOutputChannel('Notes Reader', { log: true });
  context.subscriptions.push(channel);
}

export function logInfo(message: string): void {
  channel?.info(message);
}

export function logWarn(message: string): void {
  channel?.warn(message);
}

export function showLog(): void {
  channel?.show(true);
}
