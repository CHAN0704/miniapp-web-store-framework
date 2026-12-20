import { useRef, useState } from 'react';
import Taro from '@tarojs/taro';
import { View, Text } from '@tarojs/components';
import { cancelOrder } from '../services/bot47-api';

/** Shown only for PENDING orders on order detail / list. */
export default function CancelOrderButton({ orderId, onDone, className = '' }: { orderId: string; onDone?: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const run = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
    const { confirm } = await Taro.showModal({ title: '取消订单？', content: '取消后订单不能再支付，需要的话可以重新下单。如果你刚刚已经付款，请不要取消，稍等片刻刷新。', confirmText: '取消订单', cancelText: '再想想', confirmColor: '#E5484D' });
    if (!confirm) return;
    await cancelOrder(orderId); Taro.showToast({ title: '订单已取消', icon: 'none' }); onDone?.();
    }
    catch (e: any) { Taro.showToast({ title: e?.message || '取消失败，请刷新后再试', icon: 'none' }); onDone?.(); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <View className={`btn-ghost ${className}`} role="button" ariaLabel="取消订单" aria-disabled={busy} data-click-feedback="true" onClick={(event) => { event.stopPropagation(); if (!busy) void run(); }}><Text>{busy ? "处理中..." : "取消订单"}</Text></View>;
}
