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
  cookie = (value || '').trim();
}

export function webvpnCookie(): string {
  return cookie;
}

/** 已经是 webvpn 地址就别再包一层。 */
export function isWebvpnUrl(target: string, webvpnBase: string): boolean {
  try {
    return new URL(target).hostname === new URL(webvpnBase).hostname;
  } catch {
    return false;
  }
}
