import { useEffect, useRef, useState } from 'react';
import { View, Text, Image } from '@tarojs/components';
import Taro from '@tarojs/taro';
import TabBar from '../../components/TabBar';
import { get } from '../../services/request';
import customerQr from '../../assets/customer-wechat.jpg';
import { getNavMetrics } from '../../utils/system';
import '../../pages/contact/index.scss';

export default function Contact() {
  const { statusBarHeight, navHeight } = getNavMetrics();
  const [wechat, setWechat] = useState('');
  const [preview, setPreview] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    get<{ wechat: string }>('/settings/public', { auth: false })
      .then((cfg) => { if (cfg.wechat) setWechat(cfg.wechat); })
      .catch(() => null);
    return () => clearTimeout(closeTimer.current);
  }, []);
  const closePreview = () => {
    if (closing) return;
    setClosing(true);
    closeTimer.current = setTimeout(() => { setPreview(false); setClosing(false); }, 500);
  };
  useEffect(() => {
    if (process.env.TARO_ENV !== 'h5' || !preview) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closePreview(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [preview]);
  const copyWechat = () => {
    Taro.setClipboardData({ data: wechat, success: () => Taro.showToast({ title: '客服微信已复制', icon: 'none' }) });
  };
  const qrImage = (large = false) => process.env.TARO_ENV === 'h5' ? (
    <img className={large ? 'ct-preview__image' : 'ct-qr__image'} src={customerQr} alt="客服微信二维码，长按可保存图片" />
  ) : (
    <Image className={large ? 'ct-preview__image' : 'ct-qr__image'} src={customerQr} mode="widthFix" showMenuByLongpress />
  );
  return (
    <PageTransition className="page page--with-tabbar contact">
      <View className="ct-hero" style={process.env.TARO_ENV === 'weapp' ? { paddingTop: `${statusBarHeight + navHeight + 8}px` } : undefined}>
        <View className="ct-hero__glow" /><View className="ct-hero__crystal" />
        <Text className="ct-hero__title">联系我们</Text>
        <Text className="ct-hero__sub">任何问题，随时找我们</Text>
      </View>
      <View className="container">
        <View className="ct-cards">
          <View className="ct-card" data-click-feedback="true" onClick={copyWechat}>
            <View className="ct-card__icon"><Text className="ct-card__glyph">微</Text></View>
            <View className="ct-card__body">
              <Text className="ct-card__label">客服微信</Text>
              <Text className="ct-card__value">{wechat}</Text>
            </View>
            <Text className="ct-card__action">复制</Text>
          </View>
        </View>
        <View className="ct-qr">
          <Text className="ct-qr__title">扫码添加客服微信</Text>
          <View className="ct-qr__picture" data-click-feedback="true" onClick={() => setPreview(true)}>{qrImage()}</View>
          <Text className="ct-qr__hint">点击放大 · 长按二维码保存图片</Text>
        </View>
        <View className="ct-cta" data-click-feedback="true" onClick={copyWechat}><Text className="ct-cta__text">复制客服微信，立即咨询</Text></View>
      </View>
      <TabBar active="contact" />
      {preview && (
        <View className={`ct-preview ${closing ? 'ct-preview--closing' : ''}`} data-click-feedback="true" onClick={closePreview}>
          <View className="ct-preview__content" data-click-feedback="true" onClick={(event) => event.stopPropagation()}>
            <View className="ct-preview__close" data-click-feedback="true" onClick={closePreview}><Text>关闭 ×</Text></View>
            {qrImage(true)}
            <Text className="ct-preview__hint">长按图片保存到相册</Text>
          </View>
        </View>
      )}
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
