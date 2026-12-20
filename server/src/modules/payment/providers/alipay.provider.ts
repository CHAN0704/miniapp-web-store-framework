import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlipaySdk } from 'alipay-sdk';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { PaymentProvider, PayRequest, PayResult } from './payment-provider.interface';

type AlipayNotification = {
  verified: boolean;
  orderNo: string;
  tradeNo: string;
  success: boolean;
  identityOk: boolean;
  amount: number;
  appId: string;
  sellerId: string;
  raw: Record<string, string>;
};

@Injectable()
export class AlipayProvider implements PaymentProvider {
  readonly name = 'alipay';
  private readinessCache?: { available: boolean; reason: string; expiresAt: number };
  private readinessPending?: Promise<{ available: boolean; reason: string }>;
  constructor(private readonly config: ConfigService) {}

  get configured() {
    const privatePath = this.config.get<string>('ALIPAY_PRIVATE_KEY_PATH');
    const publicPath = this.config.get<string>('ALIPAY_PUBLIC_KEY_PATH');
    return Boolean(this.config.get('ALIPAY_APP_ID') && this.config.get('ALIPAY_SELLER_ID')
      && privatePath && publicPath && existsSync(resolve(process.cwd(), privatePath))
      && existsSync(resolve(process.cwd(), publicPath)) && this.config.get('ALIPAY_NOTIFY_URL'));
  }

  private sdk() {
    const appId = this.config.get<string>('ALIPAY_APP_ID');
    const privatePath = this.config.get<string>('ALIPAY_PRIVATE_KEY_PATH');
    const publicPath = this.config.get<string>('ALIPAY_PUBLIC_KEY_PATH');
    if (!this.configured || !appId || !privatePath || !publicPath) {
      throw new ServiceUnavailableException('支付宝支付参数尚未配置');
    }
    const privateFile = resolve(process.cwd(), privatePath);
    const publicFile = resolve(process.cwd(), publicPath);
    if (!existsSync(privateFile) || !existsSync(publicFile)) {
      throw new ServiceUnavailableException('支付宝密钥文件缺失，请联系管理员完成服务器配置');
    }
    try {
      return new AlipaySdk({
        appId,
        privateKey: readFileSync(privateFile, 'utf8'),
        alipayPublicKey: readFileSync(publicFile, 'utf8'),
        keyType: (this.config.get('ALIPAY_KEY_TYPE') || 'PKCS8') as 'PKCS1' | 'PKCS8',
        signType: 'RSA2',
        timeout: 10000,
      });
    } catch {
      throw new ServiceUnavailableException('支付宝密钥格式无效，请检查服务器密钥文件');
    }
  }

  async readiness(): Promise<{ available: boolean; reason: string }> {
    if (!this.configured) return { available: false, reason: '支付宝应用密钥尚未配置' };
    if (this.readinessCache && this.readinessCache.expiresAt > Date.now()) return this.readinessCache;
    if (this.readinessPending) return this.readinessPending;
    this.readinessPending = this.checkGateway().then(result => {
      this.readinessCache = { ...result, expiresAt: Date.now() + (result.available ? 300000 : 30000) };
      return result;
    }).finally(() => { this.readinessPending = undefined; });
    return this.readinessPending;
  }

  private async checkGateway(): Promise<{ available: boolean; reason: string }> {
    try {
      const sdk = this.sdk();
      // Query an intentionally nonexistent transaction; never create or charge an order.
      const params = { bizContent: { outTradeNo: `ZL_CONFIG_CHECK_${Date.now()}` } };
      const result = await sdk.exec('alipay.trade.query', params);
      const code = String(result.subCode || '');
      if (code === 'isv.missing-signature-config') {
        return { available: false, reason: '支付宝应用尚未配置 RSA2 应用公钥，请联系管理员' };
      }
      if (code === 'isv.invalid-signature' || code === 'isv.invalid-signature-type') {
        return { available: false, reason: '支付宝应用签名配置不匹配，请联系管理员' };
      }
      if (result.code !== '10000' && code !== 'ACQ.TRADE_NOT_EXIST') {
        return { available: false, reason: '支付宝接口暂不可用，请联系管理员检查应用权限' };
      }
      // Validate the Alipay public key as well. Configuration errors may be unsigned,
      // so inspect them first; readiness requires a signed business response.
      await sdk.exec('alipay.trade.query', params, { validateSign: true });
      return { available: true, reason: '' };
    } catch {
      return { available: false, reason: '支付宝连接或验签失败，请稍后重试或联系管理员' };
    }
  }

  async pay(req: PayRequest): Promise<PayResult> {
    if (!Number.isSafeInteger(req.amount) || req.amount < 1) throw new BadRequestException('订单金额无效');
    const readiness = await this.readiness();
    if (!readiness.available) throw new ServiceUnavailableException(readiness.reason);
    const sdk = this.sdk();
    const site = new URL(this.config.get<string>('ALIPAY_SITE_URL') || 'http://127.0.0.1:3000');
    if (site.protocol !== 'https:') throw new ServiceUnavailableException('支付宝回跳地址必须使用 HTTPS');
    const notifyUrl = this.config.get<string>('ALIPAY_NOTIFY_URL')!;
    const configuredNotify = new URL(notifyUrl);
    if (configuredNotify.protocol !== 'https:' || configuredNotify.hostname !== site.hostname
      || configuredNotify.pathname !== '/api/payment/alipay/notify' || configuredNotify.search) {
      throw new ServiceUnavailableException('支付宝异步通知地址须使用本站 HTTPS 域名');
    }
    const returnUrl = new URL('/api/payment/alipay/return', site);
    returnUrl.searchParams.set('orderNo', req.orderNo);
    const description = req.description.replace(/[\r\n]/g, ' ').trim().slice(0, 100) || '数字服务';
    const timeoutMinutes = req.expireAt
      ? Math.max(1, Math.min(120, Math.ceil((req.expireAt.getTime() - Date.now()) / 60000)))
      : 30;
    const redirectUrl = sdk.pageExecute('alipay.trade.wap.pay', 'GET', {
      notifyUrl,
      returnUrl: returnUrl.toString(),
      bizContent: {
        outTradeNo: req.orderNo,
        productCode: 'QUICK_WAP_WAY',
        subject: description,
        body: description,
        totalAmount: (req.amount / 100).toFixed(2),
        timeoutExpress: `${timeoutMinutes}m`,
      },
    });
    const signedUrl = new URL(redirectUrl);
    if (signedUrl.protocol !== 'https:' || signedUrl.hostname !== 'openapi.alipay.com'
      || signedUrl.searchParams.get('app_id') !== this.config.get('ALIPAY_APP_ID')) {
      throw new ServiceUnavailableException('支付宝支付链接生成失败');
    }
    return { paid: false, redirectUrl: signedUrl.toString(), raw: { provider: 'alipay', product: 'QUICK_WAP_WAY' } };
  }

  async verifyAlipayNotify(body: Record<string, any>): Promise<AlipayNotification> {
    if (!body || typeof body !== 'object' || !this.sdk().checkNotifySignV2(body)) {
      return { verified: false, orderNo: '', tradeNo: '', success: false, identityOk: false, amount: 0, appId: '', sellerId: '', raw: {} };
    }
    const amount = this.toCents(String(body.total_amount || ''));
    const appId = String(body.app_id || '');
    const sellerId = String(body.seller_id || '');
    const orderNo = String(body.out_trade_no || '');
    const tradeNo = String(body.trade_no || '');
    // ALIPAY_SELLER_ID must be the notify seller_id (收款账号), not the merchant PID.
    const identityMatches = appId === this.config.get('ALIPAY_APP_ID') && sellerId === this.config.get('ALIPAY_SELLER_ID');
    const fields = { appId, sellerId, orderNo, tradeNo, amount };
    if (!identityMatches || !orderNo || !tradeNo || amount < 1) {
      return { verified: true, ...fields, success: false, identityOk: identityMatches, raw: this.safeNotice(body) };
    }
    return {
      verified: true,
      ...fields,
      success: body.trade_status === 'TRADE_SUCCESS' || body.trade_status === 'TRADE_FINISHED',
      identityOk: identityMatches,
      raw: this.safeNotice(body),
    };
  }

  /** 主动向支付宝查询交易（alipay.trade.query，验签）；用于回调丢失时的对账补单 */
  async queryTrade(orderNo: string): Promise<{ found: boolean; status: string; amount: number; tradeNo: string; outTradeNo: string }> {
    const sdk = this.sdk();
    const result = await sdk.exec('alipay.trade.query', { bizContent: { outTradeNo: orderNo } }, { validateSign: true });
    if (String(result.subCode || '') === 'ACQ.TRADE_NOT_EXIST') return { found: false, status: '', amount: 0, tradeNo: '', outTradeNo: orderNo };
    if (result.code !== '10000') throw new ServiceUnavailableException(`支付宝查询失败 ${result.code || ''} ${result.subCode || ''}`.trim());
    return {
      found: true,
      status: String(result.tradeStatus || ''),
      amount: this.toCents(String(result.totalAmount || '')),
      tradeNo: String(result.tradeNo || ''),
      outTradeNo: String(result.outTradeNo || ''),
    };
  }

  private toCents(value: string) {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
    if (!match) return 0;
    const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents : 0;
  }

  private safeNotice(body: Record<string, any>) {
    return Object.fromEntries(['app_id', 'seller_id', 'out_trade_no', 'trade_no', 'trade_status', 'total_amount', 'notify_time']
      .filter(key => typeof body[key] === 'string')
      .map(key => [key, String(body[key]).slice(0, 160)]));
  }
}
