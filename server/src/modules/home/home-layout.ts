import { HomeBlockDto } from './dto/home-layout.dto';

export const HOME_LAYOUT_KEY = 'home.layout';
export interface HomeLayout { revision: string; blocks: HomeBlockDto[] }

export function defaultHomeLayout(productIds: string[]): HomeLayout {
  return { revision: 'initial', blocks: [
    { id: 'search', type: 'search', title: '搜索服务，例如：网站部署、CAD制图...', enabled: true },
    { id: 'categories', type: 'categories', title: '服务分类', showTitle: false, enabled: true },
    { id: 'featured', type: 'products', title: '精选商品', subtitle: '专业服务，按需选择', enabled: true, products: productIds.map(id => ({ id, enabled: true })) },
    { id: 'promo', type: 'promo', title: '定制你的专属服务', subtitle: '让技术为你所用，开启更多可能', buttonText: '立即咨询', enabled: true, targetType: 'contact', image: '' },
  ] };
}

export function readHomeLayout(raw: string | undefined, productIds: string[]): HomeLayout {
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (typeof data.revision === 'string' && Array.isArray(data.blocks)) return data;
    } catch { /* Older installations start with the existing homepage layout. */ }
  }
  return defaultHomeLayout(productIds);
}
