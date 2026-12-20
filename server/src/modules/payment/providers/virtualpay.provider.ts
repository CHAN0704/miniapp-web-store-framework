import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';

export interface VirtualAttempt {
  outTradeNo: string;
  openid: string;
  env: 0;
  productId: string;
  goodsPrice: number;
  quantity: number;
}

/** 微信道具直购；签名与 session_key 只在服务端使用，不写入支付流水。 */
@Injectable()
export class VirtualPayProvider {
  readonly name = 'wxvirtual';
  private token?: { value: string; expires: number };
  private tokenRequest?: Promise<string>;
  constructor(private config: ConfigService) {}

  get configured() {
    return ['WX_APPID', 'WX_SECRET', 'WX_VIRTUAL_OFFER_ID', 'WX_VIRTUAL_APP_KEY']
      .every(key => Boolean(this.config.get<string>(key)?.trim()));
  }

  private products(): { serviceId: string; price: number; productId: string }[] {
    const path = this.config.get<string>('WX_VIRTUAL_PRODUCTS_PATH') || 'config/wx-virtual-products.json';
    try {
      const rows = JSON.parse(readFileSync(resolve(path), 'utf8'));
      if (!Array.isArray(rows) || !rows.every(r => typeof r.serviceId === 'string' && r.serviceId
        && Number.isSafeInteger(r.price) && r.price > 0 && typeof r.productId === 'string' && r.productId.trim())) return [];
      if (new Set(rows.map(r => `${r.serviceId}:${r.price}`)).size !== rows.length) return [];
      return rows;
    } catch { return []; }
  }

  private product(serviceId: string, price: number, mappedId?: string) {
    if (serviceId === 'ai-career-ppt' && /^[a-zA-Z0-9_-]{1,20}$/.test(mappedId || '')) return { serviceId, price, productId: mappedId };
    return this.products().find(r => r.serviceId === serviceId && r.price === price);
  }

  readiness(serviceId?: string, price?: number, mappedId?: string) {
    if (!this.configured) return { available: false, reason: '小程序虚拟支付正在开通中，暂时无法付款' };
    if (!serviceId && !this.products().length) return { available: false, reason: '小程序虚拟商品尚未配置完成，暂时无法付款' };
    if (serviceId && !this.product(serviceId, price, mappedId)) {
      return { available: false, reason: '该商品的虚拟支付道具尚未配置完成，暂时无法付款' };
    }
    return { available: true, reason: '' };
  }

  prepare(order: { id: string; serviceId: string; price: number; quantity: number; amount: number }, session: { openid: string; sessionKey: string }, mappedId?: string) {
    const readiness = this.readiness(order.serviceId, order.price, mappedId);
    if (!readiness.available) throw new BadRequestException(readiness.reason);
    if (!Number.isSafeInteger(order.price) || order.price <= 0 || !Number.isSafeInteger(order.quantity)
      || order.quantity <= 0 || !Number.isSafeInteger(order.amount) || order.amount !== order.price * order.quantity) {
      throw new BadRequestException('订单金额无效');
    }
    if (!/^o[A-Za-z0-9_-]{20,}$/.test(session.openid) || !session.sessionKey) throw new BadRequestException('微信支付授权已失效，请重新发起支付');
    const product = this.product(order.serviceId, order.price, mappedId)!;
    // 每次拉起支付使用独立的商户单号；旧尝试仍保留用于补单与重复支付核查。
    const attempt: VirtualAttempt = {
      outTradeNo: `ZV${Date.now()}${randomBytes(8).toString('hex')}`,
      openid: session.openid, env: 0, productId: product.productId,
      goodsPrice: order.price, quantity: order.quantity,
    };
    const signData = JSON.stringify({
      offerId: this.config.get<string>('WX_VIRTUAL_OFFER_ID')!.trim(),
      buyQuantity: attempt.quantity, env: 0, currencyType: 'CNY', productId: product.productId,
      goodsPrice: order.price, outTradeNo: attempt.outTradeNo, attach: order.id,
    });
    const virtualPayParams = {
      mode: 'short_series_goods' as const, signData,
      paySig: this.sign('requestVirtualPayment', signData),
      signature: createHmac('sha256', session.sessionKey).update(signData).digest('hex'),
    };
    return { attempt, virtualPayParams };
  }

  private sign(uri: string, body: string) {
    return createHmac('sha256', this.config.get<string>('WX_VIRTUAL_APP_KEY')!.trim()).update(`${uri}&${body}`).digest('hex');
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now()) return this.token.value;
    if (this.tokenRequest) return this.tokenRequest;
    this.tokenRequest = (async () => {
      // stable_token 不强制刷新，避免使同一 AppID 的其他服务器凭证失效。
      const response = await fetch('https://api.weixin.qq.com/cgi-bin/stable_token', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
        body: JSON.stringify({ grant_type: 'client_credential', appid: this.config.get('WX_APPID'), secret: this.config.get('WX_SECRET'), force_refresh: false }),
      });
      const data = await response.json() as any;
      if (!response.ok || data.errcode || typeof data.access_token !== 'string') throw new Error('虚拟支付服务授权失败，请稍后重试');
      this.token = { value: data.access_token, expires: Date.now() + Math.max(1, Number(data.expires_in || 7200) - 300) * 1000 };
      return this.token.value;
    })();
    try { return await this.tokenRequest; } finally { this.tokenRequest = undefined; }
  }

  private async request(uri: string, payload: Record<string, unknown>, retry = true): Promise<any> {
    if (!this.configured) throw new Error('小程序虚拟支付尚未开通');
    const body = JSON.stringify(payload);
    const url = new URL(`https://api.weixin.qq.com${uri}`);
    url.search = new URLSearchParams({ access_token: await this.accessToken(), pay_sig: this.sign(uri, body) }).toString();
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10000) });
    // 发货通知接口允许空成功响应；查单仍必须在下方校验完整 order。
    let data: any;
    if (typeof response.text === 'function') {
      const raw = (await response.text()).trim();
      try { data = raw ? JSON.parse(raw) : {}; }
      catch { throw new Error('虚拟支付平台返回异常，请稍后重试'); }
    } else data = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('虚拟支付平台返回异常，请稍后重试');
    if (retry && [40001, 40014, 42001].includes(data.errcode)) { this.token = undefined; return this.request(uri, payload, false); }
    if (!response.ok || (data.errcode !== undefined && data.errcode !== 0)) throw new Error(`虚拟支付平台查询暂未成功（${Number(data.errcode) || response.status}），请稍后重试`);
    return data;
  }

  async query(attempt: VirtualAttempt) {
    if (attempt.env !== 0 || !attempt.openid || !attempt.outTradeNo) throw new Error('虚拟支付流水无效');
    const data = await this.request('/xpay/query_order', { openid: attempt.openid, env: 0, order_id: attempt.outTradeNo });
    const order = data.order;
    // order_fee 是原价总额。paid_fee 可能受平台优惠影响，因此不拿它替代商户订单金额。
    if (!order || order.order_id !== attempt.outTradeNo || order.env_type !== 1
      || ![0, 7].includes(order.order_type) || order.order_fee !== attempt.goodsPrice * attempt.quantity) {
      throw new Error('虚拟支付查单信息不匹配，需人工核对');
    }
    const state = order.status === 8 && order.left_fee === 0 && order.wx_order_id ? 'REFUNDED'
      : [2, 3, 4].includes(order.status) ? 'PAID' : [0, 1, 6].includes(order.status) ? 'NOT_PAID' : 'UNKNOWN';
    if (state === 'PAID' && (!order.wx_order_id || order.refund_fee > 0
      || (typeof order.left_fee === 'number' && order.left_fee < order.order_fee))) throw new Error('虚拟支付交易信息需人工核对');
    return { state, tradeNo: String(order.wx_order_id || ''), status: order.status, amount: order.order_fee } as const;
  }

  async notifyDelivered(attempt: VirtualAttempt) {
    await this.request('/xpay/notify_provide_goods', { order_id: attempt.outTradeNo, env: 0 });
  }
}
