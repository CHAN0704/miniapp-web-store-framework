import { navigation } from '../../utils/navigation';
import { useEffect, useRef, useState } from 'react';
import { View, Text, Image, Button } from '@tarojs/components';
import { useTheme } from '../../store/theme';
import Taro, { useDidShow, useDidHide, usePullDownRefresh } from '@tarojs/taro';
import { createAdminEntryCounter } from '../../utils/admin-entry';
import TabBar from '../../components/TabBar';
import HomeBlocks, { HomeBlock, HomeCategory } from '../../components/HomeBlocks';
import { get } from '../../services/request';
import { getNavMetrics } from '../../utils/system';
import './index.scss';
import { artwork } from '../../assets/artwork';
import { lineIcon } from '../../assets/line-icons';
import TabShell from '../../components/TabShell';
import { useSectionLifecycle } from '../../components/TabShell/lifecycle';
import { HOME_REFRESH_EVENT } from '../../utils/section-shell';

interface HomeData {
  site: { name: string; slogan: string; subSlogan: string; notice: string };
  categories: HomeCategory[];
  hot: any[];
  blocks?: HomeBlock[];
}

function Home() {
  const [data, setData] = useState<HomeData | null>(null);
  const { statusBarHeight, navHeight } = getNavMetrics();
  const headerTop = process.env.TARO_ENV === 'weapp' ? statusBarHeight + navHeight + 8 : 16;
  const { theme, toggleTheme } = useTheme();
  const adminEntry = useRef(createAdminEntryCounter()).current;
  const openingAdmin = useRef(false);
  const enterAdmin = async (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    if (openingAdmin.current || !adminEntry.tap()) return;
    openingAdmin.current = true;
    if (process.env.TARO_ENV === 'h5') {
      window.location.assign('/admin/login');
      return;
    }
    try {
      await navigation.navigateTo({ url: '/pages/admin-entry/index' });
    } catch {
      Taro.showToast({ title: '暂时无法打开，请重试', icon: 'none' });
    } finally { openingAdmin.current = false; }
  };

  const pending = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const refresh = () => {
    if (pending.current) return pending.current;
    const request = get<HomeData>('/home', { auth: false })
      .then(res => { if (mounted.current) setData(previous => JSON.stringify(previous) === JSON.stringify(res) ? previous : res); })
      .catch(() => {})
      .finally(() => { pending.current = null; });
    pending.current = request;
    return request;
  };
  useSectionLifecycle(() => { openingAdmin.current = false; adminEntry.reset(); void refresh(); }, () => adminEntry.reset());
  usePullDownRefresh(() => { void refresh().finally(() => Taro.stopPullDownRefresh()); });
  useEffect(() => {
    const receive = (done: () => void) => { void refresh().finally(done); };
    Taro.eventCenter.on(HOME_REFRESH_EVENT, receive);
    return () => { Taro.eventCenter.off(HOME_REFRESH_EVENT, receive); };
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const onFocus = () => {
      adminEntry.reset();
      openingAdmin.current = false;
      if (document.visibilityState === 'visible') void refresh();
    };
    if (process.env.TARO_ENV === 'h5') {
      window.addEventListener('focus', onFocus);
      window.addEventListener('pageshow', onFocus);
      document.addEventListener('visibilitychange', onFocus);
    }
    return () => {
      mounted.current = false;
      if (process.env.TARO_ENV === 'h5') {
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pageshow', onFocus);
        document.removeEventListener('visibilitychange', onFocus);
      }
    };
  }, []);
  // Successful empty responses must stay empty when all components are disabled.
  const categories = data?.categories || [];
  const blocks: HomeBlock[] = data?.blocks ?? (data ? [
    { id: 'search', type: 'search', title: '搜索服务，例如：网站部署、CAD制图...', enabled: true },
    { id: 'categories', type: 'categories', title: '服务分类', enabled: true },
    { id: 'promo', type: 'promo', title: '定制你的专属服务', subtitle: '让技术为你所用，开启更多可能', buttonText: '立即咨询', targetType: 'contact', enabled: true },
  ] : []);

  const slogan = data?.site?.slogan || '用数字的力量\n创造更多可能';
  const subSlogan = data?.site?.subSlogan || '专业 · 高效 · 定制化';

  return (
    <PageTransition className="page page--with-tabbar home" onClick={adminEntry.reset}>
      {/* ---------------- Hero ---------------- */}
      <View className="hero" style={{ paddingTop: `${headerTop}px`, height: `${headerTop + 232}px` }}>
        <Image className="reference-art hero__image" src={artwork.homeHero} mode="scaleToFill" />
        <Button className="hero__admin-hotspot" aria-label="人物头像" hoverClass="none" onClick={enterAdmin} />
        <View className="hero__streaks" />
        <View className="hero__light-art"><Image src={lineIcon('spark', '#b49bce')} className="hero__light-spark" /></View>
        <View className="hero__toolbar">
        <View className="hero__brand">
          <Button className="brand-logo-entry" aria-label="品牌 Logo" hoverClass="none" onClick={enterAdmin}>
            <Image className="brand-logo" src={lineIcon('spark', theme === 'light' ? '#8b6ba8' : '#d6b8f1')} mode="aspectFit" />
          </Button>
          <View className="brand-text">
            <Text className="brand-text__cn">数字商店</Text>
            <Text className="brand-text__cn">虚拟商店</Text>
            <Text className="brand-text__en">DIGITAL STORE DEMO</Text>
          </View>
        </View>
        <Button
          className="theme-toggle"
          aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
          onClick={toggleTheme}
        >
          <Image className="theme-toggle__icon" src={lineIcon(theme === 'dark' ? 'sun' : 'moon', theme === 'light' ? '#695578' : '#dfcfed')} mode="aspectFit" />
        </Button>
        </View>

        <View className="hero__title-wrap" style={{ top: `${headerTop + 96}px` }}>
          <Text className="hero__title">{slogan}</Text>
          <View className="hero__rule" />
          <Text className="hero__sub">{subSlogan}</Text>
        </View>
      </View>

      <HomeBlocks blocks={blocks} categories={categories} />
      {process.env.TARO_ENV === 'h5' && (
        <View className="site-footer">
          
          <a className="site-footer__record" href="#/pages/legal/index?type=privacy">隐私政策与设置</a>
          <Text className="site-footer__copyright">数字商店示例</Text>
        </View>
      )}
      <TabBar active="home" />
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';

export default function Index() {
  return process.env.TARO_ENV === 'weapp' ? <TabShell><Home /></TabShell> : <Home />;
}
