import { Body, Controller, Get, Headers, Post, Query, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { PaymentService } from './payment.service';
import { Public } from '../../common/decorators/public.decorator';

@Controller('payment')
export class PaymentController {
  constructor(private readonly payment: PaymentService) {}

  @Public()
  @Get('methods')
  methods(@Query('client') client?: string, @Query('serviceId') serviceId?: string, @Query('orderId') orderId?: string) {
    return this.payment.methods(client, serviceId, orderId);
  }

  /** 微信支付结果回调（无需登录，靠签名校验；用 @Res 绕过统一包装） */
  @Public()
  @Post('notify')
  async notify(
    @Headers() headers: Record<string, any>,
    @Body() body: any,
    @Req() req: Request & { rawBody?: Buffer },
    @Res() response: Response,
  ) {
    const result = await this.payment.handleNotify(headers, body, req.rawBody);
    response.status(200).json(result);
  }

  @Public()
  @Post('alipay/notify')
  async alipayNotify(@Body() body: Record<string, any>, @Res() response: Response) {
    const accepted = await this.payment.handleAlipayNotify(body);
    response.status(200).type('text/plain').send(accepted ? 'success' : 'failure');
  }

  @Public()
  @Get('alipay/return')
  async alipayReturn(@Query('orderNo') orderNo: string, @Res() response: Response) {
    const html = await this.payment.alipayReturn(orderNo || '');
    response.status(200).set('Content-Type', 'text/html; charset=utf-8').send(html);
  }
}
