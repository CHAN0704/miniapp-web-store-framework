import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto, PayOrderDto, QueryOrderDto } from './dto/order.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body() dto: CreateOrderDto) {
    return this.orders.create(userId, dto);
  }

  @Get()
  list(@CurrentUser('id') userId: string, @Query() q: QueryOrderDto) {
    return this.orders.list(userId, q);
  }

  @Get(':id')
  detail(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.detail(userId, id);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.cancel(userId, id);
  }

  /** BOT-48: buyer soft-deletes a cancelled / timed-out order (404 if not owner). */
  @Delete(':id')
  remove(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.removeByUser(userId, id);
  }

  @Post(':id/pay')
  pay(@CurrentUser('id') userId: string, @Param('id') id: string, @Body() dto: PayOrderDto) {
    return this.orders.pay(userId, id, dto.method, dto.miniCode, dto.client);
  }

  @Post(':id/payment-status')
  paymentStatus(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.paymentStatus(userId, id);
  }

  @Get(':id/delivery')
  delivery(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.getDelivery(userId, id);
  }

  @Post(':id/confirm')
  confirm(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.orders.confirm(userId, id);
  }
}
