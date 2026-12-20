import { BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, randomUUID } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountLoginDto, AccountRegisterDto, AdminLoginDto, BindAdminEmailDto, EmailAuthDto, ResetPasswordDto, SendCodeDto, UpdateProfileDto, WxLoginDto } from './dto/auth.dto';
import { MailService } from './mail.service';
import { SmsService } from './sms.service';
import { WechatService } from './wechat.service';
import { PhoneAuthDto, PhoneCodeDto, PhoneResetDto, WechatStartDto, WechatExchangeDto } from './dto/auth.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly sending = new Set<string>();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private mail: MailService,
    private sms: SmsService,
    private wechat: WechatService,
  ) {}

  async register(dto: AccountRegisterDto) {
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(dto.username || '')) throw new BadRequestException('用户名需为 3–24 位字母、数字或下划线');
    const email = (dto.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) throw new BadRequestException('注册必须填写正确的邮箱地址');
    if (!dto.password || dto.password.length < 8 || dto.password.length > 64) throw new BadRequestException('密码需为 8–64 个字符');
    if (Buffer.byteLength(dto.password, 'utf8') > 72) throw new BadRequestException('密码过长，请减少字符数量');
    if (!/^\d{6}$/.test(dto.code || '')) throw new BadRequestException('请输入 6 位邮箱验证码');
    const username = dto.username.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { username } });
    const reserved = await this.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { username: true } });
    if (existing || reserved.some((user) => user.username?.toLowerCase() === username)) throw new ConflictException('该账号已被使用，请换一个');
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('该邮箱已注册，请直接登录');
    const openid = dto.miniCode ? await this.wechat.mini(dto.miniCode) : `web_${randomUUID()}`;
    if (dto.miniCode && await this.prisma.user.findUnique({ where: { openid } })) throw new ConflictException('该微信已有账号，请使用微信登录');
    // Validate all fields and uniqueness before consuming the one-time email code.
    const passwordHash = await bcrypt.hash(dto.password, 12);
    await this.consumeCode(email, dto.code, 'REGISTER');
    try {
      const user = await this.prisma.user.create({ data: {
        username, email, passwordHash, openid, nickname: dto.username,
      } });
      return { token: this.sign(user), user: this.safe(user) };
    } catch (error) {
      if (error?.code === 'P2002') throw new ConflictException('用户名、邮箱或微信已被使用，请登录或重新注册');
      throw error;
    }
  }

  async sendCode(dto: SendCodeDto) {
    const target = dto.channel === 'SMS' ? this.phone(dto.target) : dto.target.trim().toLowerCase();
    const key = `${dto.channel}:${target}`;
    if (this.sending.has(key)) throw new BadRequestException('验证码正在发送，请稍后再试');
    this.sending.add(key);
    try { return await this.deliverCode(dto, target); }
    finally { this.sending.delete(key); }
  }

  private async deliverCode(dto: SendCodeDto, target: string) {
    if (dto.channel === 'EMAIL' && !/^\S+@\S+\.\S+$/.test(target)) throw new BadRequestException('请输入正确的邮箱地址');
    if ((dto.channel === 'EMAIL' && dto.purpose === 'BIND_PHONE') || (dto.channel === 'SMS' && dto.purpose === 'BIND_EMAIL')) throw new BadRequestException('验证码用途与发送渠道不匹配');
    if (dto.channel === 'SMS' && !this.sms.configured) throw new BadRequestException('短信服务尚未开通，请先使用邮箱验证码');
    if (dto.channel === 'SMS') {
      const total = await this.prisma.verificationCode.count({ where: { channel: 'SMS', createdAt: { gt: new Date(Date.now() - 86400_000) } } });
      const cap = Number(this.config.get('SMS_DAILY_LIMIT') || 100);
      if (!Number.isSafeInteger(cap) || cap < 1 || total >= cap) throw new BadRequestException('短信服务今日繁忙，请使用邮箱验证码');
    }
    const existingUser = await this.prisma.user.findUnique({ where: dto.channel === 'SMS' ? { verifiedPhone: target } : { email: target } });
    if (dto.purpose === 'REGISTER' && existingUser) throw new ConflictException('该邮箱或手机号已注册，请直接登录');
    if ((dto.purpose === 'RESET_PASSWORD' || (dto.purpose === 'LOGIN' && dto.channel === 'EMAIL')) && !existingUser) throw new BadRequestException('该邮箱或手机号尚未绑定账号');
    const recent = await this.prisma.verificationCode.findFirst({ where: { target, channel: dto.channel, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) throw new BadRequestException('验证码发送过于频繁，请 60 秒后再试');
    const daily = await this.prisma.verificationCode.count({ where: { target, createdAt: { gt: new Date(Date.now() - 86400_000) } } });
    if (daily >= 10) throw new BadRequestException('今日验证码发送次数已达上限');
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const record = await this.prisma.verificationCode.create({ data: { target, channel: dto.channel, purpose: dto.purpose, codeHash: this.hashCode(target, dto.purpose, code), expiresAt: new Date(Date.now() + 5 * 60_000) } });
    try {
      if (dto.channel === 'SMS') await this.sms.sendCode(target, code);
      else await this.mail.sendCode(target, code, dto.purpose);
    } catch {
      await this.prisma.verificationCode.update({ where: { id: record.id }, data: { usedAt: new Date() } });
      throw new BadRequestException('验证码发送失败，请稍后重试或联系客服');
    }
    return { sent: true, expiresIn: 300 };
  }

  private async consumeCode(email: string, code: string, purpose: string, channel = 'EMAIL') {
    const record = await this.prisma.verificationCode.findFirst({ where: { target: email.toLowerCase(), channel, purpose }, orderBy: { createdAt: 'desc' } });
    if (!record || record.usedAt || record.expiresAt < new Date() || record.attempts >= 5) throw new BadRequestException('验证码无效或已过期');
    const hash = this.hashCode(email.toLowerCase(), purpose, code);
    if (hash !== record.codeHash) { await this.prisma.verificationCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } }); throw new BadRequestException('验证码错误'); }
    const result = await this.prisma.verificationCode.updateMany({ where: { id: record.id, usedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (result.count !== 1) throw new BadRequestException('验证码已使用，请重新获取');
  }

  private hashCode(target: string, purpose: string, code: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET')).update(`${target}:${purpose}:${code}`).digest('hex');
  }

  async emailAuth(dto: EmailAuthDto) {
    if (dto.mode === 'register') return this.register({ username: dto.username!, email: dto.email, code: dto.code, password: dto.password! });
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('该邮箱尚未注册');
    if (user.role !== 'USER' || user.status !== 'ACTIVE') throw new UnauthorizedException('此账号不能通过买家入口登录');
    await this.consumeCode(email, dto.code, 'LOGIN');
    return { token: this.sign(user), user: this.safe(user) };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = dto.email.toLowerCase();
    if (Buffer.byteLength(dto.newPassword, 'utf8') > 72) throw new BadRequestException('密码过长');
    await this.consumeCode(email, dto.code, 'RESET_PASSWORD');
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('该邮箱尚未绑定账号');
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(dto.newPassword, 12), authVersion: { increment: 1 } } });
    return { reset: true };
  }

  async bindAdminRecoveryEmail(userId: string, dto: BindAdminEmailDto) {
    const email = dto.email.toLowerCase();
    await this.consumeCode(email, dto.code, 'BIND_EMAIL');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== 'ADMIN') throw new UnauthorizedException('仅管理员可以绑定找回邮箱');
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== userId) throw new ConflictException('该邮箱已绑定其他账号');
    await this.prisma.user.update({ where: { id: userId }, data: { email } });
    return { email };
  }

  private phone(value: string) {
    const phone = value.trim().replace(/^\+86/, '');
    if (!/^1[3-9]\d{9}$/.test(phone)) throw new BadRequestException('请输入中国大陆手机号');
    return phone;
  }

  async phoneAuth(dto: PhoneAuthDto) {
    const phone = this.phone(dto.phone);
    if (dto.mode === 'register') return this.registerPhone(dto, phone);
    let user = await this.prisma.user.findUnique({ where: { verifiedPhone: phone } });
    if (user && (user.role !== 'USER' || user.status !== 'ACTIVE')) throw new UnauthorizedException('此账号不能通过买家入口登录');
    if (dto.password !== undefined && (dto.password.length < 8 || dto.password.length > 64 || Buffer.byteLength(dto.password, 'utf8') > 72)) throw new BadRequestException('密码需为 8–64 个字符，且不超过 72 字节');
    await this.consumeCode(phone, dto.code, 'LOGIN', 'SMS');
    if (!user) {
      const passwordHash = dto.password ? await bcrypt.hash(dto.password, 12) : '';
      const base = `m${phone.slice(-8)}`;
      for (let attempt = 0; attempt < 6; attempt++) {
        const username = attempt === 0 ? base : `${base}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
        try {
          user = await this.prisma.user.create({ data: {
            username, openid: `web_${randomUUID()}`, verifiedPhone: phone, phone,
            nickname: `用户****${phone.slice(-4)}`, passwordHash, role: 'USER', status: 'ACTIVE',
          } });
          break;
        } catch (error) {
          if (error?.code !== 'P2002') throw error;
          // A concurrent bind/login may have claimed this phone; never create a duplicate.
          user = await this.prisma.user.findUnique({ where: { verifiedPhone: phone } });
          if (user) break;
          if (attempt === 5) throw new ConflictException('账号创建繁忙，请重新获取验证码后重试');
        }
      }
    }
    if (!user || user.role !== 'USER' || user.status !== 'ACTIVE') throw new UnauthorizedException('此账号不能通过买家入口登录');
    return { token: this.sign(user), user: this.safe(user) };
  }

  private async registerPhone(dto: PhoneAuthDto, phone: string) {
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(dto.username || '')) throw new BadRequestException('用户名需为 3–24 位字母、数字或下划线');
    if (!dto.password || dto.password.length < 8 || dto.password.length > 64 || Buffer.byteLength(dto.password, 'utf8') > 72) throw new BadRequestException('密码需为 8–64 个字符，且不超过 72 字节');
    if (!/^\d{6}$/.test(dto.code || '')) throw new BadRequestException('请输入 6 位短信验证码');
    const username = dto.username!.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { username } });
    const reserved = await this.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { username: true } });
    if (existing || reserved.some(user => user.username?.toLowerCase() === username)) throw new ConflictException('该账号已被使用，请换一个');
    if (await this.prisma.user.findUnique({ where: { verifiedPhone: phone } })) throw new ConflictException('该手机号已注册，请直接登录');
    const passwordHash = await bcrypt.hash(dto.password, 12);
    await this.consumeCode(phone, dto.code, 'REGISTER', 'SMS');
    try {
      const user = await this.prisma.user.create({ data: {
        username, nickname: dto.username!, verifiedPhone: phone, phone,
        passwordHash, openid: `web_${randomUUID()}`, role: 'USER', status: 'ACTIVE',
      } });
      return { token: this.sign(user), user: this.safe(user) };
    } catch (error) {
      if (error?.code === 'P2002') throw new ConflictException('用户名或手机号已注册，请直接登录或重新注册');
      throw error;
    }
  }

  async phoneReset(dto: PhoneResetDto) {
    const phone = this.phone(dto.phone);
    if (Buffer.byteLength(dto.newPassword) > 72) throw new BadRequestException('密码过长');
    await this.consumeCode(phone, dto.code, 'RESET_PASSWORD', 'SMS');
    const user = await this.prisma.user.findUnique({ where: { verifiedPhone: phone } });
    if (!user || user.status !== 'ACTIVE') throw new BadRequestException('此手机号未绑定可用账号');
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(dto.newPassword, 12), authVersion: { increment: 1 } } });
    return { reset: true };
  }

  async bindPhone(userId: string, dto: PhoneCodeDto) {
    const phone = this.phone(dto.phone);
    await this.consumeCode(phone, dto.code, 'BIND_PHONE', 'SMS');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('请先登录');
    // Rebinding needs proof of the old identity; currently only first-time binding is supported.
    if (user.verifiedPhone) throw new BadRequestException('已绑定手机号，如需更换请联系客服');
    try {
      const bound = await this.prisma.user.updateMany({ where: { id: userId, verifiedPhone: null }, data: { verifiedPhone: phone, phone } });
      if (bound.count !== 1) throw new BadRequestException('手机号绑定状态已改变，请刷新页面');
    }
    catch (error) {
      if (error?.code === 'P2002') throw new ConflictException('该手机号已绑定其他账号');
      throw error;
    }
    return this.profile(userId);
  }

  providers() { return { sms: this.sms.configured, wechat: this.wechat.readiness() }; }
  wechatStart(dto: WechatStartDto) { return this.wechat.start(dto.mode, dto.verifier); }
  async wechatExchange(dto: WechatExchangeDto) {
    return this.wechatUser(await this.wechat.exchange(dto.code, dto.state, dto.verifier));
  }

  async accountLogin(dto: AccountLoginDto) {
    const account = dto.username.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { username: account } })
      || (account.includes('@') ? await this.prisma.user.findUnique({ where: { email: account } }) : null)
      || (/^1[3-9]\d{9}$/.test(account) ? await this.prisma.user.findUnique({ where: { verifiedPhone: account } }) : null);
    if (!user || user.role !== 'USER' || !user.passwordHash || Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new UnauthorizedException('账号或密码错误');
    }
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('账号或密码错误');
    }
    if (user.status === 'BANNED') throw new UnauthorizedException('账号已被停用，请联系客服');
    return { token: this.sign(user), user: this.safe(user) };
  }

  /** 小程序登录凭证只在服务端兑换，绝不向客户端返回 session_key。 */
  async wxLogin(dto: WxLoginDto) {
    return this.wechatUser(await this.wechat.mini(dto.code), dto);
  }

  private async wechatUser(openid: string, dto: Partial<WxLoginDto> = {}) {

    let user = await this.prisma.user.findUnique({ where: { openid } });
    if (user && (user.deletedAt || user.status === 'DELETED')) {
      // freed openid is null after deletion; if still hitting a tombstone, refuse resurrection
      throw new UnauthorizedException('账号不存在或已注销');
    }
    if (!user) {
      throw new BadRequestException('请先填写用户名、邮箱和密码完成注册，再使用微信登录');
    } else if (dto.nickname || dto.avatar) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          nickname: dto.nickname || user.nickname,
          avatar: dto.avatar || user.avatar,
        },
      });
    }

    if (user.deletedAt || user.status === 'DELETED') {
      throw new UnauthorizedException('账号不存在或已注销');
    }
    if (user.status !== 'ACTIVE' || user.role !== 'USER') {
      throw new UnauthorizedException('账号已被封禁，请联系客服');
    }

    return { token: this.sign(user), user: this.safe(user) };
  }

  /** 管理员登录 */
  async adminLogin(dto: AdminLoginDto) {
    const user = await this.prisma.user.findUnique({ where: { username: dto.username } });
    if (!user || user.role !== 'ADMIN' || !user.passwordHash) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('用户名或密码错误');
    if (user.status === 'BANNED') throw new UnauthorizedException('账号已被停用');

    return { token: this.sign(user), admin: this.safe(user) };
  }

  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return this.safe(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        nickname: dto.nickname,
        avatar: dto.avatar,
        phone: dto.phone,
      },
    });
    return this.safe(user);
  }

  // ---------------------------------------------------------------- helpers

  private sign(user: { id: string; role: string; authVersion?: number }) {
    return this.jwt.sign({ sub: user.id, role: user.role, version: user.authVersion || 0 });
  }

  private safe(user: any) {
    if (!user) return null;
    const { passwordHash, authVersion, ...rest } = user;
    return rest;
  }

}
