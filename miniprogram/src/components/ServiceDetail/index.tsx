import { userStore } from '../../store/user';
import { openLogin } from '../../utils/auth';
import { navigation } from '../../utils/navigation';
import { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image } from '@tarojs/components';
import Taro from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import Cover from '../../components/Cover';
import { galleryItemDisplay, galleryItemUrl, type ImageDisplayMeta } from '../../utils/image-display';
import SectionTitle from '../../components/SectionTitle';
import { get } from '../../services/request';
import { favoritesApi } from '../../services/bot47-api';
import { formatPrice, iconFor } from '../../utils/format';
import '../../pages/detail/index.scss';
import { useTheme } from '../../store/theme';
import { artwork } from '../../assets/artwork';
import { resolveMediaUrl } from '../../utils/media';
import { getNavMetrics } from '../../utils/system';
import ContactModal from '../ContactModal';

interface Feature {
  icon: string;
  title: string;
  desc: string;
  image?: string;
}

interface CaseStudy { title: string; desc: string; image: string; imageDisplay?: ImageDisplayMeta }
interface ServiceFaq { q: string; a: string }

export interface ServiceDetail {
  id: string;
  title: string;
  subtitle: string;
  cover: string;
  banner: string;
  price: number;
  originalPrice: number;
  unit: string;
  tags: string[];
  summary: string;
  features: Feature[];
  gallery: Array<string | { url: string; displayMode?: 'cover' | 'contain'; focalX?: number; focalY?: number; zoom?: number }>;
  coverDisplay?: { displayMode?: 'cover' | 'contain'; focalX?: number; focalY?: number; zoom?: number };
  caseStudies?: CaseStudy[];
  faqs?: ServiceFaq[];
  deliveryNote: string;
  duration: string;
  sales: number;
  categoryName: string;
  deliveryType: string;
}

const TABS = ['服务介绍', '服务优势', '作品展示', '常见问题'];

const FAQ = [
  { q: '下单后多久开始处理？', a: '支付成功后 1 个工作日内由专属客服对接，确认需求后排期。' },
  { q: '可以修改需求吗？', a: '交付前可免费调整 2 次；重大变更按新需求重新报价。' },
  { q: '支持哪些交付格式？', a: '常规提供源文件 + PDF/PNG 预览，特殊格式下单时备注即可。' },
  { q: '不满意怎么办？', a: '首次交付不满意可申请退款，已消耗工时部分按比例扣除。' },
];

interface Props {
  id: string;
  initialData?: ServiceDetail;
  onBack?: () => void;
  onOpenRelated?: (id: string) => void;
  navigateOut?: (action: () => Promise<unknown>) => Promise<void>;
}

export default function ServiceDetailContent({ id, initialData, onBack, onOpenRelated, navigateOut }: Props) {
  const { theme } = useTheme();
  const [data, setData] = useState<ServiceDetail | null>(initialData || null);
  const [related, setRelated] = useState<any[]>([]);
  const [tab, setTab] = useState(0);
  const [favorited, setFavorited] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  useEffect(() => {
    let current = true;
    if (!initialData) {
      get<ServiceDetail>(`/services/${id}`, { auth: false })
        .then((res) => { if (current) setData(res); })
        .catch(() => null);
    }
    get<any[]>(`/services/${id}/related`, { auth: false })
      .then((res) => { if (current) setRelated(res); })
      .catch(() => null);
    return () => { current = false; };
  }, [id, initialData]);

  const runNavigation = (action: () => Promise<unknown>) => {
    void (navigateOut ? navigateOut(action) : action()).catch(() => {
      Taro.showToast({ title: '暂时无法打开，请重试', icon: 'none' });
    });
  };
  const goCheckout = () => {
    if (!data) return;
    const url = data.deliveryType === 'AI_REPORT' ? `/pages/ai-report/index?serviceId=${data.id}` : `/pages/checkout/index?id=${data.id}`;
    runNavigation(() => !userStore.token ? openLogin(url) : navigation.navigateTo({ url }));
  };

  const previewProductImage = (current: string, candidates: string[] = []) => {
    const resolved = resolveMediaUrl(current);
    if (!resolved) return;
    const urls = Array.from(new Set([resolved, ...candidates.map(resolveMediaUrl)].filter(Boolean)));
    Taro.previewImage({ current: resolved, urls }).catch(() => {
      Taro.showToast({ title: '图片暂时无法预览', icon: 'none' });
    });
  };

  const goContact = () => setContactOpen(true);

  useEffect(() => {
    if (!id || !userStore.token) return;
    let alive = true;
    favoritesApi.status([id]).then(r => { if (alive) setFavorited(r.favorited.includes(id)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id, userStore.token]);

  const toggleFavorite = async () => {
    if (!userStore.token) { void openLogin(); return; }
    const next = !favorited;
    setFavorited(next);
    try {
      if (next) await favoritesApi.add(id);
      else await favoritesApi.remove(id);
      Taro.showToast({ title: next ? '已收藏' : '已取消收藏', icon: 'none' });
    } catch {
      setFavorited(!next);
      Taro.showToast({ title: '操作失败，请稍后再试', icon: 'none' });
    }
  };

  const isCad = /CAD/i.test(data?.title || '');
  // BOT-51: 封面设为「完整显示」且没有单独的详情大图时，banner 按海报原比例展开，标题移到海报下方，不再压在图上。
  const posterMode = !data?.banner && !!data?.cover && data?.coverDisplay?.displayMode === 'contain';
  const navMetrics = getNavMetrics();
  const navTotalHeight = navMetrics.statusBarHeight + navMetrics.navHeight;
  const gallery = data?.gallery?.length ? data.gallery : isCad ? [artwork.villa, artwork.plan, artwork.gear] : [];
  const galleryUrls = gallery.map(galleryItemUrl).filter(Boolean);
  const caseStudies = data?.caseStudies || [];
  const faqs = data?.faqs?.length ? data.faqs : FAQ;
  const priceText = data ? formatPrice(data.price) : '--';

  return (
    <View className={`page detail theme-${theme}`}>
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
      <NavBar title="服务详情" showBack transparent placeholder={false} onBack={onBack} />

      {/* ---------------- Banner ---------------- */}
      <View
        className={'d-banner' + (isCad && !data?.banner && !data?.cover ? ' d-banner--cad' : '') + (posterMode ? ' d-banner--poster' : '')}
        style={posterMode ? { paddingTop: `${navTotalHeight}px` } : undefined}
        onClick={() => previewProductImage(data?.banner || data?.cover || '')}
      >
        {isCad && !data?.banner && !data?.cover && <Image className="reference-art d-banner__image" src={artwork.cadHero} mode="scaleToFill" />}
        <View className="d-banner__glow" />
        <Cover
          src={data?.banner || data?.cover}
          display={data?.banner ? undefined : data?.coverDisplay}
          natural={posterMode}
          icon="ruler"
          width="100%"
          height="100%"
          radius="0"
          className="d-banner__cover"
          lazyLoad={false}
        />
        <View className="d-banner__mask" />
        <View className="d-banner__scrim" />
        <View className="d-banner__text">
          <Text className="d-banner__title">{data?.title || '加载中'}</Text>
          <Text className="d-banner__sub">{data?.subtitle || ''}</Text>
          <View className="d-banner__rule" />
          <Text className="d-banner__en">{isCad ? 'CAD DESIGN' : (data?.categoryName || 'SERVICE').toUpperCase()}</Text>
        </View>
      </View>

      {/* ---------------- 商品卡 ---------------- */}
      <View className="container">
        <View className="d-card">
          <Cover
            src={data?.cover || (isCad ? artwork['cad-cover'] : undefined)}
            display={data?.coverDisplay}
            icon="ruler"
            width="133px"
            height="134px"
            radius="14px"
            className="d-card__cover"
            onClick={() => previewProductImage(data?.cover || (isCad ? artwork['cad-cover'] : '') || '')}
          />
          <View className="d-card__main">
            <Text className="d-card__title">{data?.title}</Text>
            <Text className="d-card__desc">
              {data?.summary || '专业服务，按需定制，交付及时。'}
            </Text>
            <View className="d-card__tags">
              {(data?.tags || []).map((t) => (
                <View key={t} className="d-tag">
                  <View className="d-tag__check" />
                  <Text className="d-tag__text">{t}</Text>
                </View>
              ))}
            </View>
          </View>
          <View className="d-card__price">
            <Text className="d-card__price-num">
              <Text className="d-card__price-symbol">¥</Text>
              {priceText}
            </Text>
            <Text className="d-card__price-unit">起</Text>
            <Text className="d-card__price-hint">根据需求报价 ›</Text>
          </View>
        </View>
      </View>

      {/* ---------------- Tabs ---------------- */}
      <View className="d-tabs">
        <ScrollView scrollX className="d-tabs__scroll" showScrollbar={false}>
          {TABS.map((t, i) => (
            <View
              key={t}
              className={`d-tab ${i === tab ? 'd-tab--active' : ''}`}
              data-click-feedback="true" onClick={() => setTab(i)}
            >
              <Text className="d-tab__text">{t}</Text>
              {i === tab && <View className="d-tab__line" />}
            </View>
          ))}
        </ScrollView>
      </View>

      <View className="container">
        {/* ---------------- 服务介绍 ---------------- */}
        <View style={{ display: tab === 0 ? 'block' : 'none' }}>
          <View className="d-section">
            <SectionTitle title="服务内容" />
            <Text className="d-summary">
              {data?.summary || '涵盖需求沟通、方案确认、执行交付与售后支持的全流程服务。'}
            </Text>

            <View className="d-features">
              {(data?.features || []).map((f) => (
                <View key={f.title} className="d-feature">
                  <View className="d-feature__icon">
                    {(f.image ? resolveMediaUrl(f.image) : artwork[f.icon]) ? <Image className="d-feature__image" src={f.image ? resolveMediaUrl(f.image) : artwork[f.icon]} mode="aspectFit" lazyLoad onError={() => {}} /> : <Text className="d-feature__glyph">{iconFor(f.icon)}</Text>}
                  </View>
                  <View className="d-feature__body">
                    <Text className="d-feature__title">{f.title}</Text>
                    <Text className="d-feature__desc">{f.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ---------------- 服务优势 ---------------- */}
        <View style={{ display: tab === 1 ? 'block' : 'none' }}>
          <View className="d-section">
            <SectionTitle title="为什么选择我们" />
            <View className="d-adv">
              {(data?.features?.length ? data.features : [
                { t: '专业团队', d: '平均 5 年以上行业经验，交付前内部评审' },
                { t: '进度可追踪', d: '每个节点主动同步，随时可查订单状态' },
                { t: '按需定制', d: '不用套模板，按你的实际场景产出' },
                { t: '售后无忧', d: '交付后 7 天内免费答疑' },
              ]).map((x: any, i: number) => (
                <View key={x.title || x.t || i} className="d-adv__item">
                  {x.image ? <Image className="d-adv__image" src={resolveMediaUrl(x.image)} mode="aspectFit" lazyLoad /> : <View className="d-adv__dot" />}
                  <View className="d-adv__text">
                    <Text className="d-adv__title">{x.title || x.t}</Text>
                    <Text className="d-adv__desc">{x.desc || x.d}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ---------------- 作品展示 ---------------- */}
        <View style={{ display: (tab === 0 || tab === 2) && (caseStudies.length > 0 || gallery.length > 0) ? 'block' : 'none' }}>
          <View className="d-section">
            <SectionTitle title="作品展示" action="查看更多" onAction={() => setTab(2)} />
            {caseStudies.length > 0 ? <View className="d-case-list">{caseStudies.map((item, i) => <View key={`${item.title}-${i}`} className="d-case">
              {item.image && <Cover src={item.image} display={item.imageDisplay || { displayMode: 'contain' }} natural icon="cube" width="100%" height="300px" radius="14px" onClick={() => previewProductImage(item.image, caseStudies.map((entry) => entry.image))} />}
              {item.title && <Text className="d-case__title">{item.title}</Text>}
              {item.desc && <Text className="d-case__desc">{item.desc}</Text>}
            </View>)}</View> : <View className="d-gallery">
              {gallery.map((g, i) => (
                <Cover
                  key={i}
                  src={galleryItemUrl(g)}
                  display={galleryItemDisplay(g)}
                  icon={i === 0 ? 'home' : i === 1 ? 'ruler' : 'cube'}
                  width="31.5%"
                  height="144px"
                  radius="14px"
                  onClick={() => previewProductImage(galleryItemUrl(g), galleryUrls)}
                />
              ))}
            </View>}
            {tab === 2 && related.length > 0 && (
              <>
                <SectionTitle title="相关服务" compact />
                {related.map((r) => (
                  <View
                    key={r.id}
                    className="d-related"
                    data-click-feedback="true" onClick={() => onOpenRelated ? onOpenRelated(r.id) : runNavigation(() => navigation.redirectTo({ url: `/pages/detail/index?id=${r.id}` }))}
                  >
                    <Cover src={r.cover} display={r.coverDisplay} icon="cube" width="96px" height="96px" radius="12px" onClick={() => previewProductImage(r.cover)} />
                    <View className="d-related__body">
                      <Text className="d-related__title">{r.title}</Text>
                      <Text className="d-related__sub">{r.subtitle}</Text>
                    </View>
                    <Text className="d-related__price">¥{formatPrice(r.price)}</Text>
                  </View>
                ))}
              </>
            )}
          </View>
        </View>

        {/* ---------------- 常见问题 ---------------- */}
        <View style={{ display: tab === 3 ? 'block' : 'none' }}>
          <View className="d-section">
            <SectionTitle title="常见问题" />
            {faqs.map((f, i) => (
              <View key={i} className="d-faq">
                <Text className="d-faq__q">Q{i + 1}. {f.q}</Text>
                <Text className="d-faq__a">{f.a}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ---------------- 交付说明 ---------------- */}
        {tab !== 0 && data?.deliveryNote && (
          <View className="d-note">
            <View className="d-note__bar" />
            <Text className="d-note__text">{data.deliveryNote}</Text>
          </View>
        )}
      </View>

      {/* ---------------- 底部操作栏 ---------------- */}
      <View className="d-bar">
        <View className="d-bar__icons">
          <View className="d-bar__icon" data-click-feedback="true" onClick={toggleFavorite}>
            <Text className={`d-bar__icon-glyph ${favorited ? 'is-on' : ''}`}>
              {favorited ? '★' : '☆'}
            </Text>
            <Text className="d-bar__icon-text">收藏</Text>
          </View>
        </View>
        <View className="d-bar__chat" data-click-feedback="true" onClick={goContact}>
          <View className="d-bar__chat-icon" />
          <Text className="d-bar__chat-text">聊一聊</Text>
        </View>
        <View className="d-bar__cta" data-click-feedback="true" onClick={goCheckout}>
          <View className="cart-icon" />
          <Text className="d-bar__cta-text">{data?.deliveryType === 'AI_REPORT' ? '输入要求 · AI 制作' : '立即下单'}</Text>
        </View>
      </View>
    </View>
  );
}

