import { navigation } from '../../utils/navigation';
import { useEffect, useState } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import { useDidShow, useRouter } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import Empty from '../../components/Empty';
import Cover from '../../components/Cover';
import CancelOrderButton from '../../components/CancelOrderButton';
import { get } from '../../services/request';
import { formatAmount, formatTime } from '../../utils/format';
import { confirmDeleteOrder, fmtRemain, remainMs } from '../../utils/order-timer';
import './index.scss';

interface OrderItem {
  id: string;
  orderNo: string;
  serviceId: string;
  serviceTitle: string;
  serviceCover: string;
  amount: number;
  quantity: number;
  status: string;
  statusLabel: string;
  createdAt: string;
  hasDelivery: boolean;
  deliveryType: string;
  timeoutAt?: string;
  timedOut?: boolean;
  canPay?: boolean;
  canDelete?: boolean;
}

const TABS = [
  { key: 'ALL', label: '全部' },
  { key: 'PENDING', label: '待支付' },
  { key: 'PAID', label: '待交付' },
  { key: 'DELIVERED', label: '已交付' },
  { key: 'COMPLETED', label: '已完成' },
  { key: 'CANCELLED', label: '已取消' },
];

export default function Orders() {
  const router = useRouter();
  const initialStatus = router.params?.status || 'ALL';
  const [tab, setTab] = useState(TABS.some((item) => item.key === initialStatus) ? initialStatus : 'ALL');
  const [list, setList] = useState<OrderItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());

  const load = async (status: string) => {
    setLoading(true);
    try {
      const res = await get<{ list: OrderItem[]; counts: Record<string, number>; serverNow?: string }>(
        `/orders?status=${status}`,
      );
      if (res.serverNow) setOffset(new Date(res.serverNow).getTime() - Date.now());
      setNow(Date.now());
      setList(res.list || []);
      setCounts(res.counts || {});
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  };

  useDidShow(() => {
    load(tab);
  });

  useEffect(() => {
    load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const ticking = list.some((o) => o.status === 'PENDING' && o.canPay);
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);

  const openOrder = (id: string) => navigation.navigateTo({ url: `/pages/order-detail/index?id=${id}` });

  const removeOrder = async (e: any, id: string) => {
    e?.stopPropagation?.();
    if (await confirmDeleteOrder(id, list.find(o => o.id === id)?.status)) load(tab);
  };

  return (
    <PageTransition className="page orders">
      <NavBar title="我的订单" showBack />

      <ScrollView scrollX className="o-tabs" showScrollbar={false} enhanced>
        <View className="o-tabs__inner">
          {TABS.map((t) => (
            <View
              key={t.key}
              className={`o-tab ${tab === t.key ? 'o-tab--active' : ''}`}
              data-click-feedback="true" onClick={() => setTab(t.key)}
            >
              <Text className="o-tab__text">{t.label}</Text>
              {counts[t.key] > 0 && t.key !== 'CANCELLED' && <Text className="o-tab__count">{counts[t.key]}</Text>}
              {tab === t.key && <View className="o-tab__line" />}
            </View>
          ))}
        </View>
      </ScrollView>

      <View className="container">
        {!loading && list.length === 0 && (
          <Empty
            text="还没有相关订单"
            hint="去首页看看有什么需要的服务"
          >
            <View
              className="o-empty-btn"
              data-click-feedback="true" onClick={() => navigation.reLaunch({ url: '/pages/index/index' })}
            >
              <Text className="o-empty-btn__text">去逛逛</Text>
            </View>
          </Empty>
        )}

        {list.map((o) => {
          const remain = remainMs(o.timeoutAt, offset, now);
          const payable = o.status === 'PENDING' && !!o.canPay && remain > 0;
          const timedOut = !!o.timedOut || (o.status === 'PENDING' && !payable);
          return (
            <View key={o.id} className="o-card" data-click-feedback="true" onClick={() => openOrder(o.id)}>
              <View className="o-card__head">
                <Text className="o-card__no">{o.orderNo}</Text>
                <Text
                  className={`o-card__status o-card__status--${timedOut ? 'timeout' : o.status.toLowerCase()}`}
                >
                  {timedOut ? '已超时' : o.statusLabel}
                </Text>
              </View>

              <View className="o-card__body">
                <Cover src={o.serviceCover} icon="cube" width="120px" height="120px" radius="14px" />
                <View className="o-card__info">
                  <Text className="o-card__title">{o.serviceTitle}</Text>
                  <Text className="o-card__meta">
                    {formatTime(o.createdAt)} · 数量 {o.quantity}
                  </Text>
                </View>
                <Text className="o-card__amount">¥{formatAmount(o.amount)}</Text>
              </View>

              <View className="o-card__foot">
                <Text className="o-card__hint">
                  {payable
                    ? `剩余 ${fmtRemain(remain)}，超时自动关闭`
                    : timedOut
                    ? '超过 60 分钟未支付，订单已关闭'
                    : o.status === 'PAID'
                    ? '已支付，等待交付'
                    : o.status === 'DELIVERED'
                    ? '已交付，可查看交付内容'
                    : o.status === 'COMPLETED'
                    ? '服务已完成'
                    : o.status === 'CANCELLED'
                    ? '订单已取消'
                    : ''}
                </Text>
                <View className="o-card__actions">
                {payable && <CancelOrderButton orderId={o.id} onDone={() => { void load(tab); }} className="o-card__cancel" />}
                {o.canDelete && (
                  <View className="o-card__btn o-card__btn--delete" data-click-feedback="true" onClick={(e) => removeOrder(e, o.id)}>
                    <Text className="o-card__btn-text">删除订单</Text>
                  </View>
                )}
                {o.status === 'PENDING' && !payable ? (
                  <View className="o-card__btn o-card__btn--disabled">
                    <Text className="o-card__btn-text">去支付</Text>
                  </View>
                ) : (
                  <View className="o-card__btn">
                    <Text className="o-card__btn-text">
                      {o.status === 'PENDING' ? '去支付' : o.status === 'PAID' ? '查看进度' : '查看详情'}
                    </Text>
                  </View>
                )}
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
