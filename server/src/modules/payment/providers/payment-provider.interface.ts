export interface PayRequest {
  orderNo: string;
  amount: number; // 分
  description: string;
  openid?: string;
  expireAt?: Date;
}

export interface PayResult {
  /** 是否已直接完成（mock 为 true，微信为 false 需前端调起支付） */
  paid: boolean;
  /** 微信 JSAPI 调起参数 */
  payParams?: Record<string, string>;
  /** Signed hosted checkout URL for browser-based providers. */
  redirectUrl?: string;
  tradeNo?: string;
  raw?: any;
}

export interface PaymentProvider {
  readonly name: string;
  pay(req: PayRequest): Promise<PayResult>;
  /** 校验并解析回调；rawBody 用于微信支付 APIv3 原文字符串验签 */
  verifyNotify?(
    headers: Record<string, any>,
    body: any,
    rawBody?: string | Buffer,
  ): Promise<{ orderNo: string; tradeNo: string; success: boolean; amount?: number }>;
}
