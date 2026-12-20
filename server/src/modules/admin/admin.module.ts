import { VisitsModule } from '../visits/visits.module';
import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { UsersModule } from '../users/users.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [DeliveryModule, UsersModule, VisitsModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
