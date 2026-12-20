import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { anonymizedUserPatch, canDeleteAccount } from './bot47-rules';

@Injectable()
export class AccountDeletionService {
  constructor(private readonly prisma: PrismaService) {}
  /** Soft delete + anonymise. Orders keep their userId (history/accounting) but show no personal data. */
  async deleteSelf(userId: string, confirm: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const check = canDeleteAccount(user as any, confirm);
    if (check.ok === false) { if (!user) throw new NotFoundException(check.reason); throw new BadRequestException(check.reason); }
    const patch: Record<string, unknown> = anonymizedUserPatch(userId);
    // INTEGRATE: drop keys that don't exist on User (e.g. unionid/email) and add any other PII columns.
    await this.prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId }, data: patch as any });
      await tx.favorite.deleteMany({ where: { userId } });
      // INTEGRATE: delete refresh tokens / sessions / sms codes tables if they exist, e.g.
      // await tx.refreshToken.deleteMany({ where: { userId } });
      // Order.contact may hold a phone/wechat: blank it on orders of this user (order rows themselves stay).
      await tx.order.updateMany({ where: { userId }, data: { contact: '' } as any });
    });
    return { deleted: true };
  }
}
