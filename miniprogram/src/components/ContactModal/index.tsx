import { useEffect, useState } from 'react';
import { View, Text, Image, Button } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { get } from '../../services/request';
import { useTheme } from '../../store/theme';
import customerQr from '../../assets/customer-wechat.jpg';
import './index.scss';

export default function ContactModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [wechat, setWechat] = useState('');
  const { theme } = useTheme();
  useEffect(() => {
    if (!open) return;
    let active = true;
    get<{ wechat?: string }>('/settings/public', { auth: false })
      .then(cfg => { if (active && cfg.wechat) setWechat(cfg.wechat); }).catch(() => undefined);
    if (process.env.TARO_ENV !== 'h5') return () => { active = false; };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', close);
    return () => { active = false; document.body.style.overflow = overflow; document.removeEventListener('keydown', close); };
  }, [open]);
  if (!open) return null;
  return <View className={`contact-modal theme-${theme}`} catchMove onClick={onClose}>
    <View className="contact-modal__card" onClick={e => e.stopPropagation()}>
      <View className="contact-modal__head"><Text className="contact-modal__title">联系商家</Text><Button className="contact-modal__close" onClick={onClose}>关闭 ×</Button></View>
      <Text className="contact-modal__subtitle">添加客服微信，咨询当前商品或订单</Text>
      <Image className="contact-modal__qr" src={customerQr} mode="aspectFit" showMenuByLongpress onClick={() => Taro.previewImage({ current: customerQr, urls: [customerQr] })} />
      <Text className="contact-modal__hint">点击放大 · 长按二维码保存</Text>
      <Text className="contact-modal__wechat">微信：{wechat}</Text>
      <Button className="contact-modal__copy" onClick={() => Taro.setClipboardData({ data: wechat })}>复制微信号</Button>
    </View>
  </View>;
}
