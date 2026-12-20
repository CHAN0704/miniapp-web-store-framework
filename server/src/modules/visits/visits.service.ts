import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import { isIP } from 'net';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';

export function normalizeIp(value: string): string {
  const ip = (value || '').trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
  if (!isIP(ip)) return '';
  return isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) : ip;
}

export function clientIp(req: Pick<Request, 'socket' | 'headers'>): string {
  const peer = normalizeIp(req.socket?.remoteAddress || '');
  // Production Nginx overwrites X-Real-IP; forwarding headers from public peers are untrusted.
  if (peer === '127.0.0.1' || peer === '::1') {
    const real = req.headers['x-real-ip'];
    if (typeof real === 'string') return normalizeIp(real);
  }
  return peer;
}

export function shanghaiDay(date = new Date()): string {
  return new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

@Injectable()
export class VisitsService {
  private readonly limits = new Map<string, number>();
  constructor(private prisma: PrismaService, private jwt: JwtService, private config: ConfigService) {}

  private async isGuest(header?: string): Promise<boolean> {
    if (!header?.startsWith('Bearer ')) return true;
    try {
      const payload = this.jwt.verify<{ sub: string; version?: number }>(header.slice(7));
      if (typeof payload.sub !== 'string') return true;
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { authVersion: true, status: true } });
      return !user || user.status !== 'ACTIVE' || user.authVersion !== (payload.version || 0);
    } catch { return true; }
  }

  async record(req: Request) {
    const ip = clientIp(req);
    if (!ip) return { recorded: false };
    const ipHash = createHmac('sha256', this.config.get<string>('VISITOR_HASH_SECRET') || this.config.getOrThrow<string>('JWT_SECRET')).update(ip).digest('hex');
    const now = Date.now();
    if (now - (this.limits.get(ipHash) || 0) < 1000) return { recorded: false };
    if (this.limits.size >= 50_000) {
      for (const [key, time] of this.limits) if (now - time > 60_000) this.limits.delete(key);
      if (this.limits.size >= 50_000) return { recorded: false };
    }
    this.limits.set(ipHash, now);
    const guest = await this.isGuest(req.headers.authorization);
    const day = shanghaiDay(new Date(now));
    // Store only a keyed IP digest, no raw IP, page URL, query string or customer identifiers.
    await this.prisma.$transaction([
      this.prisma.siteVisitor.upsert({
        where: { ipHash }, create: { ipHash, views: 1, guestViews: guest ? 1 : 0 },
        update: { lastSeen: new Date(now), views: { increment: 1 }, guestViews: { increment: guest ? 1 : 0 } },
      }),
      this.prisma.siteVisitDay.upsert({
        where: { day_ipHash: { day, ipHash } }, create: { day, ipHash, views: 1, guestViews: guest ? 1 : 0 },
        update: { views: { increment: 1 }, guestViews: { increment: guest ? 1 : 0 } },
      }),
    ]);
    return { recorded: true };
  }

  async stats() {
    const today = shanghaiDay();
    const dates = Array.from({ length: 7 }, (_, i) => shanghaiDay(new Date(Date.now() - (6 - i) * 86400_000)));
    const [todayGuestIps, totalGuestIps, todayViews, rows, first] = await Promise.all([
      this.prisma.siteVisitDay.count({ where: { day: today, guestViews: { gt: 0 } } }),
      this.prisma.siteVisitor.count({ where: { guestViews: { gt: 0 } } }),
      this.prisma.siteVisitDay.aggregate({ where: { day: today }, _sum: { views: true, guestViews: true } }),
      this.prisma.siteVisitDay.groupBy({ by: ['day'], where: { day: { gte: dates[0], lte: today }, guestViews: { gt: 0 } }, _count: { _all: true }, _sum: { guestViews: true } }),
      this.prisma.siteVisitor.findFirst({ orderBy: { firstSeen: 'asc' }, select: { firstSeen: true } }),
    ]);
    return {
      todayGuestIps, totalGuestIps, todayViews: todayViews._sum.views || 0,
      todayGuestViews: todayViews._sum.guestViews || 0, startedAt: first?.firstSeen || null,
      trend: dates.map(date => { const row = rows.find(r => r.day === date); return { date, guestIps: row?._count._all || 0, guestViews: row?._sum.guestViews || 0 }; }),
    };
  }
}
