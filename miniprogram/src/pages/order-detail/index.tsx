import { navigation } from '../../utils/navigation';
import { useEffect, useState, useRef } from 'react';
import { View, Text } from '@tarojs/components';
import Taro, { useRouter } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import Cover from '../../components/Cover';
import { get, post } from '../../services/request';
import { formatAmount, formatTime } from '../../utils/format';
import { REPORT_DOWNLOAD_NOTICE } from '../../utils/report-copy';
import './index.scss';
import { openService } from '../../utils/open-service';
import DeliveryPanel from '../../components/DeliveryPanel';
import ContactModal from '../../components/ContactModal';
import CancelOrderButton from '../../components/CancelOrderButton';
import { request } from '../../services/request';
import { confirmDeleteOrder, fmtRemain, remainMs } from '../../utils/order-timer';

interface Detail {
  id: string;
  orderNo: string;
  serviceId: string;
  serviceTitle: string;
  serviceCover: string;
  amount: number;
  quantity: number;
  status: string;
  statusLabel: string;
  timeoutAt?: string;
  serverNow?: string;
  timedOut?: boolean;
  canPay?: boolean;
  canDelete?: boolean;
  cancelReason?: string;
  createdAt: string;
  paidAt?: string;
  payMethod?: string;
  payment?: { method?: string } | null;
  remark?: string;
  contact?: string;
  duration?: string;
  hasDelivery: boolean;
  deliveryType: string;
  reportProjectId?: string;
  service?: { duration: string; deliveryNote: string };
}

interface DeliveryData {
  type: string;
  content: {
    title: string;
    items: { label: string; value: string }[];
    note: string;
  };
  deliveredAt: string;
}

export default function OrderDetail() {
  const router = useRouter();
  const id = router.params?.id || '';
  const afterVirtual = process.env.TARO_ENV === 'weapp' && router.params?.paymentReturn === 'virtual';
  const [verifying, setVerifying] = useState(afterVirtual);
  const [verifyRun, setVerifyRun] = useState(0);
  const checking = useRef(afterVirtual);
  const [order, setOrder] = useState<Detail | null>(null);
  const [delivery, setDelivery] = useState<DeliveryData | null>(null);
  const [error, setError] = useState('');
  const [contactOpen, setContactOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const ppt = order?.serviceId === 'ai-career-ppt';
  const remain = remainMs(order?.timeoutAt, offset, nowTick);
  const payable = order?.status === 'PENDING' && !!order?.canPay && remain > 0;
  useEffect(() => {
    if (order?.status !== 'PENDING' || !order?.canPay) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [order?.status, order?.canPay]);
  const removeOrder = async () => {
    if (!order || !(await confirmDeleteOrder(order.id, order.status))) return;
    Taro.navigateBack({ delta: 1 }).catch(() => navigation.reLaunch({ url: '/pages/orders/index' }));
  };

  const load = async () => {
    try {
      const d = await get<Detail>(`/orders/${id}`);
      if (d.serverNow) setOffset(new Date(d.serverNow).getTime() - Date.now());
      setNowTick(Date.now());
      setError('');
      setOrder(d);
      if (d.hasDelivery) {
        try {
          const dv = await get<DeliveryData>(`/orders/${id}/delivery`);
          setDelivery(dv);
        } catch (e: any) {
          setError(e?.message || '');
        }
      }
      return d;
    } catch (e: any) {
      setError(e?.message || '订单加载失败');
      return null;
    }
  };

  useEffect(() => {
    let active = true;
    if (id) void (async () => {
      try {
        let current = await load();
        const virtual = process.env.TARO_ENV === 'weapp' && (afterVirtual || current?.payment?.method === 'wxvirtual');
        if (!virtual && router.params?.paymentReturn !== 'alipay') return;
        const count = virtual && !afterVirtual ? 1 : 5;
        if (virtual && active && current?.status === 'PENDING') {
          checking.current = true;
          setVerifying(true);
        }
        for (let attempt = 0; active && attempt < count && current?.status === 'PENDING'; attempt++) {
          if (attempt || !virtual) await new Promise(resolve => setTimeout(resolve, virtual ? 3000 : 2000));
          if (!active) break;
          if (virtual) await post('/orders/' + encodeURIComponent(id) + '/payment-status').catch(() => undefined);
          if (active) current = await load();
        }
      } finally {
        if (active) { checking.current = false; setVerifying(false); }
      }
    })();
    return () => { active = false; };
  }, [id, router.params?.paymentReturn, verifyRun]);
  const pendingVirtual = order?.status === 'PENDING' && process.env.TARO_ENV === 'weapp' && (afterVirtual || order?.payment?.method === 'wxvirtual');
  const refreshPayment = () => {
    if (checking.current) return;
    checking.current = true; setVerifying(true); setVerifyRun(n => n + 1);
  };

  const copy = (text: string) => {
    Taro.setClipboardData({ data: text });
  };

  const confirmDone = async () => {
    try {
      await post(`/orders/${id}/confirm`);
      Taro.showToast({ title: '已确认完成', icon: 'success' });
      load();
    } catch {
      /* 已提示 */
    }
  };

  const payNow = async () => {
    if (!order || !payable || checking.current) return;
    if (pendingVirtual) {
      const result = await Taro.showModal({ title: '确认尚未扣款', content: '请先检查支付记录。若已扣款或仍在处理中，请返回查询，避免重复购买。', confirmText: '未扣款', cancelText: '返回查询' });
      if (!result.confirm) { refreshPayment(); return; }
    }
    await navigation.navigateTo({ url: `/pages/checkout/index?orderId=${encodeURIComponent(order.id)}` });
  };

  const statusColor =
    order?.status === 'PENDING'
      ? 'warn'
      : order?.status === 'PAID'
      ? 'primary'
      : order?.status === 'DELIVERED' || order?.status === 'COMPLETED'
      ? 'ok'
      : 'muted';
  const deliveryItems = (delivery?.content.items || []).filter(item => !(order?.deliveryType === 'AUTO' && item.value === '客服将在 24 小时内与您联系'));

  return (
    <PageTransition className="page order-detail">
      <NavBar title="订单详情" showBack />
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />

      {/* 状态头 */}
      <View className={`od-status od-status--${statusColor}`}>
        <View className="od-status__glow" />
        <Text className="od-status__label">{pendingVirtual && verifying ? '正在确认付款' : order?.status === 'PENDING' && !payable ? '已超时' : order?.statusLabel || '加载中'}</Text>
        <Text className="od-status__hint">
          {pendingVirtual && (verifying || afterVirtual)
            ? (verifying ? '正在向微信查询，请勿重复付款' : '暂未确认到账。如已扣款，请查询付款结果或联系客服。')
            : order?.status === 'PENDING'
            ? (payable ? `请在 ${fmtRemain(remain)} 内完成支付，超时订单会自动关闭` : '订单已超时，无法继续支付')
            : order?.status === 'PAID'
            ? '已收到款项，客服将在 24 小时内交付'
            : order?.status === 'DELIVERED'
            ? '交付已完成，请及时查看'
            : order?.status === 'COMPLETED'
            ? '感谢您的支持，期待再次合作'
            : order?.status === 'CANCELLED'
            ? (order?.timedOut ? '超过 60 分钟未支付，订单已自动关闭' : '订单已取消')
            : ''}
        </Text>
      </View>

      <View className="container">
        {order?.deliveryType === 'AI_REPORT' && <View className="od-card"><Text className="t-sub">{ppt ? '在作品页下载已购的 PPTX 和 PDF。' : REPORT_DOWNLOAD_NOTICE}</Text></View>}
        {order?.reportProjectId && <View className="od-card" onClick={() => navigation.navigateTo({ url: `/pages/ai-report/index?id=${encodeURIComponent(order.reportProjectId!)}` })}>
          <Text className="t-title">{ppt ? '查看职业规划 PPT' : '查看 AI 报告'} →</Text>
          <Text className="t-sub">图片预览 · 付款后下载 {ppt ? 'PPTX / PDF' : 'PDF / Word'} · 售后修改</Text>
        </View>}
        {/* 商品 */}
        <View className="od-card">
          <View
            className="od-card__product"
            data-click-feedback="true" onClick={() => { if (order?.serviceId) void openService(order.serviceId); }}
          >
            <Cover src={order?.serviceCover} icon="cube" width="130px" height="130px" radius="14px" />
            <View className="od-card__info">
              <Text className="od-card__title">{order?.serviceTitle}</Text>
              <Text className="od-card__meta">
                {order ? formatTime(order.createdAt) : ''} · 数量 {order?.quantity}
              </Text>
            </View>
            <Text className="od-card__amount">¥{formatAmount(order?.amount || 0)}</Text>
          </View>

          <View className="od-rows">
            <View className="od-row">
              <Text className="od-row__label">订单编号</Text>
            <View className="od-row__value-wrap" data-click-feedback="true" onClick={() => copy(order?.orderNo || '')}>
                <Text className="od-row__value">{order?.orderNo}</Text>
                <Text className="od-row__copy">复制</Text>
              </View>
            </View>
            <View className="od-row">
              <Text className="od-row__label">下单时间</Text>
              <Text className="od-row__value">{order ? formatTime(order.createdAt) : '—'}</Text>
            </View>
            {order?.paidAt && (
              <View className="od-row">
                <Text className="od-row__label">支付时间</Text>
                <Text className="od-row__value">{formatTime(order.paidAt)}</Text>
              </View>
            )}
            <View className="od-row od-row--last">
              <Text className="od-row__label">交付方式</Text>
              <Text className="od-row__value">
                {order?.deliveryType === 'AUTO' ? '自动发货' : '人工交付'}
              </Text>
            </View>
          </View>
        </View>

        {/* 交付内容 */}
        {delivery && (deliveryItems.length > 0 || delivery.content.note) && (
          <View className="od-delivery">
            <View className="od-delivery__head">
              <View className="od-delivery__bar" />
              <Text className="od-delivery__title">{delivery.content.title || '交付内容'}</Text>
            </View>

            {deliveryItems.map((item, i) => (
              <View key={i} className="od-item">
                <Text className="od-item__label">{item.label}</Text>
                <Text className="od-item__value" selectable userSelect>
                  {item.value}
                </Text>
                <View className="od-item__copy" data-click-feedback="true" onClick={() => copy(item.value)}>
                  <Text className="od-item__copy-text">复制</Text>
                </View>
              </View>
            ))}

            {delivery.content.note && (
              <Text className="od-delivery__note">{delivery.content.note}</Text>
            )}
          </View>
        )}

        {order?.status === 'PAID' && order?.deliveryType === 'MANUAL' && (
          <View className="od-pending">
            <View className="od-pending__dot" />
            <Text className="od-pending__text">
              已支付，客服正在处理。交付后会第一时间通知你，也可主动联系客服催单。
            </Text>
          </View>
        )}

        {error && !delivery && (
          <View className="od-pending">
            <Text className="od-pending__text">{error}</Text>
          </View>
        )}

        <DeliveryPanel status={order?.status || ''} load={() => request(`/orders/${order!.id}/delivery-items`)} />

        {/* 操作 */}
        <View className="od-actions">
          {pendingVirtual && <View className="btn-primary od-actions__main" onClick={refreshPayment}>{verifying ? '正在查询付款结果…' : '查询付款结果'}</View>}
          {order?.status === 'PENDING' && !verifying && (payable ? (
            <View className="btn-primary od-actions__main" data-click-feedback="true" onClick={payNow}>
              {pendingVirtual ? '未扣款，重新支付' : '立即支付'}（剩余 {fmtRemain(remain)}）
            </View>
          ) : (
            <View className="btn-primary od-actions__main od-actions__main--disabled">去支付（已超时）</View>
          ))}
          {payable && !verifying && (
            <CancelOrderButton orderId={order!.id} onDone={() => { void load(); }} className="od-actions__sub" />
          )}
          {order?.status === 'CANCELLED' && (
            <View className="od-pending"><Text className="od-pending__text">{order.timedOut ? '订单已超时' : '订单已取消'}</Text></View>
          )}
          {order?.canDelete && (
            <View className="btn-ghost od-actions__sub" data-click-feedback="true" onClick={removeOrder}>删除订单</View>
          )}
          {order?.status === 'DELIVERED' && (
            <View className="btn-primary od-actions__main" data-click-feedback="true" onClick={confirmDone}>
              确认完成
            </View>
          )}
          <View
            className="btn-ghost od-actions__sub"
            data-click-feedback="true" onClick={() => setContactOpen(true)}
          >
            联系客服
          </View>
        </View>
      </View>
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
