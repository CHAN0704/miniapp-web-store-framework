import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: { sub: string; version?: number }) {
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw new UnauthorizedException('账号不存在');
    if (user.deletedAt || user.status === 'DELETED' || user.status !== 'ACTIVE') throw new UnauthorizedException('账号已被停用');
    if ((payload.version || 0) !== user.authVersion) throw new UnauthorizedException('密码已更改，请重新登录');
    // 不把密码交给后续逻辑
    const { passwordHash, authVersion, ...safe } = user;
    return safe;
  }
}
