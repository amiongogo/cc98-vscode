import * as vscode from 'vscode';
import { config } from '../config';
import { updateWebvpnCookies, webvpnCookie } from '../webvpn';

const REFRESH_TOKEN_KEY = 'cc98.refreshToken';
const USER_NAME_KEY = 'cc98.userName';

/**
 * CC98 网页端用的是 OAuth2 password / refresh_token grant，client 凭据本来就是
 * 公开在前端 bundle 里的。这里沿用同一套参数，密码只在换取 token 的那一次请求里
 * 出现，落盘的只有 refresh_token（放 SecretStorage）。
 */
const CLIENT_ID = '9a1fd200-8687-44b1-4c20-08d50a96e5cd';
const CLIENT_SECRET = '8b53f727-08e2-4509-8857-e34bf92b27f2';
const SCOPE = 'cc98-api openid offline_access';

/** access token 提前 60 秒判定过期，避开临界点上的一次必然失败。 */
const EXPIRY_SKEW_MS = 60_000;

interface TokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
}

export class AuthError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'AuthError';
  }
}

export class Auth {
  private accessToken: string | undefined;
  private expiresAt = 0;
  private refreshing: Promise<string | undefined> | undefined;

  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  constructor(private readonly secrets: vscode.SecretStorage, private readonly memento: vscode.Memento) {}

  get userName(): string | undefined {
    return this.memento.get<string>(USER_NAME_KEY);
  }

  /** SecretStorage 在某些环境（钥匙串不可用）会直接 reject，不能让它冒泡出去。 */
  private async readRefreshToken(): Promise<string | undefined> {
    try {
      return await this.secrets.get(REFRESH_TOKEN_KEY);
    } catch {
      return undefined;
    }
  }

  async hasCredentials(): Promise<boolean> {
    return Boolean(await this.readRefreshToken());
  }

  /** 是否已经拿到过可用 token —— 视图的 when 子句用它。 */
  get isSignedIn(): boolean {
    return Boolean(this.accessToken) || Boolean(this.userName);
  }

  async signIn(userName: string, password: string): Promise<void> {
    const token = await this.requestToken({
      grant_type: 'password',
      username: userName,
      password,
      scope: SCOPE
    });
    await this.memento.update(USER_NAME_KEY, userName);
    this.applyToken(token);
    if (token.refresh_token) {
      await this.secrets.store(REFRESH_TOKEN_KEY, token.refresh_token);
    }
    this.changeEmitter.fire();
  }

  async signOut(): Promise<void> {
    this.accessToken = undefined;
    this.expiresAt = 0;
    await this.secrets.delete(REFRESH_TOKEN_KEY);
    await this.memento.update(USER_NAME_KEY, undefined);
    this.changeEmitter.fire();
  }

  /** 拿一个当前可用的 Authorization 头；没有登录态时返回 undefined。 */
  async getAuthorization(): Promise<string | undefined> {
    if (this.accessToken && Date.now() < this.expiresAt - EXPIRY_SKEW_MS) {
      return this.accessToken;
    }
    return this.refresh();
  }

  /** 强制刷新，用于 401 之后的一次重试。 */
  async refresh(): Promise<string | undefined> {
    if (this.refreshing) {
      return this.refreshing;
    }
    this.refreshing = this.doRefresh().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<string | undefined> {
    const refreshToken = await this.readRefreshToken();
    if (!refreshToken) {
      return undefined;
    }
    try {
      const token = await this.requestToken({
        grant_type: 'refresh_token',
        refresh_token: refreshToken
      });
      this.applyToken(token);
      if (token.refresh_token) {
        await this.secrets.store(REFRESH_TOKEN_KEY, token.refresh_token);
      }
      return this.accessToken;
    } catch (error) {
      // refresh token 失效（换密码、被踢下线）时清掉登录态，让用户重新登录。
      if (error instanceof AuthError && error.status && error.status >= 400 && error.status < 500) {
        this.accessToken = undefined;
        this.expiresAt = 0;
        await this.secrets.delete(REFRESH_TOKEN_KEY);
        this.changeEmitter.fire();
      }
      return undefined;
    }
  }

  private applyToken(token: TokenResponse): void {
    if (!token.access_token) {
      throw new AuthError('登录中心没有返回 access_token');
    }
    const type = token.token_type || 'Bearer';
    this.accessToken = `${type} ${token.access_token}`;
    const lifetime = typeof token.expires_in === 'number' ? token.expires_in : 3600;
    this.expiresAt = Date.now() + lifetime * 1000;
  }

  private async requestToken(fields: Record<string, string>): Promise<TokenResponse> {
    const body = new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      ...fields
    });
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (config.webvpnEnabled && webvpnCookie()) {
      headers.Cookie = webvpnCookie();
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.requestTimeout);
    try {
      const response = await fetch(`${config.openIdBaseUrl}/connect/token`, {
        method: 'POST',
        headers,
        body: body.toString(),
        signal: controller.signal
      });
      updateWebvpnCookies(response.headers);
      if (!response.ok) {
        throw new AuthError(describeTokenError(response.status), response.status);
      }
      return (await response.json()) as TokenResponse;
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AuthError('连接登录中心超时，检查网络或 cc98.openIdBaseUrl 设置');
      }
      throw new AuthError(`无法连接登录中心：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

function describeTokenError(status: number): string {
  if (status === 400) {
    return '用户名或密码不正确';
  }
  if (status === 401 || status === 403) {
    return '登录被拒绝，账号可能被锁定';
  }
  if (status >= 500) {
    return `登录中心返回 ${status}，稍后再试`;
  }
  return `登录失败（HTTP ${status}）`;
}
