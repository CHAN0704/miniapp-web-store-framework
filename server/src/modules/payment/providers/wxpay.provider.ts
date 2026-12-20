import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDecipheriv, createSign, createVerify, randomBytes, X509Certificate } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { PaymentProvider, PayRequest, PayResult } from './payment-provider.interface';

/** 小程序真实 openid 以 o 开头；email_/web_/wx_/dev_/admin 等占位账号标识一律不是。 */
export function isMiniOpenid(openid?: string | null): openid is string {
  return typeof openid === 'string' && /^o[A-Za-z0-9_-]{15,63}$/.test(openid);
}

type NotifyResult = {
  orderNo: string;
  tradeNo: string;
  success: boolean;
  amount: number;
};

/**
 * 微信支付 APIv3 小程序 JSAPI。
 *
 * 需要：
 * - WX_APPID（小程序 AppID，须与商户号绑定）
 * - WXPAY_MCHID / WXPAY_SERIAL_NO / WXPAY_API_V3_KEY
 * - WXPAY_PRIVATE_KEY_PATH（商户 API 证书私钥 apiclient_key.pem）
 * - WXPAY_NOTIFY_URL（HTTPS 回调，默认 /api/payment/notify）
 * - 回调验签：WXPAY_PUBLIC_KEY_PATH + WXPAY_PUBLIC_KEY_ID（微信支付公钥模式）
 *   或 WXPAY_PLATFORM_CERT_PATH（平台证书 PEM）
 */
@Injectable()
export class WxPayProvider implements PaymentProvider {
  readonly name = 'wxpay';
  private readonly logger = new Logger(WxPayProvider.name);
  private readinessCache?: { available: boolean; reason: string; expiresAt: number };

  constructor(private readonly config: ConfigService) {}

  get configured() {
    const privatePath = this.config.get<string>('WXPAY_PRIVATE_KEY_PATH');
    return Boolean(
      this.config.get('WX_APPID') &&
        this.config.get('WXPAY_MCHID') &&
        this.config.get('WXPAY_SERIAL_NO') &&
        this.config.get('WXPAY_API_V3_KEY') &&
        this.config.get('WXPAY_NOTIFY_URL') &&
        privatePath &&
        existsSync(resolve(process.cwd(), privatePath)),
    );
  }

  private get verifyConfigured() {
    const pubPath = this.config.get<string>('WXPAY_PUBLIC_KEY_PATH');
    const pubId = this.config.get<string>('WXPAY_PUBLIC_KEY_ID');
    if (pubPath && pubId && existsSync(resolve(process.cwd(), pubPath))) return true;
    const certPath = this.config.get<string>('WXPAY_PLATFORM_CERT_PATH');
    return Boolean(certPath && existsSync(resolve(process.cwd(), certPath)));
  }

  async readiness(): Promise<{ available: boolean; reason: string }> {
    if (!this.configured) {
      return { available: false, reason: '微信支付尚未完成商户接口配置' };
    }
    if (!this.verifyConfigured) {
      return {
        available: false,
        reason: '微信支付回调验签材料缺失：请配置 WXPAY_PUBLIC_KEY_PATH+WXPAY_PUBLIC_KEY_ID 或 WXPAY_PLATFORM_CERT_PATH',
      };
    }
    if (this.readinessCache && this.readinessCache.expiresAt > Date.now()) {
      return this.readinessCache;
    }
    try {
      this.loadMerchantPrivateKey();
      this.loadVerifyKey();
      const result = { available: true, reason: '' };
      this.readinessCache = { ...result, expiresAt: Date.now() + 300000 };
      return result;
    } catch {
      const result = { available: false, reason: '微信支付证书或密钥无法读取，请检查服务器配置' };
      this.readinessCache = { ...result, expiresAt: Date.now() + 30000 };
      return result;
    }
  }

  private loadMerchantPrivateKey() {
    const privatePath = this.config.get<string>('WXPAY_PRIVATE_KEY_PATH');
    if (!privatePath) throw new ServiceUnavailableException('微信支付商户私钥路径未配置');
    const file = resolve(process.cwd(), privatePath);
    if (!existsSync(file)) throw new ServiceUnavailableException('微信支付商户私钥文件缺失');
    const pem = readFileSync(file, 'utf8');
    if (!pem.includes('PRIVATE KEY')) throw new ServiceUnavailableException('微信支付商户私钥格式无效');
    return pem;
  }

  private loadVerifyKey(serial?: string) {
    const pubPath = this.config.get<string>('WXPAY_PUBLIC_KEY_PATH');
    const pubId = this.config.get<string>('WXPAY_PUBLIC_KEY_ID');
    if (pubPath && pubId) {
      if (serial && serial !== pubId) {
        throw new BadRequestException('微信支付回调证书序列号与配置的公钥 ID 不匹配');
      }
      const file = resolve(process.cwd(), pubPath);
      if (!existsSync(file)) throw new ServiceUnavailableException('微信支付平台公钥文件缺失');
      const pem = readFileSync(file, 'utf8');
      if (!pem.includes('PUBLIC KEY') && !pem.includes('CERTIFICATE')) {
        throw new ServiceUnavailableException('微信支付平台公钥格式无效');
      }
      return pem;
    }

    const certPath = this.config.get<string>('WXPAY_PLATFORM_CERT_PATH');
    if (!certPath) throw new ServiceUnavailableException('微信支付回调验签材料未配置');
    const file = resolve(process.cwd(), certPath);
    if (!existsSync(file)) throw new ServiceUnavailableException('微信支付平台证书文件缺失');
    const pem = readFileSync(file, 'utf8');
    if (serial) {
      try {
        const cert = new X509Certificate(pem);
        if (cert.serialNumber.replace(/^0+/, '').toLowerCase() !== serial.replace(/^0+/, '').toLowerCase()) {
          // 允许文件是证书或仅校验存在；部分部署会轮换序列号，严格匹配失败时仍尝试验签并在验签失败时拒绝
          this.logger.warn('平台证书序列号与回调 Wechatpay-Serial 不一致，将继续尝试验签');
        }
      } catch {
        /* pem 也可能是裸公钥 */
      }
    }
    return pem;
  }

  private isMiniOpenid(openid?: string) {
    return isMiniOpenid(openid);
  }

  private signMessage(message: string, privateKey: string) {
    const signer = createSign('RSA-SHA256');
    signer.update(message);
    signer.end();
    return signer.sign(privateKey, 'base64');
  }

  private authorization(method: string, urlPath: string, body: string, privateKey: string) {
    const mchid = this.config.get<string>('WXPAY_MCHID')!;
    const serialNo = this.config.get<string>('WXPAY_SERIAL_NO')!;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = randomBytes(16).toString('hex');
    const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`;
    const signature = this.signMessage(message, privateKey);
    return {
      authorization: `WECHATPAY2-SHA256-RSA2048 mchid="${mchid}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${serialNo}"`,
      timestamp,
      nonce,
    };
  }

  async pay(req: PayRequest): Promise<PayResult> {
    if (!Number.isSafeInteger(req.amount) || req.amount < 1) {
      throw new BadRequestException('订单金额无效');
    }
    const readiness = await this.readiness();
    if (!readiness.available) throw new ServiceUnavailableException(readiness.reason);

    if (!this.isMiniOpenid(req.openid)) {
      throw new BadRequestException('请使用微信小程序登录并授权后再支付（当前账号未绑定微信）');
    }

    const appid = this.config.get<string>('WX_APPID')!;
    const mchid = this.config.get<string>('WXPAY_MCHID')!;
    const notifyUrl = this.config.get<string>('WXPAY_NOTIFY_URL')!;
    const site = new URL(this.config.get<string>('PUBLIC_BASE_URL') || this.config.get<string>('ALIPAY_SITE_URL') || 'http://127.0.0.1:3000');
    const configuredNotify = new URL(notifyUrl);
    if (configuredNotify.protocol !== 'https:' || configuredNotify.pathname !== '/api/payment/notify' || configuredNotify.search) {
      throw new ServiceUnavailableException('微信支付异步通知地址须为本站 HTTPS /api/payment/notify');
    }
    // 允许 notify 域名与站点域名一致；若仅配置了 localhost 开发地址则上面已因 https 失败
    if (site.protocol === 'https:' && configuredNotify.hostname !== site.hostname) {
      this.logger.warn(`WXPAY_NOTIFY_URL host=${configuredNotify.hostname} 与站点 host=${site.hostname} 不一致`);
    }

    const description = (req.description || '数字服务').replace(/[\r\n]/g, ' ').trim().slice(0, 127) || '数字服务';
    const bodyObj: Record<string, any> = {
      appid,
      mchid,
      description,
      out_trade_no: req.orderNo,
      notify_url: notifyUrl,
      amount: { total: req.amount, currency: 'CNY' },
      payer: { openid: req.openid },
    };
    if (req.expireAt && req.expireAt.getTime() > Date.now()) {
      // RFC3339，微信要求东八区
      const expire = new Date(req.expireAt.getTime());
      const pad = (n: number) => String(n).padStart(2, '0');
      const offset = -expire.getTimezoneOffset();
      const sign = offset >= 0 ? '+' : '-';
      const abs = Math.abs(offset);
      bodyObj.time_expire = `${expire.getFullYear()}-${pad(expire.getMonth() + 1)}-${pad(expire.getDate())}T${pad(expire.getHours())}:${pad(expire.getMinutes())}:${pad(expire.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    }

    const body = JSON.stringify(bodyObj);
    const privateKey = this.loadMerchantPrivateKey();
    const urlPath = '/v3/pay/transactions/jsapi';
    const { authorization } = this.authorization('POST', urlPath, body, privateKey);

    let response: Response;
    try {
      response = await fetch(`https://api.mch.weixin.qq.com${urlPath}`, {
        method: 'POST',
        headers: {
          Authorization: authorization,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'demo_store-store-wxpay/1.0',
        },
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new ServiceUnavailableException('微信支付下单请求失败，请稍后重试');
    }

    const text = await response.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }

    if (!response.ok || !data.prepay_id) {
      const msg = String(data.message || data.code || '下单失败');
      this.logger.warn(`微信 JSAPI 下单失败 HTTP ${response.status}: ${msg}`);
      throw new ServiceUnavailableException(`微信支付下单失败：${msg}`);
    }

    const prepayId = String(data.prepay_id);
    const timeStamp = Math.floor(Date.now() / 1000).toString();
    const nonceStr = randomBytes(16).toString('hex');
    const pkg = `prepay_id=${prepayId}`;
    const payMessage = `${appid}\n${timeStamp}\n${nonceStr}\n${pkg}\n`;
    const paySign = this.signMessage(payMessage, privateKey);

    return {
      paid: false,
      payParams: {
        appId: appid,
        timeStamp,
        nonceStr,
        package: pkg,
        signType: 'RSA',
        paySign,
      },
      raw: { provider: 'wxpay', product: 'JSAPI' },
    };
  }

  /** BOT-48: read-only order query (GET /v3/pay/transactions/out-trade-no). Never creates, closes or refunds.
   *  The response signature is verified with the platform key; anything unverifiable is UNKNOWN. */
  async queryOrder(orderNo: string): Promise<{ state: 'PAID' | 'NOT_PAID' | 'UNKNOWN'; tradeNo: string; amount: number; tradeState: string }> {
    const unknown = (tradeState = '') => ({ state: 'UNKNOWN' as const, tradeNo: '', amount: 0, tradeState });
    if (!this.configured || !this.verifyConfigured || !/^[A-Za-z0-9_\-|*]{6,32}$/.test(orderNo)) return unknown();
    const mchid = this.config.get<string>('WXPAY_MCHID')!;
    const urlPath = `/v3/pay/transactions/out-trade-no/${encodeURIComponent(orderNo)}?mchid=${encodeURIComponent(mchid)}`;
    let response: Response;
    let text = '';
    try {
      const { authorization } = this.authorization('GET', urlPath, '', this.loadMerchantPrivateKey());
      response = await fetch(`https://api.mch.weixin.qq.com${urlPath}`, {
        method: 'GET',
        headers: { Authorization: authorization, Accept: 'application/json', 'User-Agent': 'demo_store-store-wxpay/1.0' },
        signal: AbortSignal.timeout(15000),
      });
      text = await response.text();
    } catch {
      return unknown();
    }
    const h = (k: string) => response.headers.get(k) || '';
    const ts = h('wechatpay-timestamp'), nonce = h('wechatpay-nonce'), sig = h('wechatpay-signature'), serial = h('wechatpay-serial');
    if (!ts || !nonce || !sig || !serial || !Number.isFinite(Number(ts)) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return unknown();
    try {
      const v = createVerify('RSA-SHA256');
      v.update(`${ts}\n${nonce}\n${text}\n`);
      v.end();
      if (!v.verify(this.loadVerifyKey(serial), sig, 'base64')) return unknown();
    } catch {
      return unknown();
    }
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { return unknown(); }
    if (response.status === 404 && data.code === 'ORDER_NOT_EXIST') return { state: 'NOT_PAID', tradeNo: '', amount: 0, tradeState: 'ORDER_NOT_EXIST' };
    if (!response.ok) return unknown();
    if (String(data.out_trade_no || '') !== orderNo || (data.mchid && String(data.mchid) !== mchid)) return unknown();
    const tradeState = String(data.trade_state || '');
    const amount = Number(data?.amount?.total || 0);
    if (tradeState === 'SUCCESS') {
      return data.transaction_id && Number.isSafeInteger(amount) && amount > 0
        ? { state: 'PAID', tradeNo: String(data.transaction_id), amount, tradeState }
        : unknown(tradeState);
    }
    if (['NOTPAY', 'CLOSED', 'PAYERROR', 'REVOKED'].includes(tradeState)) return { state: 'NOT_PAID', tradeNo: '', amount: 0, tradeState };
    return unknown(tradeState); // USERPAYING / REFUND / others -> manual or next scan
  }

  async verifyNotify(
    headers: Record<string, any>,
    body: any,
    rawBody?: string | Buffer,
  ): Promise<NotifyResult> {
    const fail = (): NotifyResult => ({ orderNo: '', tradeNo: '', success: false, amount: 0 });
    if (!this.configured || !this.verifyConfigured) return fail();

    const timestamp = String(headers['wechatpay-timestamp'] || headers['Wechatpay-Timestamp'] || '');
    const nonce = String(headers['wechatpay-nonce'] || headers['Wechatpay-Nonce'] || '');
    const signature = String(headers['wechatpay-signature'] || headers['Wechatpay-Signature'] || '');
    const serial = String(headers['wechatpay-serial'] || headers['Wechatpay-Serial'] || '');
    if (!timestamp || !nonce || !signature || !serial) return fail();

    // 拒绝过期回调（5 分钟）
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return fail();

    const raw = typeof rawBody === 'string'
      ? rawBody
      : Buffer.isBuffer(rawBody)
        ? rawBody.toString('utf8')
        : JSON.stringify(body ?? {});
    const message = `${timestamp}\n${nonce}\n${raw}\n`;

    let publicKey: string;
    try {
      publicKey = this.loadVerifyKey(serial);
    } catch {
      return fail();
    }

    const verifier = createVerify('RSA-SHA256');
    verifier.update(message);
    verifier.end();
    let ok = false;
    try {
      ok = verifier.verify(publicKey, signature, 'base64');
    } catch {
      ok = false;
    }
    if (!ok) return fail();

    const resource = body?.resource;
    if (!resource?.ciphertext || !resource?.nonce) return fail();

    let plain: any;
    try {
      plain = this.decryptResource(resource);
    } catch {
      return fail();
    }

    const orderNo = String(plain.out_trade_no || '');
    const tradeNo = String(plain.transaction_id || '');
    const amount = Number(plain?.amount?.total || 0);
    const success = plain.trade_state === 'SUCCESS' && Number.isSafeInteger(amount) && amount >= 1 && !!orderNo && !!tradeNo;
    return { orderNo, tradeNo, success, amount: Number.isSafeInteger(amount) ? amount : 0 };
  }

  private decryptResource(resource: { ciphertext: string; nonce: string; associated_data?: string }) {
    const apiKey = this.config.get<string>('WXPAY_API_V3_KEY') || '';
    if (apiKey.length !== 32) throw new Error('invalid api v3 key');
    const ciphertext = Buffer.from(resource.ciphertext, 'base64');
    if (ciphertext.length <= 16) throw new Error('ciphertext too short');
    const data = ciphertext.subarray(0, ciphertext.length - 16);
    const tag = ciphertext.subarray(ciphertext.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(apiKey, 'utf8'), Buffer.from(resource.nonce, 'utf8'));
    if (resource.associated_data) {
      decipher.setAAD(Buffer.from(resource.associated_data, 'utf8'));
    }
    decipher.setAuthTag(tag);
    const decoded = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(decoded);
  }
}
