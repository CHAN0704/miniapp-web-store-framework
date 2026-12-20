import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WechatService {
  constructor(private config: ConfigService, private prisma: PrismaService) {}
  private credentials(mode: 'official' | 'web' | 'mini') {
    if (this.config.get('ENABLE_WECHAT_AUTH') !== 'true') throw new BadRequestException('微信授权未启用');
    const prefix = mode === 'mini' ? 'WX' : mode === 'web' ? 'WX_WEB' : 'WX_OFFICIAL';
    const appid = this.config.get<string>(`${prefix}_APPID`);
    const secret = this.config.get<string>(mode === 'mini' ? 'WX_SECRET' : `${prefix}_SECRET`);
    if (!appid || !secret) throw new BadRequestException('此微信登录入口尚未开通，请使用账号或邮箱登录');
    return { appid, secret };
  }
  readiness() {
    const ready = (mode: 'official' | 'web' | 'mini') => { try { this.credentials(mode); return true; } catch { return false; } };
    return { mini: ready('mini'), official: ready('official'), web: ready('web') };
  }
  private async request(url: URL) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = await res.json() as any;
      if (!res.ok || data.errcode || !data.openid) throw new Error();
      return data;
    } catch { throw new BadRequestException('微信授权失败或已过期，请重新登录'); }
  }
  async mini(code: string) {
    return (await this.exchangeMini(code)).openid as string;
  }
  /** 仅服务端支付签名使用 session_key，调用方不得回传或持久化它。 */
  async miniSession(code: string): Promise<{ openid: string; sessionKey: string }> {
    const data = await this.exchangeMini(code);
    if (typeof data.session_key !== 'string' || !data.session_key) throw new BadRequestException('微信会话已过期，请重新授权');
    return { openid: data.openid, sessionKey: data.session_key };
  }
  private async exchangeMini(code: string) {
    const credentials = this.credentials('mini');
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.search = new URLSearchParams({ ...credentials, js_code: code, grant_type: 'authorization_code' }).toString();
    const data = await this.request(url);
    return data;
  }
  async start(mode: 'official' | 'web', verifier: string) {
    const { appid } = this.credentials(mode);
    const origin = new URL(this.config.get<string>('WECHAT_SITE_ORIGIN') || 'http://127.0.0.1:3000');
    if (origin.protocol !== 'https:') throw new BadRequestException('微信回调必须配置 HTTPS 网站地址');
    const redirect = `${origin.origin}/?wechat_login=1`;
    const state = randomBytes(24).toString('hex');
    await this.prisma.verificationCode.create({ data: {
      target: state, channel: 'WECHAT', purpose: mode === 'web' ? 'WX_WEB' : 'WX_OFFICIAL',
      codeHash: createHash('sha256').update(verifier).digest('hex'), expiresAt: new Date(Date.now() + 600000),
    } });
    const url = new URL(mode === 'web' ? 'https://open.weixin.qq.com/connect/qrconnect' : 'https://open.weixin.qq.com/connect/oauth2/authorize');
    url.search = new URLSearchParams({ appid, redirect_uri: redirect, response_type: 'code', scope: mode === 'web' ? 'snsapi_login' : 'snsapi_base', state }).toString();
    url.hash = 'wechat_redirect';
    return { url: url.toString(), state };
  }
  async exchange(code: string, state: string, verifier: string) {
    const record = await this.prisma.verificationCode.findFirst({ where: { target: state, channel: 'WECHAT' } });
    const hash = createHash('sha256').update(verifier).digest('hex');
    if (!record || record.usedAt || record.expiresAt <= new Date() || !['WX_WEB', 'WX_OFFICIAL'].includes(record.purpose)
      || record.codeHash.length !== hash.length || !timingSafeEqual(Buffer.from(hash), Buffer.from(record.codeHash))) {
      throw new BadRequestException('微信登录会话已过期，请重新发起登录');
    }
    const used = await this.prisma.verificationCode.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new BadRequestException('微信授权已使用，请重新登录');
    const mode = record.purpose === 'WX_WEB' ? 'web' : 'official';
    const credentials = this.credentials(mode);
    const url = new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
    url.search = new URLSearchParams({ ...credentials, code, grant_type: 'authorization_code' }).toString();
    const data = await this.request(url);
    // OpenIDs belong to different applications; never merge accounts using an unverified profile.
    return `wx_${mode}_${credentials.appid}_${data.openid}`;
  }
}
