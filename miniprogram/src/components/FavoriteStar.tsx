import { useEffect, useState } from 'react';
import Taro from '@tarojs/taro';
import { View, Text } from '@tarojs/components';
import { favoritesApi } from '../services/bot47-api';
import { userStore } from '../store/user';

const isLoggedIn = () => Boolean(userStore.token);

/** Replaces the local-only toggleFavorite state on the service detail page. */
export default function FavoriteStar({ serviceId, className = '' }: { serviceId: string; className?: string }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!serviceId || !isLoggedIn()) return;
    favoritesApi.status([serviceId]).then(r => setOn(r.favorited.includes(serviceId))).catch(() => undefined);
  }, [serviceId]);
  const toggle = async () => {
    if (busy) return;
    if (!isLoggedIn()) { Taro.navigateTo({ url: '/pages/login/index' }); return; }
    setBusy(true);
    const next = !on; setOn(next);
    try { await (next ? favoritesApi.add(serviceId) : favoritesApi.remove(serviceId)); Taro.showToast({ title: next ? '已收藏' : '已取消收藏', icon: 'none' }); }
    catch { setOn(!next); Taro.showToast({ title: '操作失败，请稍后再试', icon: 'none' }); }
    finally { setBusy(false); }
  };
  return (
    <View className={`favorite-star ${on ? 'favorite-star--on' : ''} ${className}`} onClick={toggle} aria-label={on ? '取消收藏' : '收藏'}>
      <Text>{on ? '★' : '☆'}</Text><Text className="favorite-star__label">{on ? '已收藏' : '收藏'}</Text>
    </View>
  );
}
