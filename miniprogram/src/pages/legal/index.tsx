import { useState } from 'react';
import Taro, { useRouter, useDidShow } from '@tarojs/taro';
import { View, Text, Button, Switch } from '@tarojs/components';
import NavBar from '../../components/NavBar';
import { useTheme } from '../../store/theme';
import { userStore } from '../../store/user';
import { hasPrivacyConsent, hasAnalyticsConsent, setAnalyticsConsent, revokePrivacyConsent, POLICY_VERSION } from '../../utils/privacy';
import { navigation } from '../../utils/navigation';
import { privacySections, termsSections } from './content';
import './index.scss';

export default function LegalPage() {
  const router = useRouter();
  const privacy = router.params.type !== 'terms';
  const { theme } = useTheme();
  const [analytics, setAnalytics] = useState(hasAnalyticsConsent);
  const [accepted, setAccepted] = useState(() => hasPrivacyConsent() || userStore.hasStoredSession);
  useDidShow(() => { setAnalytics(hasAnalyticsConsent()); setAccepted(hasPrivacyConsent() || userStore.hasStoredSession); });
  const withdraw = async () => {
    const result = await Taro.showModal({ title: '撤回同意', content: '撤回后退出登录并关闭可选统计，仍可浏览商品。此操作不会注销账号或取消订单。', confirmText: '撤回同意' });
    if (!result.confirm) return;
    revokePrivacyConsent(); userStore.clear(); setAccepted(false); setAnalytics(false);
    await Taro.showToast({ title: '已撤回同意并退出登录', icon: 'none' });
  };
  const platformGuide = async () => {
    try { await new Promise<void>((resolve, reject) => { Taro.openPrivacyContract({ success: () => resolve(), fail: reject }); }); }
    catch { await Taro.showModal({ title: '微信隐私保护指引', content: '暂时无法打开平台指引，请在微信小程序设置中查看隐私信息，或联系客服。', showCancel: false }); }
  };
  return <View className={`page legal-page theme-${theme}`}>
    <NavBar title={privacy ? '隐私政策' : '用户服务协议'} showBack />
    <View className="legal-body">
      <Text className="legal-eyebrow">DIGITAL STORE DEMO · {privacy ? POLICY_VERSION : '2026-12-09'}</Text>
      <Text className="legal-title">{privacy ? '隐私政策' : '用户服务协议'}</Text>
      <Text className="legal-intro">{privacy ? '浏览商品无需注册。添加图片、保存到相册和使用 AI 报告时，按需申请授权。' : '请在使用服务前仔细阅读。你可以随时从“我的”再次查看。'}</Text>
      {privacy && <View className="legal-settings">
        <Text className="legal-section__title">隐私设置</Text>
        {process.env.TARO_ENV === 'h5' && <View className="legal-setting"><View><Text>可选访问统计</Text><Text className="legal-small">默认关闭，拒绝不影响使用</Text></View><Switch checked={analytics} color="#ab83ce" onChange={event => { const value = event.detail.value; setAnalyticsConsent(value); setAnalytics(value); }} /></View>}
        {process.env.TARO_ENV === 'weapp' && <Button className="legal-button" onClick={platformGuide}>查看微信隐私保护指引</Button>}
        {process.env.TARO_ENV === 'weapp' && <Text className="legal-small">微信权限请在小程序右上角“…” → 设置中管理。撤回商店同意不会同时撤回微信授权。</Text>}
        <Button className="legal-button" onClick={() => navigation.navigateTo({ url: '/pages/contact/index' })}>隐私咨询与删除申请 · 联系客服</Button>
        {accepted && <Button className="legal-button" onClick={withdraw}>撤回同意并退出登录</Button>}
        {userStore.token && <Button className="legal-button" onClick={() => navigation.navigateTo({ url: '/pages/account-delete/index' })}>申请注销账号</Button>}
      </View>}
      {(privacy ? privacySections : termsSections).map(section => <View className="legal-section" key={section.title}><Text className="legal-section__title">{section.title}</Text><Text className="legal-section__text" selectable>{section.text}</Text></View>)}
      <Button className="legal-button" onClick={() => Taro.getCurrentPages().length > 1 ? navigation.navigateBack() : navigation.reLaunch({ url: '/pages/index/index' })}>已阅读，返回</Button>
    </View>
  </View>;
}
