import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateOrderDto {
  @IsString({ message: '请选择服务' })
  serviceId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  remark?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  contact?: string;
}

export class PayOrderDto {
  @IsIn(['wechat', 'alipay', 'balance', 'virtual'], { message: '不支持的支付方式' })
  method: 'wechat' | 'alipay' | 'balance' | 'virtual';

  @IsOptional()
  @IsIn(['weapp', 'h5'])
  client?: 'weapp' | 'h5';

  /** 小程序 wx.login 一次性 code：服务端兑换真实 openid 后用于 JSAPI 支付。 */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  miniCode?: string;
}

export class QueryOrderDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  keyword?: string;

  @IsOptional()
  page?: string;

  @IsOptional()
  pageSize?: string;
}
