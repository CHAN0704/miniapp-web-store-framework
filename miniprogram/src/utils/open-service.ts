import Taro from '@tarojs/taro';
import { get } from '../services/request';
import { navigation } from './navigation';

/** Opens mini-program service details inside the category page's stable overlay. */
export async function openService(id: string) {
  const directUrl = `/pages/detail/index?id=${encodeURIComponent(id)}`;
  if (process.env.TARO_ENV !== 'weapp') return navigation.navigateTo({ url: directUrl });

  try {
    const service = await get<any>(`/services/${encodeURIComponent(id)}`, { auth: false });
    Taro.setStorageSync('pendingServiceDetail', service);
    return await navigation.navigateTo({ url: `/pages/category/index?openServiceId=${encodeURIComponent(id)}` });
  } catch {
    Taro.removeStorageSync('pendingServiceDetail');
    return navigation.navigateTo({ url: directUrl });
  }
}
