import { navigation } from '../../utils/navigation';
import { consumeTabRoute, TAB_ROUTE_EVENT } from '../../utils/tab-route';
import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, PageContainer } from '@tarojs/components';
import Taro, { useDidHide, useDidShow, useRouter } from '@tarojs/taro';
import ServiceDetailContent, { ServiceDetail } from '../../components/ServiceDetail';
import TabBar from '../../components/TabBar';
import Cover from '../../components/Cover';
import Empty from '../../components/Empty';
import { get } from '../../services/request';
import { formatPrice, iconFor } from '../../utils/format';
import '../../pages/category/index.scss';
import { useSectionLifecycle } from '../../components/TabShell/lifecycle';
import { getNavMetrics } from '../../utils/system';

interface Cat {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  cover: string;
  coverDisplay?: { displayMode?: 'cover' | 'contain'; focalX?: number; focalY?: number; zoom?: number };
  count: number;
}

interface Svc {
  id: string;
  title: string;
  subtitle: string;
  cover: string;
  coverDisplay?: { displayMode?: 'cover' | 'contain'; focalX?: number; focalY?: number; zoom?: number };
  price: number;
  unit: string;
  tags: string[];
  sales: number;
}

export default function Category() {
  const router = useRouter();
  const [cats, setCats] = useState<Cat[]>([]);
  const [active, setActive] = useState(router.params?.id || '');
  const [displayed, setDisplayed] = useState<{ categoryId: string; list: Svc[] }>({ categoryId: '', list: [] });
  const list = displayed.list;
  const categoryCache = useRef(new Map<string, Svc[]>());
  const { statusBarHeight, navHeight } = getNavMetrics();
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [detail, setDetail] = useState<ServiceDetail | null>(() => {
    if (process.env.TARO_ENV !== 'weapp' || !router.params?.openServiceId) return null;
    const cached = Taro.getStorageSync('pendingServiceDetail') as ServiceDetail | undefined;
    if (cached?.id !== router.params.openServiceId) return null;
    Taro.removeStorageSync('pendingServiceDetail');
    return cached;
  });
  const [backTrap, setBackTrap] = useState(false);
  const detailRef = useRef(detail);
  detailRef.current = detail;
  const visible = useRef(true);
  const suppressBack = useRef(false);
  const leaving = useRef(false);
  const openingDetail = useRef(false);
  const trapClosed = useRef<(() => void) | null>(null);

  const applyTabRoute = () => {
    const params = consumeTabRoute('/pages/category/index');
    if (!params) return;
    if (params.id) setActive(params.id);
    if (params.openServiceId) {
      const cached = Taro.getStorageSync('pendingServiceDetail') as ServiceDetail | undefined;
      if (cached?.id === params.openServiceId) {
        Taro.removeStorageSync('pendingServiceDetail');
        detailRef.current = cached;
        setDetail(cached);
        suppressBack.current = false;
        setBackTrap(true);
      } else void openDetail(params.openServiceId);
    } else {
      detailRef.current = null;
      setDetail(null);
      setBackTrap(false);
    }
  };
  useEffect(() => {
    if (process.env.TARO_ENV !== 'weapp') return;
    const receive = (path: string) => { if (path === '/pages/category/index') applyTabRoute(); };
    Taro.eventCenter.on(TAB_ROUTE_EVENT, receive);
    // onShow can run before the React component first subscribes.
    applyTabRoute();
    return () => { Taro.eventCenter.off(TAB_ROUTE_EVENT, receive); };
  }, []);

  // The native container only intercepts system back; the visible detail stays
  // mounted separately until the back operation has completed.
  const dismissBackTrap = async () => {
    suppressBack.current = true;
    if (!backTrap) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { trapClosed.current = null; resolve(); }, 300);
      trapClosed.current = () => { clearTimeout(timer); trapClosed.current = null; resolve(); };
      setBackTrap(false);
    });
  };
  useSectionLifecycle(() => {
    visible.current = true;
    setRefreshKey(value => value + 1);
    suppressBack.current = false;
    setBackTrap(!!detailRef.current);
    if (process.env.TARO_ENV === 'weapp') applyTabRoute();
  }, () => {
    visible.current = false;
    suppressBack.current = true;
    setBackTrap(false);
  });
  const closeDetail = async () => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await navigation.whenIdle();
      if (!detailRef.current || !visible.current) return;
      await navigation.updateView(async () => {
        await dismissBackTrap();
        setDetail(null);
      });
    } finally { suppressBack.current = false; leaving.current = false; }
  };
  const onTrapLeave = () => {
    trapClosed.current?.();
    setBackTrap(false);
    if (!suppressBack.current && visible.current && detailRef.current) void closeDetail();
  };
  const navigateOut = async (action: () => Promise<unknown>) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await navigation.whenIdle();
      await dismissBackTrap();
      await action();
    } finally {
      leaving.current = false;
      if (visible.current) {
        suppressBack.current = false;
        setBackTrap(!!detailRef.current);
      }
    }
  };

  useEffect(() => {
    get<Cat[]>('/categories', { auth: false })
      .then((res) => {
        setCats(res);
        if (res.length) setActive(value => value || res[0].id);
      })
      .catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (process.env.TARO_ENV !== 'h5') return;
    const refresh = () => { if (document.visibilityState === 'visible' && visible.current) setRefreshKey(value => value + 1); };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const cached = categoryCache.current.get(active);
    if (cached) setDisplayed({ categoryId: active, list: cached });
    setLoading(true);
    get<{ list: Svc[] }>(`/services?categoryId=${active}&pageSize=50`, { auth: false })
      .then((res) => {
        const items = res.list || [];
        categoryCache.current.set(active, items);
        if (current) setDisplayed(previous => previous.categoryId === active && JSON.stringify(previous.list) === JSON.stringify(items) ? previous : { categoryId: active, list: items });
      })
      .catch(() => {})
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [active, refreshKey]);

  const openDetail = async (id: string) => {
    if (process.env.TARO_ENV !== 'weapp') return navigation.navigateTo({ url: `/pages/detail/index?id=${id}` });
    if (leaving.current || openingDetail.current) return;
    openingDetail.current = true;
    try {
      await navigation.updateView(async () => {
        const product = await get<ServiceDetail>(`/services/${id}`, { auth: false });
        setDetail(product);
        suppressBack.current = false;
        setBackTrap(true);
      });
    } catch {
      Taro.showToast({ title: '商品加载失败，请重试', icon: 'none' });
    } finally {
      openingDetail.current = false;
    }
  };

  useEffect(() => {
    const openServiceId = router.params?.openServiceId;
    if (process.env.TARO_ENV !== 'weapp' || !openServiceId || detailRef.current?.id === openServiceId) return;
    void openDetail(openServiceId);
    // The route parameter is immutable for this category page instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.params?.openServiceId]);

  return (
    <PageTransition className="page page--with-tabbar category">
      <View className="c-head" style={process.env.TARO_ENV === 'weapp' ? { paddingTop: `${statusBarHeight + navHeight + 8}px` } : undefined}>
        <Text className="c-head__title">服务分类</Text>
        <View
          className="c-search"
          data-click-feedback="true" onClick={() => navigation.navigateTo({ url: '/pages/search/index' })}
        >
          <View className="c-search__circle" />
          <Text className="c-search__text">搜索全部服务</Text>
        </View>
      </View>

      <View className="c-body">
        {/* 左侧分类 */}
        <ScrollView scrollY className="c-side" showScrollbar={false}>
          {cats.map((c) => (
            <View
              key={c.id}
              className={`c-side__item ${active === c.id ? 'c-side__item--active' : ''}`}
              data-click-feedback="true" onClick={() => setActive(c.id)}
            >
              <Text className="c-side__glyph">{iconFor(c.icon)}</Text>
              <Text className="c-side__name">{c.name}</Text>
              {active === c.id && <View className="c-side__bar" />}
            </View>
          ))}
        </ScrollView>

        {/* 右侧列表 */}
        <ScrollView scrollY className="c-main" showScrollbar={false}>
          {cats
            .filter((c) => c.id === (displayed.categoryId || active))
            .map((c) => (
              <View key={c.id} className="c-banner">
                <Text className="c-banner__name">{c.name}</Text>
                <Text className="c-banner__sub">{c.subtitle}</Text>
              </View>
            ))}

          {list.map((s) => (
            <View key={s.id} className="c-item" data-click-feedback="true" onClick={() => openDetail(s.id)}>
              <Cover src={s.cover} display={s.coverDisplay} icon="cube" width="140px" height="140px" radius="14px" />
              <View className="c-item__body">
                <Text className="c-item__title">{s.title}</Text>
                <Text className="c-item__sub">{s.subtitle}</Text>
                <View className="c-item__foot">
                  <Text className="c-item__price">
                    ¥{formatPrice(s.price)}
                    <Text className="c-item__unit">/{s.unit}</Text>
                  </Text>
                  <Text className="c-item__sales">已售 {s.sales}</Text>
                </View>
              </View>
            </View>
          ))}

          {!loading && displayed.categoryId === active && list.length === 0 && <Empty text="该分类暂无服务" hint="换个分类看看" />}
          <View style={{ height: '40px' }} />
        </ScrollView>
      </View>

      <TabBar active="category" />
      {process.env.TARO_ENV === 'weapp' && (
        <>
          {detail && (
            <ScrollView key={detail.id} scrollY className="category-detail" showScrollbar={false}>
              <ServiceDetailContent
                key={detail.id}
                id={detail.id}
                initialData={detail}
                onBack={() => { void closeDetail(); }}
                onOpenRelated={(id) => { void openDetail(id); }}
                navigateOut={navigateOut}
              />
            </ScrollView>
          )}
          <PageContainer
            show={backTrap}
            duration={0}
            overlay={false}
            customStyle="width:0;height:0;background:transparent;pointer-events:none;"
            onAfterLeave={onTrapLeave}
          />
        </>
      )}
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
