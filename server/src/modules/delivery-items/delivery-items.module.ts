import { Module } from '@nestjs/common';
import { AdminDeliveryItemsController, DeliveryItemsController } from './delivery-items.controller';
import { DeliveryItemsService } from './delivery-items.service';

@Module({
  controllers: [DeliveryItemsController, AdminDeliveryItemsController],
  providers: [DeliveryItemsService],
  exports: [DeliveryItemsService],
})
export class DeliveryItemsModule {}
