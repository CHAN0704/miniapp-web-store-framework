import { Module } from '@nestjs/common';
import { ServicesController } from './services.controller';
import { ServicesService } from './services.service';
import { CopywritingService } from './copywriting.service';
import { DeliveryItemsModule } from '../delivery-items/delivery-items.module';

@Module({
  imports: [DeliveryItemsModule],
  controllers: [ServicesController],
  providers: [ServicesService, CopywritingService],
  exports: [ServicesService],
})
export class ServicesModule {}
