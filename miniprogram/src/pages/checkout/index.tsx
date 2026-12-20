import { navigation } from '../../utils/navigation';
import { useEffect, useRef, useState } from 'react';
import { View, Text, Image } from '@tarojs/components';
import Taro, { useDidShow, useRouter } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import Cover from '../../components/Cover';
import { get, post } from '../../services/request';
import { userStore } from '../../store/user';
import { formatAmount } from '../../utils/format';
import { assertPrivacyConsent, ensureWechatPrivacy } from '../../utils/privacy';
import { isPaidOrderStatus, requestVirtualPayment, virtualPaymentSupport, VirtualPaymentError, VirtualPayParams } from '../../utils/virtual-payment';
import './index.scss';
import { artwork } from '../../assets/artwork';

interface ServiceLite {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  cover: string;
  price: number;
  unit: string;
  duration: string;
  tags: string[];
  deliveryType: string;
}

interface OrderLite {
  id: string;
  orderNo: string;
  amount: number;
  quantity: number;
  serviceTitle: string;
  serviceId: string;
  status: string;
}

type Method = 'wechat' | 'alipay' | 'balance' | 'virtual';

const METHODS: { key: Method; name: string; desc: string; badge?: string; color: string }[] = [
  { key: 'virtual', name: '微信虚拟支付', desc: '微信官方虚拟商品支付', color: '#4ADE80' },
  { key: 'wechat', name: '微信支付', desc: '推荐使用微信支付，安全快捷', badge: '推荐', color: '#4ADE80' },
  { key: 'alipay', name: '支付宝支付', desc: '支持支付宝，极速支付', color: '#38BDF8' },
  { key: 'balance', name: '余额支付', desc: '可用余额：', color: '#A78BFA' },
];

export default function Checkout() {
  const router = useRouter();
  const serviceId = router.params?.id || '';
  const orderId = router.params?.orderId || '';

  const [service, setService] = useState<ServiceLite | null>(null);
  const [order, setOrder] = useState<OrderLite | null>(null);
  const [method, setMethod] = useState<Method>(process.env.TARO_ENV === 'weapp' ? 'virtual' : 'alipay');
  const [methodsReady, setMethodsReady] = useState(false);
  const [availableMethods, setAvailableMethods] = useState<Method[]>([]);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [paymentNotice, setPaymentNotice] = useState('');
  const paymentLock = useRef(false);
  const [apple, setApple] = useState(false);
  const [checking, setChecking] = useState(false);
  const [awaitingResult, setAwaitingResult] = useState(false);
  const [nativeOpen, setNativeOpen] = useState(false);
  const active = useRef(true);
  const leaving = useRef(false);
  const checkingRef = useRef(false);
  const goToResult = async (id: string) => {
    if (leaving.current || !active.current) return;
    leaving.current = true;
    try { await navigation.redirectTo({ url: '/pages/order-detail/index?id=' + encodeURIComponent(id) + '&paymentReturn=virtual' }); }
    catch { leaving.current = false; setError('请在“我的订单”中查看付款结果'); }
  };
  const checkPayment = async () => {
    if (!order || checkingRef.current || leaving.current || !active.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const result = await post<{ status: string }>('/orders/' + encodeURIComponent(order.id) + '/payment-status');
      if (!active.current || leaving.current) return;
      if (isPaidOrderStatus(result.status) || ['CANCELLED', 'REFUNDED'].includes(result.status)) {
        await goToResult(order.id);
      } else if (!nativeOpen) {
        setError('暂未确认到账。如已扣款请勿重复支付，稍后再次查询或联系客服。');
      }
    } catch {
      if (active.current) setError('暂时无法查询，请稍后查看原订单。如已扣款请勿重复支付。');
    } finally {
      checkingRef.current = false;
      if (active.current) setChecking(false);
    }
  };
  useDidShow(() => {
    if (nativeOpen || awaitingResult) void checkPayment();
  });
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const balance = userStore.user?.balance || 0;

  useEffect(() => {
    if (!serviceId && !orderId) { setError('缺少商品或订单信息，请返回后重试'); return; }

    (async () => {
      try {
        const existing = orderId ? await get<OrderLite>(`/orders/${encodeURIComponent(orderId)}`) : null;
        if (existing && existing.status !== 'PENDING') {
          await navigation.whenIdle();
          await navigation.redirectTo({ url: `/pages/order-detail/index?id=${encodeURIComponent(existing.id)}` });
          return;
        }
        const [svc, methods] = await Promise.all([
          get<ServiceLite>(`/services/${encodeURIComponent(existing?.serviceId || serviceId)}`, { auth: false }),
          get<Record<Method, boolean> & { virtualReason?: string }>(`/payment/methods?client=${process.env.TARO_ENV === 'weapp' ? 'weapp' : 'h5'}&serviceId=${encodeURIComponent(existing?.serviceId || serviceId)}${existing ? `&orderId=${encodeURIComponent(existing.id)}` : ''}`, { auth: false }),
        ]);
        setService(svc);
        const candidates: Method[] = process.env.TARO_ENV === 'weapp' ? ['virtual'] : ['alipay', 'balance'];
        if (!active.current) return;
        const support = process.env.TARO_ENV === 'weapp'
          ? virtualPaymentSupport(existing?.amount ?? svc.price)
          : { ios: false, reason: '' };
        setApple(support.ios);
        const enabled = candidates.filter(key => methods[key] && !support.reason);
        setAvailableMethods(enabled);
        setMethod(enabled[0] || (process.env.TARO_ENV === 'weapp' ? 'virtual' : 'alipay'));
        setPaymentNotice(process.env.TARO_ENV === 'weapp' && !enabled.length ? support.reason || methods.virtualReason || '小程序虚拟支付正在开通中，暂时无法付款' : '');
        setMethodsReady(true);

        if (!enabled.length) { setOrder(existing); return; }

        const created = existing || await post<OrderLite>('/orders', { serviceId, quantity: 1 });
        setOrder(created);
      } catch (e: any) {
        setError(e?.message || '订单加载失败，请返回后重试');
      }
    })();
  }, [serviceId, orderId]);

  const copyOrderNo = () => {
    if (!order) return;
    Taro.setClipboardData({ data: order.orderNo });
  };

  const handlePay = async () => {
    if (!order || paymentLock.current || leaving.current || checkingRef.current || awaitingResult) return;
    if (!methodsReady || !availableMethods.length || !availableMethods.includes(method)) return;
    paymentLock.current = true;
    setError('');
    setPaying(true);
    try {
      // 微信支付需要真实小程序 openid：每次支付前换一个 wx.login code，由服务端兑换并绑定
      assertPrivacyConsent();
      let miniCode: string | undefined;
      if (method === 'virtual' && process.env.TARO_ENV === 'weapp') {
        const support = virtualPaymentSupport(order.amount);
        if (support.reason) throw new Error(support.reason);
        await ensureWechatPrivacy();
        try { miniCode = (await Taro.login()).code; } catch { throw new Error('微信授权失败，请退出小程序重新进入后重试'); }
        if (!miniCode) throw new Error('微信授权失败，请退出小程序重新进入后重试');
      }
      if (!active.current) return;
      const res = await post<{
        paid: boolean;
        order?: any;
        redirectUrl?: string;
        payParams?: Record<string, string>;
        virtualPayParams?: VirtualPayParams;
      }>(`/orders/${order.id}/pay`, {
        method,
        miniCode,
        client: process.env.TARO_ENV === 'weapp' ? 'weapp' : 'h5',
      });

      if (!active.current) return;
      if (res.paid) {
        if (method === 'virtual') { setAwaitingResult(true); await goToResult(order.id); return; }
        Taro.showToast({ title: '支付成功', icon: 'success' });
        setTimeout(() => {
          navigation.redirectTo({ url: `/pages/order-detail/index?id=${order.id}` });
        }, 700);
        return;
      }

      if (method === 'alipay' && res.redirectUrl) {
        if (process.env.TARO_ENV !== 'h5') throw new Error('请在手机浏览器打开网站后使用支付宝手机网站支付');
        const checkoutUrl = new URL(res.redirectUrl);
        if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'openapi.alipay.com') throw new Error('支付宝支付地址校验失败');
        window.location.assign(checkoutUrl.toString());
        return;
      }

      if (method === 'virtual' && res.virtualPayParams) {
        setNativeOpen(true);
        try { await requestVirtualPayment(res.virtualPayParams); }
        finally { if (active.current) setNativeOpen(false); }
        if (!active.current || leaving.current) return;
        // 微信回调不是收款凭证，交给订单页查单，并锁住二次支付。
        setAwaitingResult(true);
        await goToResult(order.id);
        return;
      }

      throw new Error('当前支付方式暂不可用，请更换后重试');
    } catch (e: any) {
      if (!active.current || leaving.current) return;
      if (e instanceof VirtualPaymentError && e.uncertain) {
        setAwaitingResult(true);
        await checkPayment();
        if (!active.current || leaving.current) return;
      }
      const msg = e?.message || e?.errMsg || '支付未完成，请稍后重试';
      if (e?.cancelled || (typeof msg === 'string' && (msg.includes('cancel') || msg.includes('取消')))) {
        setError('已取消支付');
      } else {
        setError(msg);
        if (method === 'virtual') {
          await Taro.showModal({ title: '付款暂未完成', content: msg + (e?.uncertain ? '。如已扣款，请先查询原订单，不要再次付款。' : ''), showCancel: false, confirmText: '知道了' }).catch(() => {});
        }
      }
    } finally {
      paymentLock.current = false;
      if (active.current) setPaying(false);
    }
  };

  const amount = order?.amount ?? service?.price ?? 0;
  const displayedMethods = METHODS.filter(m => process.env.TARO_ENV === 'weapp' ? m.key === 'virtual' : availableMethods.includes(m.key));

  return (
    <PageTransition className="page checkout">
      <NavBar title="确认支付" showBack transparent placeholder={false} />

      <View className="ck-hero">
        <Image className="reference-art ck-hero__image" src={artwork.paymentHero} mode="scaleToFill" />
        <View className="ck-hero__glow" />
        <View className="ck-hero__crystal" />
      </View>

      <Image className="reference-art ck-footer-image" src={artwork.paymentFooter} mode="scaleToFill" />
      <View className="container ck-body">
        {error && !order && <View className="ck-section"><Text>{error}</Text></View>}
        {/* ---------------- 商品信息 ---------------- */}
        <View className="ck-product">
          <Cover
            src={service?.cover || (/CAD/i.test(service?.title || '') ? artwork['order-cover'] : undefined)}
            icon="ruler"
            width="172px"
            height="162px"
            radius="14px"
          />
          <View className="ck-product__body">
            <Text className="ck-product__title">{service?.title === 'CAD制图' ? 'CAD制图服务' : service?.title || '加载中...'}</Text>
            <Text className="ck-product__desc">
              {service?.title === 'CAD制图' ? '工程图纸、平面图、施工图、三维建模、图纸修改优化' : service?.summary || service?.subtitle || ''}
            </Text>
            <View className="ck-product__tag">
              <Text className="ck-product__tag-text">
                {service?.deliveryType === 'AUTO' ? '自动发货' : '专业高效'}
              </Text>
            </View>
          </View>
          <View className="ck-product__price"><Text>¥{formatAmount(amount)}</Text></View>
        </View>

        {/* ---------------- 订单信息 ---------------- */}
        <View className="ck-section">
          <View className="ck-section__head">
            <View className="ck-section__bar" />
            <Text className="ck-section__title">订单信息</Text>
            <View className="ck-section__right" data-click-feedback="true" onClick={copyOrderNo}>
              <Text className="ck-section__no">订单号：{order?.orderNo || (paymentNotice ? '暂未创建' : '生成中...')}</Text>
              <View className="ck-section__copy" />
            </View>
          </View>

          <View className="ck-rows">
            <View className="ck-row">
              <Text className="ck-row__label">服务内容</Text>
              <Text className="ck-row__value">{service?.title === 'CAD制图' ? 'CAD图纸绘制与优化' : service?.title || '—'}</Text>
            </View>
            <View className="ck-row">
              <Text className="ck-row__label">交付时间</Text>
              <Text className="ck-row__value">预计 {service?.duration || '1-3 个工作日'}</Text>
            </View>
            <View className="ck-row ck-row--last">
              <Text className="ck-row__label">数量</Text>
              <Text className="ck-row__value">{order?.quantity ?? 1}</Text>
            </View>
          </View>
        </View>

        {/* ---------------- 支付方式 ---------------- */}
        <View className="ck-section">
          <View className="ck-section__head">
            <View className="ck-section__bar" />
            <Text className="ck-section__title">支付方式</Text>
          </View>

          <View className="ck-methods">
            {displayedMethods.map((m) => {
              const methodAvailable = availableMethods.includes(m.key);
              return (
              <View
                key={m.key}
                className={`ck-method ${method === m.key ? 'ck-method--active' : ''} ${!methodAvailable ? 'ck-method--unavailable' : ''}`}
                data-click-feedback={methodAvailable ? 'true' : undefined}
                onClick={() => {
                  if (methodAvailable) setMethod(m.key);
                  else if (paymentNotice) Taro.showToast({ title: paymentNotice, icon: 'none' });
                }}
              >
                {apple && m.key === 'virtual' ? <View className="ck-apple-icon"><View className="ck-apple-bag" /></View> : <Image className="ck-method__logo" src={artwork[m.key === 'virtual' ? 'wechat' : m.key]} mode="aspectFit" />}
                <View className="ck-method__body">
                  <View className="ck-method__name-row">
                    <Text className="ck-method__name">{apple && m.key === 'virtual' ? 'Apple 应用内购买' : m.name}</Text>
                    {m.badge && (
                      <View className="ck-method__badge">
                        <Text className="ck-method__badge-text">{m.badge}</Text>
                      </View>
                    )}
                  </View>
                  <Text className="ck-method__desc">
                    {m.key === 'virtual' && paymentNotice ? '暂不可用，请查看下方说明' : apple && m.key === 'virtual' ? '由微信调起 App Store 确认购买' : m.key === 'balance' ? `可用余额：¥${formatAmount(balance)}` : m.key === 'alipay' ? '跳转支付宝手机网站收银台' : m.desc}
                  </Text>
                </View>
                {methodAvailable && <View className={`ck-radio ${method === m.key ? 'ck-radio--on' : ''}`}>
                  {method === m.key && <View className="ck-radio__dot" />}
                </View>}
              </View>
              );
            })}
          </View>
        </View>

        {apple && !paymentNotice && <Text className="ck-ios-note">仅支持中国大陆 App Store 账户，请确保已允许 App 内购买。</Text>}
        {paymentNotice && <Text className="ck-ios-note ck-ios-note--error">{paymentNotice}</Text>}

        {/* ---------------- 合计 ---------------- */}
        <View className="ck-total">
          <Text className="ck-total__label">需支付</Text>
          <Text className="ck-total__amount">¥{formatAmount(amount)}</Text>
        </View>

        {error && order && <Text className="ck-ios-note ck-ios-note--error">{error}</Text>}
        {awaitingResult && <Text className="ck-ios-note">如已扣款，请勿重复付款。可在“我的订单”查看结果。</Text>}
        <View
          className={`ck-pay ${paying || !order || !methodsReady || !availableMethods.length ? 'ck-pay--disabled' : ''}`}
          data-click-feedback="true" onClick={awaitingResult || nativeOpen ? checkPayment : handlePay}
        >
          <View className="ck-pay__shield" />
          <Text className="ck-pay__text">{checking ? '正在查询付款结果…' : awaitingResult || nativeOpen ? '查询付款结果' : paying ? '准备支付中…' : error && !order ? '订单加载失败' : !methodsReady ? '正在确认支付方式…' : !availableMethods.length ? '暂无可用支付方式' : !order ? '正在加载订单…' : apple ? '确认购买' : '立即支付'}</Text>
        </View>

        {awaitingResult && order && !paying && <View className="ck-ios-action" onClick={() => goToResult(order.id)}>查看原订单 ›</View>}
        <View className="ck-trust">
          <View className="ck-trust__line" />
          <View className="ck-trust__badge" />
          <Text className="ck-trust__text">交易安全保障 · 信息加密保护</Text>
          <View className="ck-trust__line" />
        </View>
      </View>
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
