import { useState } from 'react';
import Taro, { useDidShow } from '@tarojs/taro';
import { View, Text, Image } from '@tarojs/components';
import { favoritesApi, FavoriteRow } from '../../services/bot47-api';
import './index.scss';

export default function FavoritesPage() {
  const [rows, setRows] = useState<FavoriteRow[] | null>(null);
  const load = () => favoritesApi.list().then(setRows).catch(() => setRows([]));
  useDidShow(() => { load(); });
  const remove = async (r: FavoriteRow) => {
    const { confirm } = await Taro.showModal({ title: '取消收藏？', content: r.service.title, confirmText: '取消收藏', cancelText: '保留' });
    if (!confirm) return;
    setRows(list => (list || []).filter(x => x.serviceId !== r.serviceId));
    try { await favoritesApi.remove(r.serviceId); } catch { load(); Taro.showToast({ title: '操作失败', icon: 'none' }); }
  };
  if (rows === null) return <View className="fav-page"><Text className="fav-empty">加载中…</Text></View>;
  return (
    <View className="fav-page">
      {rows.length === 0 && <View className="fav-empty"><Text>还没有收藏的服务</Text><Text className="fav-empty__go" onClick={() => Taro.switchTab({ url: '/pages/index/index' })}>去逛逛</Text></View>}
      {rows.map(r => (
        <View key={r.serviceId} className="fav-item">
          <View className="fav-item__main" onClick={() => Taro.navigateTo({ url: `/pages/service/index?id=${r.serviceId}` })}>
            {(r.service.coverImage || r.service.cover || "") ? <Image className="fav-item__cover" src={(r.service.coverImage || r.service.cover || "")} mode="aspectFill" /> : <View className="fav-item__cover" />}
            <View className="fav-item__body"><Text className="fav-item__title">{r.service.title}</Text><Text className="fav-item__price">¥{(r.service.price / 100).toFixed(2)}</Text></View>
          </View>
          <Text className="fav-item__remove" onClick={() => remove(r)}>移除</Text>
        </View>
      ))}
    </View>
  );
}
