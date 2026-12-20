import Taro from '@tarojs/taro';
import { request } from '../services/request';

/** Remaining ms until timeout, using the server clock offset (serverNow - device now). */
export function remainMs(timeoutAt: string | undefined, offset: number, now = Date.now()) {
  if (!timeoutAt) return 0;
  return new Date(timeoutAt).getTime() - (now + offset);
}

export function fmtRemain(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Hide an order from the buyer list without changing payment or fulfilment. */
export async function confirmDeleteOrder(id: string, status?: string): Promise<boolean> {
  const first = await Taro.showModal({
    title: '删除订单',
    content: status === 'PAID' ? '该订单尚待交付。删除仅从你的列表隐藏，不会退款或取消交付；隐藏后需联系客服查询。确定继续？' : '删除后订单将从你的列表隐藏，付款和交付记录仍保留。隐藏后需联系客服查询。确定继续？',
    confirmText: '继续',
    cancelText: '取消',
    confirmColor: '#8b5cf6',
  });
  if (!first.confirm) return false;
  const second = await Taro.showModal({
    title: '再次确认',
    content: '订单将从列表中隐藏，此操作不可撤销。确认删除？',
    confirmText: '确认删除',
    cancelText: '再想想',
    confirmColor: '#a78bfa',
  });
  if (!second.confirm) return false;
  try {
    await request(`/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
    Taro.showToast({ title: '已删除', icon: 'success' });
    return true;
  } catch {
    return false;
  }
}
