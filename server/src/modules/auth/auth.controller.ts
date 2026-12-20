import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AccountLoginDto, AccountRegisterDto, AdminLoginDto, BindAdminEmailDto, EmailAuthDto, ResetPasswordDto, SendCodeDto, UpdateProfileDto, WxLoginDto } from './dto/auth.dto';
import { AuthThrottleGuard } from './auth-throttle.guard';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PhoneAuthDto, PhoneCodeDto, PhoneResetDto, WechatStartDto, WechatExchangeDto } from './dto/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('providers')
  providers() { return this.auth.providers(); }

  @Public() @UseGuards(AuthThrottleGuard) @Post('phone-auth')
  phoneAuth(@Body() dto: PhoneAuthDto) { return this.auth.phoneAuth(dto); }

  @Public() @UseGuards(AuthThrottleGuard) @Post('phone-reset-password')
  phoneReset(@Body() dto: PhoneResetDto) { return this.auth.phoneReset(dto); }

  @UseGuards(AuthThrottleGuard) @Post('bind-phone')
  bindPhone(@CurrentUser('id') userId: string, @Body() dto: PhoneCodeDto) { return this.auth.bindPhone(userId, dto); }

  @Public() @UseGuards(AuthThrottleGuard) @Post('wechat/start')
  wechatStart(@Body() dto: WechatStartDto) { return this.auth.wechatStart(dto); }

  @Public() @UseGuards(AuthThrottleGuard) @Post('wechat/exchange')
  wechatExchange(@Body() dto: WechatExchangeDto) { return this.auth.wechatExchange(dto); }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('send-code')
  sendCode(@Body() dto: SendCodeDto) { return this.auth.sendCode(dto); }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('email-auth')
  emailAuth(@Body() dto: EmailAuthDto) { return this.auth.emailAuth(dto); }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) { return this.auth.resetPassword(dto); }

  @Post('admin-recovery-email')
  bindAdminRecoveryEmail(@CurrentUser('id') userId: string, @Body() dto: BindAdminEmailDto) {
    return this.auth.bindAdminRecoveryEmail(userId, dto);
  }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('register')
  register(@Body() dto: AccountRegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('login')
  login(@Body() dto: AccountLoginDto) {
    return this.auth.accountLogin(dto);
  }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('wx-login')
  wxLogin(@Body() dto: WxLoginDto) {
    return this.auth.wxLogin(dto);
  }

  @Public()
  @UseGuards(AuthThrottleGuard)
  @Post('admin-login')
  adminLogin(@Body() dto: AdminLoginDto) {
    return this.auth.adminLogin(dto);
  }

  @Get('profile')
  profile(@CurrentUser('id') userId: string) {
    return this.auth.profile(userId);
  }

  @Patch('profile')
  updateProfile(@CurrentUser('id') userId: string, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(userId, dto);
  }
}
