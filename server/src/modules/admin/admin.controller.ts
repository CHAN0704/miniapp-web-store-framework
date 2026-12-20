import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AdminService } from './admin.service';
import { UsersService } from '../users/users.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { QueryOrderDto } from '../orders/dto/order.dto';
import { ManualDeliverDto } from '../delivery/dto/delivery.dto';

@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly users: UsersService,
  ) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  // ---------------------------------------------------------------- 订单

  @Get('orders')
  listOrders(@Query() q: QueryOrderDto) {
    return this.admin.listOrders(q);
  }

  @Get('orders/:id')
  orderDetail(@Param('id') id: string) {
    return this.admin.orderDetail(id);
  }

  @Post('orders/:id/deliver')
  deliver(
    @Param('id') id: string,
    @Body() dto: ManualDeliverDto,
    @CurrentUser('username') operator: string,
  ) {
    return this.admin.deliver(id, dto, operator || 'ADMIN');
  }

  @Post('orders/:id/refund')
  refund(@Param('id') id: string) {
    return this.admin.refund(id);
  }

  @Get('deliveries/pending')
  pending() {
    return this.admin.pendingDeliveries();
  }

  // ---------------------------------------------------------------- 用户

  @Get('users')
  listUsers(
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.users.list(keyword, Number(page) || 1, Number(pageSize) || 20);
  }

  @Patch('users/:id/status')
  setUserStatus(@Param('id') id: string, @Body('status') status: 'ACTIVE' | 'BANNED') {
    return this.users.setStatus(id, status);
  }

  // ---------------------------------------------------------------- 设置

  @Get('settings')
  getSettings() {
    return this.admin.getSettings();
  }

  @Patch('settings')
  updateSettings(@Body() body: Record<string, string>) {
    return this.admin.updateSettings(body);
  }
}
