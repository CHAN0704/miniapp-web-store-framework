import { createHash } from 'crypto';
import { ConflictException } from '@nestjs/common';

export function orderRevision(rows: { id: string; sort: number; updatedAt: Date }[]) {
  return createHash('sha256').update(JSON.stringify(rows.map(r => [r.id, r.sort, r.updatedAt]))).digest('hex');
}

export function assertOrderSnapshot(rows: { id: string; sort: number; updatedAt: Date }[], ids: string[], revision: string) {
  const known = new Set(rows.map(r => r.id));
  if (revision !== orderRevision(rows) || ids.length !== rows.length || ids.some(id => !known.has(id)) || new Set(ids).size !== ids.length) {
    throw new ConflictException('列表已被其他操作更新，请刷新后重新排序');
  }
}
