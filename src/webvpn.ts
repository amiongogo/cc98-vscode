import * as crypto from 'node:crypto';

/**
 * ZJU webvpn（WRDVPN）把目标主机名加密后塞进路径：
 *
 *   https://webvpn.zju.edu.cn/https/<hex(iv)><hex(密文)>/topic/6583815/2
 *
 * 算法是 AES-128-CFB，key 和 iv 都是字面量 `wrdvpnisthebest!`，前 32 个 hex
 * 字符正是 iv 本身。已知 www.cc98.org -> e7e056d22433310830079bab，本文件的
 * 单元测试就拿这个值做基准。
 *
 * 能自己算的好处是：api / openid / file 三个子域各自的前缀都不一样，
 * 手填根本填不过来。
 */
const KEY = Buffer.from('wrdvpnisthebest!', 'utf8');
const WEBVPN_TICKET_COOKIE = 'wengine_vpn_ticketwebvpn_zju_edu_cn';
const WEBVPN_ROUTE_COOKIE = 'route';

export function encodeHost(host: string): string {
  const cipher = crypto.createCipheriv('aes-128-cfb', KEY, KEY);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(host, 'utf8')), cipher.final()]);
  return `${KEY.toString('hex')}${encrypted.toString('hex')}`;
}

/** 把一个 origin（如 https://api.cc98.org）转成 webvpn 下的基地址。 */
export function toWebvpnOrigin(origin: string, webvpnBase: string): string {
  const url = new URL(origin);
  const scheme = url.protocol.replace(/:$/, '');
  // 非默认端口时 webvpn 用 `<enc>-<port>` 的形式。
  const port = url.port ? `-${url.port}` : '';
  return `${webvpnBase.replace(/\/+$/, '')}/${scheme}/${encodeHost(url.hostname)}${port}`;
}

/** 把一个完整 URL（如帖子里的图片地址）改写成 webvpn 形式。 */
export function toWebvpnUrl(target: string, webvpnBase: string): string {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return target;
  }
  if (!/^https?:$/.test(url.protocol)) {
    return target;
  }
  if (url.hostname === new URL(webvpnBase).hostname) {
    return target;
  }
  return `${toWebvpnOrigin(url.origin, webvpnBase)}${url.pathname}${url.search}${url.hash}`;
}

/**
 * webvpn 自身需要一个登录会话 cookie，扩展没法替用户走统一身份认证，
 * 只能让用户从浏览器里粘过来。值存在 SecretStorage，这里只留一份内存副本。
 */
let cookie = '';

export function setWebvpnCookie(value: string): void {
  cookie = normalizeWebvpnCookie(value);
}

export function webvpnCookie(): string {
  return cookie;
}

/**
 * 浏览器 Cookie 面板里的「值」不带 cookie 名；HTTP 的 Cookie 头必须是
 * `name=value`。完整凭据还必须带上 webvpn 用于负载均衡粘滞的 `route`。
 */
export function normalizeWebvpnCookie(value: string): string {
  const trimmed = (value || '').trim().replace(/^cookie\s*:\s*/i, '');
  if (!trimmed) {
    return '';
  }
  if (new RegExp(`(?:^|;)\\s*${WEBVPN_TICKET_COOKIE}\\s*=`, 'i').test(trimmed)) {
    return trimmed;
  }
  return `${WEBVPN_TICKET_COOKIE}=${trimmed}`;
}

/** ticket 和 route 缺一不可：只带 ticket 会被随机分到未登录的网关节点。 */
export function hasWebvpnRoute(value = cookie): boolean {
  return new RegExp(`(?:^|;)\\s*${WEBVPN_ROUTE_COOKIE}\\s*=`, 'i').test(value);
}

/** 将两个 Cookie 面板字段合成为请求头；输入 `name=value` 也会只取值。 */
export function createWebvpnCookie(ticket: string, route: string): string {
  const ticketValue = cookieValue(ticket, WEBVPN_TICKET_COOKIE);
  const routeValue = cookieValue(route, WEBVPN_ROUTE_COOKIE);
  return ticketValue && routeValue
    ? `${WEBVPN_TICKET_COOKIE}=${ticketValue}; ${WEBVPN_ROUTE_COOKIE}=${routeValue}`
    : '';
}

/**
 * Node 的 fetch 没有浏览器 Cookie jar。webvpn 若续期 ticket 或切换粘滞节点，
 * 把响应中的这两个 cookie 合并进内存凭据，后续请求才能保持同一个会话。
 */
export function updateWebvpnCookies(headers: Headers): boolean {
  const values = getSetCookieValues(headers);
  if (!values.length) {
    return false;
  }
  const current = new Map<string, string>();
  for (const pair of cookie.split(';')) {
    const [name, ...rest] = pair.trim().split('=');
    if (name && rest.length) {
      current.set(name, `${name}=${rest.join('=')}`);
    }
  }
  let changed = false;
  for (const value of values) {
    const pair = value.split(';', 1)[0]?.trim() ?? '';
    const [name, ...rest] = pair.split('=');
    if (!rest.length || (name !== WEBVPN_TICKET_COOKIE && name !== WEBVPN_ROUTE_COOKIE)) {
      continue;
    }
    if (current.get(name) !== pair) {
      current.set(name, pair);
      changed = true;
    }
  }
  if (changed) {
    cookie = [...current.values()].join('; ');
  }
  return changed;
}

function getSetCookieValues(headers: Headers): string[] {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (getSetCookie) {
    return getSetCookie.call(headers);
  }
  const value = headers.get('set-cookie');
  return value ? value.split(/,(?=\s*[^;\s,]+=)/) : [];
}

function cookieValue(input: string, name: string): string {
  const value = (input || '').trim().replace(/^cookie\s*:\s*/i, '');
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*([^;]+)`, 'i').exec(value);
  return (match?.[1] ?? value).trim();
}

/** 已经是 webvpn 地址就别再包一层。 */
export function isWebvpnUrl(target: string, webvpnBase: string): boolean {
  try {
    return new URL(target).hostname === new URL(webvpnBase).hostname;
  } catch {
    return false;
  }
}
