import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { AuthModule } from '../auth/auth.module';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';
import { MockProvider } from './providers/mock.provider';
import { WxPayProvider } from './providers/wxpay.provider';
import { AlipayProvider } from './providers/alipay.provider';
import { VirtualPayProvider } from './providers/virtualpay.provider';
import { DeliveryItemsModule } from '../delivery-items/delivery-items.module';
import { Bot47PaymentQuery } from '../bot47/payment-status.query';
import { PaymentStatusQuery } from './payment-status.contract';

@Module({
  imports: [DeliveryModule, AuthModule, DeliveryItemsModule],
  controllers: [PaymentController],
  providers: [PaymentService, MockProvider, WxPayProvider, AlipayProvider, VirtualPayProvider, Bot47PaymentQuery, { provide: PaymentStatusQuery, useExisting: Bot47PaymentQuery }],
  exports: [PaymentService, PaymentStatusQuery, Bot47PaymentQuery],
})
export class PaymentModule {}
