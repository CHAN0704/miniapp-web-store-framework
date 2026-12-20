export interface VirtualPayParams {
  mode: 'short_series_goods';
  signData: string;
  paySig: string;
  signature: string;
}

interface DeviceInfo { platform?: string; system?: string; version?: string; SDKVersion?: string }
declare const wx: {
  getDeviceInfo?: () => DeviceInfo;
  getAppBaseInfo?: () => DeviceInfo;
  getSystemInfoSync?: () => DeviceInfo;
  canIUse?: (api: string) => boolean;
  requestVirtualPayment?: (options: VirtualPayParams & { success: () => void; fail: (error: any) => void }) => void;
};

function info(read?: () => DeviceInfo): DeviceInfo {
  try { return read?.() || {}; } catch { return {}; }
}
function older(version: string | undefined, minimum: number[]) {
  const parts = version?.match(/\d+(?:\.\d+)*/)?.[0].split('.').map(Number);
  if (!parts) return false;
  for (let i = 0; i < minimum.length; i++) {
    const value = parts[i] ?? 0;
    if (value !== minimum[i]) return value < minimum[i];
  }
  return false;
}

// 微信根据设备自动路由到 Apple 或微信支付。这里只检查客户端可判断的条件。
export function virtualPaymentSupport(amount?: number) {
  const unavailable = '当前微信版本暂不支持虚拟支付，请更新微信后重试';
  if (process.env.TARO_ENV !== 'weapp' || typeof wx === 'undefined') return { ios: false, reason: unavailable };
  const device = info(wx.getDeviceInfo);
  const app = info(wx.getAppBaseInfo);
  const fallback = !device.platform || !device.system || !app.version ? info(wx.getSystemInfoSync) : {};
  const system = device.system || fallback.system || '';
  const platform = device.platform || fallback.platform || '';
  const ios = /^(ios|ipados)$/i.test(platform) || (!platform && /^(ios|ipados)\s/i.test(system));
  const reasons: string[] = [];
  if (ios) {
    if (older(system, [15])) reasons.push('请将系统升级到 iOS 15 或更高版本');
    if (older(app.version || fallback.version, [8, 0, 68])) reasons.push('请将微信升级到 8.0.68 或更高版本');
    if (amount !== undefined && amount < 100) reasons.push('Apple 应用内购买的最低支付金额为 1 元');
  }
  if (!reasons.length) {
    let supported = typeof wx.requestVirtualPayment === 'function';
    if (supported && older(app.SDKVersion || fallback.SDKVersion, [2, 19, 2])) {
      try { supported = !!wx.canIUse?.('requestVirtualPayment'); } catch { /* 以原生接口为准 */ }
    }
    if (!supported) reasons.push(unavailable);
  }
  return { ios, reason: reasons.join('。') };
}

export class VirtualPaymentError extends Error {
  constructor(message: string, readonly uncertain = false, readonly cancelled = false) { super(message); }
}

function paymentFailure(error: any, ios: boolean) {
  const rawCode = error?.errCode ?? error?.err_code;
  const code = rawCode == null || rawCode === '' ? NaN : Number(rawCode);
  const raw = String(error?.errMsg || error?.err_msg || error?.message || '');
  if (code === -2 || /cancel|取消/i.test(raw)) return new VirtualPaymentError('已取消支付', false, true);
  const messages: Record<number, string> = {
    [-4]: '本次交易未通过平台安全校验，请稍后再试',
    [-15002]: '本次支付单已使用，请先核对订单状态',
    [-15005]: '微信支付授权已过期，请重新发起支付',
    [-15007]: '微信支付授权已过期，请重新发起支付',
    [-15008]: '商户支付开通流程尚未完成，请联系客服',
    [-15010]: '该商品的虚拟支付配置尚未生效，请联系客服',
    [-15013]: '商品价格与微信道具价格不一致，请联系客服',
    [-15014]: '微信道具正在生效中，请稍后再试',
    [-15017]: '商户收款暂时受限，请联系客服',
    [-15018]: '商品未通过微信道具审核，请联系客服',
    [-15019]: '商户收款暂时受限，请联系客服',
    [-15020]: '操作过快，请稍候再试',
    [-15021]: '交易请求较多，请稍后再试',
  };
  let message = messages[code];
  if (!message && /简称|display.?name|short.?name/i.test(raw)) message = '商店的 Apple 支付名称尚未配置完成，请联系客服';
  if (!message && ios && /地区|区域|storefront|region/i.test(raw)) message = '请确认使用中国大陆地区的 App Store 账户';
  if (!message && /not support|不支持|version too low/i.test(raw)) message = '当前设备暂不支持此支付方式，请检查系统与微信版本';
  const uncertain = !message || code === -15002;
  if (!message) message = ios ? 'Apple 应用内购买暂未完成，请确认使用中国大陆 App Store 账户并允许 App 内购买' : '支付暂未完成，请查看订单结果后再重试';
  return new VirtualPaymentError(message + (Number.isSafeInteger(code) ? '（错误码 ' + code + '）' : ''), uncertain);
}

/** 保留服务器签名原文。原生回调可能丢失，超时后只查原订单，不自动再扣款。 */
export function requestVirtualPayment(params: VirtualPayParams): Promise<void> {
  return new Promise((resolve, reject) => {
    const support = virtualPaymentSupport();
    if (support.reason) return reject(new VirtualPaymentError(support.reason));
    if (params.mode !== 'short_series_goods' || typeof params.signData !== 'string' || !params.paySig || !params.signature) {
      return reject(new VirtualPaymentError('虚拟支付参数异常，请返回后重试'));
    }
    const timer = setTimeout(() => reject(new VirtualPaymentError('未收到付款结果，请先查询订单，切勿重复付款', true)), 90000);
    const fail = (error: unknown) => { clearTimeout(timer); reject(paymentFailure(error, support.ios)); };
    try {
      wx.requestVirtualPayment!({ ...params, success: () => { clearTimeout(timer); resolve(); }, fail });
    } catch (error) { fail(error); }
  });
}

export const isPaidOrderStatus = (status?: string) => ['PAID', 'DELIVERED', 'COMPLETED'].includes(status || '');
