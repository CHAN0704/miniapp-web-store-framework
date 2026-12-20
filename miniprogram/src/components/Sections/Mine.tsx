import { navigation } from '../../utils/navigation';
import { useEffect, useState } from 'react';
import { View, Text, Image } from '@tarojs/components';
import Taro from '@tarojs/taro';
import TabBar from '../../components/TabBar';
import { openLogin } from '../../utils/auth';
import { userStore, UserInfo } from '../../store/user';
import { formatAmount } from '../../utils/format';
import { getNavMetrics } from '../../utils/system';
import '../../pages/mine/index.scss';

const ENTRIES = [
  { key: 'PENDING', label: '待支付', glyph: '⌛' },
  { key: 'PAID', label: '待交付', glyph: '◷' },
  { key: 'DELIVERED', label: '已交付', glyph: '✓' },
  { key: 'COMPLETED', label: '已完成', glyph: '★' },
];

const TOOLS = [
  { label: '我的订单', desc: '全部订单与进度', url: '/pages/orders/index' },
  { label: '我的报告与 PPT', desc: '制作进度、预览、下载与修改', url: '/pages/report-history/index' },
  { label: '我的收藏', desc: '收藏的服务，可随时取消', url: '/pages/favorites/index' },
  { label: '联系客服', desc: '查看商家配置的联系方式', url: '/pages/contact/index' },
  { label: '常见问题', desc: '支付、交付、退款说明', url: '' },
  { label: '关于我们', desc: '数字商店示例', url: '' },
  { label: '用户服务协议', desc: '服务、交付与售后规则', url: '/pages/legal/index?type=terms' },
  { label: '隐私政策与设置', desc: '信息使用说明、授权与隐私权利', url: '/pages/legal/index?type=privacy' },
];

function maskPhone(phone: string) {
  if (!phone || phone.length < 7) return phone || '';
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export default function Mine() {
  const { statusBarHeight, navHeight } = getNavMetrics();
  const [user, setUser] = useState<UserInfo | null>(userStore.user);

  useEffect(() => userStore.subscribe(setUser), []);
  useSectionLifecycle(() => {
    setUser(userStore.user);
    if (userStore.token) void userStore.restore();
  });
  const logout = async () => {
    const result = await Taro.showModal({ title: '退出登录', content: '确认退出当前账号？', confirmText: '退出登录', confirmColor: '#a97aca' });
    if (!result.confirm) return;
    userStore.clear();
    await navigation.reLaunch({ url: '/pages/mine/index' });
  };

  const switchAccount = async () => {
    const result = await Taro.showModal({ title: '切换账号', content: '退出当前登录并使用其他账号登录，原账号和订单会保留。', confirmText: '切换账号', confirmColor: '#a97aca' });
    if (!result.confirm) return;
    userStore.clear();
    await navigation.reLaunch({ url: '/pages/login/index?returnUrl=%2Fpages%2Fmine%2Findex' });
  };

  const go = (url: string) => {
    if (!url) {
      Taro.showToast({ title: '功能规划中', icon: 'none' });
      return;
    }
    if ((url.includes('orders') || url.includes('ai-report') || url.includes('favorites') || url.includes('account-delete') || url.includes('bind-phone')) && !userStore.token) {
      void openLogin(url); return;
    }
    if (url.includes('contact')) navigation.reLaunch({ url });
    else navigation.navigateTo({ url });
  };

  return (
    <PageTransition className="page page--with-tabbar mine">
      <View className="m-hero" style={process.env.TARO_ENV === 'weapp' ? { paddingTop: `${statusBarHeight + navHeight + 8}px` } : undefined}>
        <View className="m-hero__glow" />
        <View className={`m-user ${!user ? 'm-user--guest' : ''}`} data-click-feedback="true" onClick={() => { if (!user) void openLogin('/pages/mine/index'); }}>
          <View className="m-avatar">
            {user?.avatar ? (
              <Image className="m-avatar__img" src={user.avatar} mode="aspectFill" />
            ) : (
              <Text className="m-avatar__glyph">✦</Text>
            )}
          </View>
          <View className="m-user__body">
            <Text className="m-user__name">{user?.nickname || '未登录用户'}</Text>
            <Text className="m-user__id">
              {user ? `ID ${user.id.slice(-8).toUpperCase()}` : '点击登录后同步订单'}
            </Text>
          </View>
          {!user && <View className="m-login"><Text>登录 / 注册</Text></View>}
        </View>

        <View className="m-balance">
          <View className="m-balance__item">
            <Text className="m-balance__num">¥{formatAmount(user?.balance || 0)}</Text>
            <Text className="m-balance__label">账户余额</Text>
          </View>
          <View className="m-balance__divider" />
          <View className="m-balance__item">
            <Text className="m-balance__num">0</Text>
            <Text className="m-balance__label">优惠券</Text>
          </View>
        </View>
      </View>

      <View className="container">
        <View className="m-orders">
          <View className="m-orders__head">
            <Text className="m-orders__title">我的订单</Text>
            <Text className="m-orders__more" data-click-feedback="true" onClick={() => go('/pages/orders/index')}>
              查看全部 ›
            </Text>
          </View>
          <View className="m-orders__grid">
            {ENTRIES.map((e) => (
              <View
                key={e.key}
                className="m-entry"
                data-click-feedback="true" onClick={() => go('/pages/orders/index?status=' + e.key)}
              >
                <Text className="m-entry__glyph">{e.glyph}</Text>
                <Text className="m-entry__label">{e.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="m-tools">
          {user && (
            <View className="m-tool" data-click-feedback="true" onClick={() => go('/pages/bind-phone/index')}>
              <View className="m-tool__body">
                <Text className="m-tool__label">账号安全 · 手机绑定</Text>
                <Text className="m-tool__desc">
                  {user.verifiedPhone
                    ? `${maskPhone(user.verifiedPhone)} · 已验证，可换绑`
                    : '绑定后可使用短信登录和找回密码'}
                </Text>
              </View>
              <View className="m-tool__chevron" />
            </View>
          )}
          {TOOLS.map((t) => (
            <View key={t.label} className="m-tool" data-click-feedback="true" onClick={() => go(t.url)}>
              <View className="m-tool__body">
                <Text className="m-tool__label">{t.label}</Text>
                <Text className="m-tool__desc">{t.desc}</Text>
              </View>
              <View className="m-tool__chevron" />
            </View>
          ))}
        </View>

        {user && <View className="m-logout" style={{ marginBottom: 12 }} data-click-feedback="true" onClick={switchAccount}><Text>切换账号</Text></View>}
        {user && <View className="m-logout" style={{ opacity: 0.75, marginBottom: 12 }} data-click-feedback="true" onClick={() => go('/pages/account-delete/index')}><Text>注销账号</Text></View>}
        {user && <View className="m-logout" data-click-feedback="true" onClick={logout}><Text>退出登录</Text></View>}
        <Text className="m-version">数字商店示例 v1.0.0</Text>
      </View>

      <TabBar active="mine" />
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
import { useSectionLifecycle } from '../../components/TabShell/lifecycle';
