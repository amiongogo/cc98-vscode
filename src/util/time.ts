function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function parse(value: string): Date | undefined {
  if (!value) {
    return undefined;
  }
  // CC98 返回的是不带时区的本地时间字符串，直接交给 Date 解析即可。
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** 完整时间，用于楼层元信息。 */
export function formatFull(value: string): string {
  const date = parse(value);
  if (!date) {
    return '';
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 紧凑时间：今天只给时分，今年省掉年份。用于列表的「最后回复」。 */
export function formatCompact(value: string): string {
  const date = parse(value);
  if (!date) {
    return '';
  }
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0';
  }
  return value >= 10000 ? `${(value / 10000).toFixed(1).replace(/\.0$/, '')}万` : String(value);
}
