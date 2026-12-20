import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class SendCodeDto {
  @IsString()
  @IsIn(['EMAIL', 'SMS'])
  channel: 'EMAIL' | 'SMS';

  @IsString()
  @MaxLength(120)
  target: string;

  @IsString()
  @IsIn(['REGISTER', 'LOGIN', 'RESET_PASSWORD', 'BIND_EMAIL', 'BIND_PHONE'])
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'BIND_EMAIL' | 'BIND_PHONE';
}

export class PhoneCodeDto {
  @IsString() @Matches(/^(?:\+86)?1[3-9]\d{9}$/, { message: '请输入中国大陆手机号' }) phone: string;
  @IsString() @Matches(/^\d{6}$/) code: string;
}
export class PhoneAuthDto extends PhoneCodeDto {
  @IsString() @IsIn(['login', 'register']) mode: 'login' | 'register';
  @ValidateIf(dto => dto.mode === 'register' || dto.username !== undefined)
  @IsString() @Matches(/^[a-zA-Z0-9_]{3,24}$/, { message: '用户名需为 3–24 位字母、数字或下划线' }) username?: string;
  @ValidateIf(dto => dto.mode === 'register' || dto.password !== undefined)
  @IsString() @MinLength(8) @MaxLength(64) password?: string;
}
export class PhoneResetDto extends PhoneCodeDto {
  @IsString() @MinLength(8) @MaxLength(64) newPassword: string;
}
export class WechatStartDto {
  @IsString() @IsIn(['official', 'web']) mode: 'official' | 'web';
  @IsString() @Matches(/^[a-f0-9]{64}$/) verifier: string;
}
export class WechatExchangeDto {
  @IsString() @MinLength(1) @MaxLength(512) code: string;
  @IsString() @Matches(/^[a-f0-9]{48}$/) state: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) verifier: string;
}

export class EmailAuthDto {
  @IsEmail({}, { message: '请输入正确的邮箱地址' })
  email: string;
  @IsString() @IsIn(['login', 'register']) mode: 'login' | 'register';
  @IsString() @Matches(/^\d{6}$/, { message: '验证码需为 6 位数字' }) code: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(64) password?: string;
  @IsOptional() @IsString() @MaxLength(40) nickname?: string;
  @IsOptional() @IsString() @Matches(/^[a-zA-Z0-9_]{3,24}$/) username?: string;
}

export class ResetPasswordDto {
  @IsEmail({}, { message: '请输入正确的邮箱地址' }) email: string;
  @IsString() @Matches(/^\d{6}$/) code: string;
  @IsString() @MinLength(8) @MaxLength(64) newPassword: string;
}

export class BindAdminEmailDto {
  @IsEmail({}, { message: '请输入正确的邮箱地址' }) email: string;
  @IsString() @Matches(/^\d{6}$/) code: string;
}

export class AccountLoginDto {
  @IsString()
  @Matches(/^(?:[a-zA-Z0-9_]{3,24}|[^\s@]+@[^\s@]+\.[^\s@]+)$/, { message: '请输入账号或邮箱地址' })
  @MaxLength(120)
  username: string;

  @IsString()
  @MinLength(1, { message: '请输入密码' })
  @MaxLength(64, { message: '密码不能超过 64 个字符' })
  password: string;
}

export class AccountRegisterDto extends AccountLoginDto {
  @IsEmail({}, { message: '注册必须填写正确的邮箱地址' }) @MaxLength(120)
  email: string;
  @IsString() @Matches(/^\d{6}$/, { message: '请输入 6 位邮箱验证码' })
  code: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(512)
  miniCode?: string;
  @IsString()
  @Matches(/^[a-zA-Z0-9_]{3,24}$/, { message: '账号需为 3–24 位字母、数字或下划线' })
  username: string;
  @IsString()
  @MinLength(8, { message: '密码至少需要 8 个字符' })
  @MaxLength(64, { message: '密码不能超过 64 个字符' })
  password: string;
}

export class WxLoginDto {
  @IsString()
  @MinLength(1, { message: '缺少登录凭证 code' })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  nickname?: string;

  @IsOptional()
  @IsString()
  avatar?: string;
}

export class AdminLoginDto {
  @IsString()
  @MinLength(1, { message: '请输入用户名' })
  username: string;

  @IsString()
  @MinLength(1, { message: '请输入密码' })
  password: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  nickname?: string;

  @IsOptional()
  @IsString()
  avatar?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}
