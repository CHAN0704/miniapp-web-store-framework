import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';

/**
 * 买家自助接口。
 *
 * 注意：取消订单接口只保留在 OrdersController（/orders/:id/cancel），
 * 这里不要再注册同名路由，否则 Express 会按注册顺序静默覆盖，导致死代码。
 */
@Controller()
export class Bot47BuyerController {
  constructor(private readonly accounts: AccountDeletionService) {}

  /** Body { confirm: "确认注销" }. */
  @Post('users/me/delete')
  @HttpCode(200)
  deleteMe(@Req() req: any, @Body() body: { confirm: string }) {
    return this.accounts.deleteSelf(req.user.id ?? req.user.sub, body?.confirm);
  }
}
