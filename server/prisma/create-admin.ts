import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
async function main() {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password || password.length < 16 || Buffer.byteLength(password) > 72) {
    throw new Error('Set BOOTSTRAP_ADMIN_USERNAME and a unique 16–72-byte BOOTSTRAP_ADMIN_PASSWORD.');
  }
  await prisma.user.create({
    data: { username, passwordHash: await bcrypt.hash(password, 12), openid: 'local_' + randomUUID(), role: 'ADMIN' },
  });
  console.log('Administrator created.');
}
main().catch(() => { console.error('Administrator creation failed. Check configuration, database and username uniqueness.'); process.exitCode = 1; }).finally(() => prisma.$disconnect());
