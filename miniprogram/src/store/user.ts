import Taro from '@tarojs/taro';
import { API_BASE } from '../config';
import { assertPrivacyConsent, hasPrivacyConsent, ensureWechatPrivacy } from '../utils/privacy';

const TOKEN_KEY = 'demo_store_token';
const USER_KEY = 'demo_store_user';
export interface UserInfo {
  id: string;
  username?: string;
  email?: string;
  nickname: string;
  avatar: string;
  phone?: string;
  verifiedPhone?: string;
  balance?: number;
}
type Listener = (user: UserInfo | null) => void;
const listeners = new Set<Listener>();
let currentUser: UserInfo | null = (() => {
  try { return Taro.getStorageSync(TOKEN_KEY) ? Taro.getStorageSync(USER_KEY) || null : null; }
  catch { return null; }
})();
let loginPromise: Promise<UserInfo | null> | null = null;
let restorePromise: Promise<UserInfo | null> | null = null;
let sessionVersion = 0;
function message(body: any) {
  return Array.isArray(body?.message) ? body.message[0] : body?.message || '登录失败，请稍后重试';
}
export const userStore = {
  async authRequest(path: string, data?: any, authenticated = false) {
    if (path !== 'providers') assertPrivacyConsent();
    const response = await Taro.request({ url: `${API_BASE}/auth/${path}`, method: data ? 'POST' : 'GET', data, timeout: 20000,
      header: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${this.token}` } : {}) } });
    const body: any = response.data;
    if (response.statusCode >= 400 || body?.code !== 0) throw new Error(message(body));
    return body.data;
  },
  async providers() { return this.authRequest('providers'); },
  async phoneAuthenticate(mode: 'register' | 'login', phone: string, code: string, password?: string, username?: string) {
    const version = sessionVersion;
    const data = await this.authRequest('phone-auth', { mode, phone, code, password: mode === 'register' ? password : undefined, username: mode === 'register' ? username : undefined });
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setSession(data.token, data.user);
    return data.user as UserInfo;
  },
  async sendPhoneCode(phone: string, purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'BIND_PHONE') {
    return this.authRequest('send-code', { channel: 'SMS', target: phone, purpose });
  },
  async resetPhonePassword(phone: string, code: string, newPassword: string) {
    return this.authRequest('phone-reset-password', { phone, code, newPassword });
  },
  async bindPhone(phone: string, code: string) {
    const version = sessionVersion;
    const user = await this.authRequest('bind-phone', { phone, code }, true);
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setUser(user);
  },
  async startWechat(mode: 'official' | 'web', returnUrl: string) {
    if (process.env.TARO_ENV !== 'h5') return;
    const bytes = new Uint8Array(32); window.crypto.getRandomValues(bytes);
    const verifier = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    const data = await this.authRequest('wechat/start', { mode, verifier });
    sessionStorage.setItem('demo_store_wx_auth', JSON.stringify({ verifier, state: data.state, returnUrl }));
    window.location.assign(data.url);
  },
  async finishWechat() {
    if (process.env.TARO_ENV !== 'h5') return null;
    const query = new URLSearchParams(window.location.search);
    if (query.get('wechat_login') !== '1') return null;
    const saved = sessionStorage.getItem('demo_store_wx_auth');
    sessionStorage.removeItem('demo_store_wx_auth');
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    if (!saved) throw new Error('请在发起微信登录的浏览器完成授权');
    const pending = JSON.parse(saved);
    if (!query.get('code') || pending.state !== query.get('state')) throw new Error('微信授权已取消或会话无效，请重新登录');
    const version = sessionVersion;
    const data = await this.authRequest('wechat/exchange', { code: query.get('code'), state: pending.state, verifier: pending.verifier });
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setSession(data.token, data.user);
    return pending.returnUrl as string;
  },
  get hasStoredSession(): boolean {
    try { return Boolean(Taro.getStorageSync(TOKEN_KEY)); } catch { return false; }
  },
  get token(): string {
    if (!hasPrivacyConsent()) return '';
    try { return Taro.getStorageSync(TOKEN_KEY) || ''; } catch { return ''; }
  },
  set token(value: string) { Taro.setStorageSync(TOKEN_KEY, value); },
  get user() { return hasPrivacyConsent() ? currentUser : null; },
  setUser(user: UserInfo | null) {
    currentUser = user;
    if (user) Taro.setStorageSync(USER_KEY, user);
    else Taro.removeStorageSync(USER_KEY);
    listeners.forEach((listener) => listener(user));
  },
  setSession(token: string, user: UserInfo) {
    sessionVersion++;
    this.token = token;
    this.setUser(user);
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  clear() {
    sessionVersion++;
    Taro.removeStorageSync(TOKEN_KEY);
    this.setUser(null);
  },
  async register(username: string, email: string, password: string, code: string, linkWechat = false) {
    assertPrivacyConsent();
    if (process.env.TARO_ENV === 'weapp' && linkWechat) await ensureWechatPrivacy();
    const version = sessionVersion;
    const miniCode = process.env.TARO_ENV === 'weapp' && linkWechat ? (await Taro.login()).code : undefined;
    const data = await this.authRequest('register', { username, email, password, code, miniCode });
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setSession(data.token, data.user);
    return data.user as UserInfo;
  },
  async authenticate(mode: 'login' | 'register', username: string, password: string) {
    assertPrivacyConsent();
    const version = sessionVersion;
    let response: Taro.request.SuccessCallbackResult<any>;
    try {
      response = await Taro.request({
        url: `${API_BASE}/auth/${mode}`, method: 'POST',
        data: { username, password }, timeout: 15000,
        header: { 'Content-Type': 'application/json' },
      });
    } catch { throw new Error('连接暂时中断，请检查网络后重试'); }
    const body = response.data;
    if (response.statusCode >= 400 || body?.code !== 0 || !body.data?.token) throw new Error(message(body));
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setSession(body.data.token, body.data.user);
    return body.data.user as UserInfo;
  },
  async emailAuthenticate(mode: 'register' | 'login', email: string, code: string, password?: string) {
    assertPrivacyConsent();
    const version = sessionVersion;
    const response = await Taro.request({ url: `${API_BASE}/auth/email-auth`, method: 'POST', data: { mode, email, code, password: mode === 'register' ? password : undefined }, timeout: 15000, header: { 'Content-Type': 'application/json' } });
    const body: any = response.data;
    if (response.statusCode >= 400 || body?.code !== 0 || !body.data?.token) throw new Error(message(body));
    if (version !== sessionVersion) throw new Error('登录状态已改变，请重新操作');
    this.setSession(body.data.token, body.data.user);
    return body.data.user as UserInfo;
  },
  async sendEmailCode(email: string, purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD') {
    assertPrivacyConsent();
    const response = await Taro.request({ url: `${API_BASE}/auth/send-code`, method: 'POST', data: { channel: 'EMAIL', target: email, purpose }, timeout: 15000, header: { 'Content-Type': 'application/json' } });
    const body: any = response.data;
    if (response.statusCode >= 400 || body?.code !== 0) throw new Error(message(body));
  },
  async resetEmailPassword(email: string, code: string, newPassword: string) {
    assertPrivacyConsent();
    const response = await Taro.request({ url: `${API_BASE}/auth/reset-password`, method: 'POST', data: { email, code, newPassword }, timeout: 15000, header: { 'Content-Type': 'application/json' } });
    const body: any = response.data;
    if (response.statusCode >= 400 || body?.code !== 0) throw new Error(message(body));
  },
  async restore(): Promise<UserInfo | null> {
    if (!hasPrivacyConsent()) return null;
    if (!this.token) return null;
    if (restorePromise) return restorePromise;
    const token = this.token;
    const version = sessionVersion;
    restorePromise = (async () => {
      try {
        const response = await Taro.request({
          url: `${API_BASE}/auth/profile`, method: 'GET', timeout: 15000,
          header: { Authorization: `Bearer ${token}` },
        });
        if (version !== sessionVersion || token !== this.token) return this.user;
        if (response.statusCode === 401) { this.clear(); return null; }
        const body: any = response.data;
        if (body?.code === 0 && body.data) this.setUser(body.data);
        return currentUser;
      } catch { return currentUser; }
    })();
    try { return await restorePromise; } finally { restorePromise = null; }
  },
  async login(force = false): Promise<UserInfo | null> {
    if (!force && this.token && currentUser) return currentUser;
    // Only the explicit WeChat button starts identity collection or creates an account.
    if (!force) return null;
    assertPrivacyConsent();
    // Web visitors explicitly sign in using their own account.
    if (process.env.TARO_ENV !== 'weapp') return null;
    if (loginPromise) return loginPromise;
    const version = sessionVersion;
    loginPromise = (async () => {
      try {
        const providers = await this.providers();
        if (!providers?.wechat?.mini) return null;
        await ensureWechatPrivacy();
        const { code } = await Taro.login();
        if (!code) return null;
        const response = await Taro.request({
          url: `${API_BASE}/auth/wx-login`, method: 'POST', data: { code }, timeout: 15000,
          header: { 'Content-Type': 'application/json' },
        });
        const body: any = response.data;
        if (version !== sessionVersion) return currentUser;
        if (body?.code === 0 && body.data?.token) {
          this.setSession(body.data.token, body.data.user);
          return body.data.user;
        }
        if (force) throw new Error(message(body));
        return null;
      } catch (error) { if (force) throw error; return null; }
    })();
    try { return await loginPromise; } finally { loginPromise = null; }
  },
};
