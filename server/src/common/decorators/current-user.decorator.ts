import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** 取当前登录用户（JWT 已验证）；可传字段名，如 @CurrentUser('id') */
export const CurrentUser = createParamDecorator((data: string, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest();
  return data ? req.user?.[data] : req.user;
});
