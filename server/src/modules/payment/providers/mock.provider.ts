import { Injectable, Logger } from '@nestjs/common';
import { PaymentProvider, PayRequest, PayResult } from './payment-provider.interface';

/**
 * 开发/演示用支付通道：直接返回成功。
 * 上线时把 .env 里 PAY_PROVIDER 改成 wxpay 即可切换，业务代码零改动。
 */
@Injectable()
export class MockProvider implements PaymentProvider {
  readonly name = 'mock';
  private readonly logger = new Logger(MockProvider.name);

  async pay(req: PayRequest): Promise<PayResult> {
    this.logger.log(`[MOCK] 支付成功 ${req.orderNo} 金额=${req.amount / 100}元`);
    return {
      paid: true,
      tradeNo: `MOCK${Date.now()}${Math.floor(Math.random() * 1000)}`,
      raw: { provider: 'mock', orderNo: req.orderNo, amount: req.amount },
    };
  }
}
