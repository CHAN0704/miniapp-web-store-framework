import { View, Text, Image } from '@tarojs/components';
import Cover from '../Cover';
import { artwork } from '../../assets/artwork';
import { categoryLineIcon } from '../../assets/line-icons';
import { navigation } from '../../utils/navigation';
import { openService } from '../../utils/open-service';
import { formatPrice } from '../../utils/format';
import './index.scss';

export interface HomeCategory { id: string; name: string; subtitle: string; icon: string; cover: string; count: number }
export interface HomeBlock {
  id: string;
  type: 'search' | 'categories' | 'products' | 'banner' | 'promo';
  title: string;
  enabled: boolean;
  subtitle?: string;
  image?: string;
  showTitle?: boolean;
  buttonText?: string;
  targetType?: string;
  targetId?: string;
  products?: { id: string; title: string; subtitle: string; cover: string; coverDisplay?: { displayMode?: 'cover' | 'contain'; focalX?: number; focalY?: number; zoom?: number }; price: number; unit: string }[];
}

const openTarget = (block: HomeBlock) => {
  if (block.targetType === 'service' && block.targetId) return openService(block.targetId);
  if (block.targetType === 'category' && block.targetId) return navigation.navigateTo({ url: `/pages/category/index?id=${block.targetId}` });
  if (block.targetType === 'search') return navigation.navigateTo({ url: '/pages/search/index' });
  if (block.targetType === 'contact') return navigation.switchSection({ url: '/pages/contact/index' });
};

export default function HomeBlocks({ blocks, categories }: { blocks: HomeBlock[]; categories: HomeCategory[] }) {
  return <View className="home-blocks">{blocks.filter(b => b.enabled).map(block => {
    if (block.type === 'categories' && !categories.length || block.type === 'products' && !block.products?.length) return null;
    return <View key={block.id} className={`home-block-section home-block-section--${block.type}`} data-home-block={block.id}>
      {block.type === 'search' ? <View className="search-wrap">
        <View className="search" data-click-feedback="true" onClick={() => navigation.navigateTo({ url: '/pages/search/index' })} hoverClass="search--hover">
          <View className="search__icon"><View className="search__circle" /><View className="search__handle" /></View>
          <Text className="search__placeholder">{block.title}</Text>
          <View className="search__go"><View className="search__arrow" /></View>
        </View>
      </View> : block.type === 'categories' ? <View className="container">
        {block.showTitle && <View className="home-section-heading">{block.image && <Image className="home-section-heading__image" src={block.image} mode="aspectFill" lazyLoad />}<View className="home-section-heading__copy"><Text className="home-section-heading__title">{block.title}</Text>{block.subtitle && <Text className="home-section-heading__sub">{block.subtitle}</Text>}</View></View>}
        <View className="cat-grid">{categories.map(c => <View key={c.id} className={`cat-card ${c.cover ? 'cat-card--custom-image' : ''}`} data-category-id={c.id} data-click-feedback="true" onClick={() => navigation.navigateTo({ url: `/pages/category/index?id=${c.id}` })} hoverClass="cat-card--hover">
          <Cover src={c.cover} icon={c.icon} className="cat-card__cover" width="100%" height="100%" radius="0" />
          <View className="cat-card__line-icon"><Image src={categoryLineIcon(c.icon)} mode="aspectFit" lazyLoad /></View>
          <View className="cat-card__fade" /><View className="cat-card__body"><Text className="cat-card__name">{c.name}</Text><Text className="cat-card__sub">{c.subtitle}</Text><View className="cat-card__arrow"><View className="cat-card__arrow-inner" /></View></View>
        </View>)}</View>
      </View> : block.type === 'products' ? <View className="container">
        <View className="home-section-heading">{block.image && <Image className="home-section-heading__image" src={block.image} mode="aspectFill" lazyLoad />}<View className="home-section-heading__copy"><Text className="home-section-heading__title">{block.title}</Text>{block.subtitle && <Text className="home-section-heading__sub">{block.subtitle}</Text>}</View></View>
        <View className="home-product-grid">{block.products!.map(product => <View key={product.id} className="home-product" data-product-id={product.id} data-click-feedback="true" onClick={() => { void openService(product.id); }}>
          <Cover src={product.cover} display={product.coverDisplay} icon="cube" width="100%" height="250px" radius="16px" />
          <View className="home-product__body"><Text className="home-product__title">{product.title}</Text>{product.subtitle && <Text className="home-product__sub">{product.subtitle}</Text>}<Text className="home-product__price">¥{formatPrice(product.price)}<Text className="home-product__unit">/{product.unit}</Text></Text></View>
        </View>)}</View>
      </View> : block.type === 'promo' ? <View className="container"><View className={`promo ${block.image ? 'promo--custom-image' : ''}`} data-click-feedback="true" onClick={() => openTarget(block)}>
        <Image className="reference-art promo__image" src={block.image || artwork.promo} mode="aspectFill" lazyLoad /><View className="promo__crystal" />
        <View className="promo__content"><Text className="promo__title">{block.title}</Text>{block.subtitle && <Text className="promo__sub">{block.subtitle}</Text>}{block.buttonText && <View className="promo__btn"><Text className="promo__btn-text">{block.buttonText}</Text><View className="promo__btn-arrow" /></View>}</View>
      </View></View> : block.type === 'banner' ? <View className="container"><View className={`home-banner ${block.image ? 'home-banner--image' : ''}`} data-click-feedback="true" onClick={() => openTarget(block)}>
        {block.image && <Image className="home-banner__image" src={block.image} mode="aspectFill" lazyLoad />}<View className="home-banner__body"><Text className="home-banner__title">{block.title}</Text>{block.subtitle && <Text className="home-banner__sub">{block.subtitle}</Text>}{block.buttonText && <Text className="home-banner__button">{block.buttonText} ›</Text>}</View>
      </View></View> : null}
    </View>;
  })}</View>;
}
