import { navigation } from '../../utils/navigation';
import { View, Text, Image } from '@tarojs/components';
import { lineIcon, LineIconName } from '../../assets/line-icons';
import { useTheme } from '../../store/theme';
import Taro from '@tarojs/taro';
import './index.scss';
import { useContext } from 'react';
import { SectionContext } from '../TabShell/lifecycle';

export type TabKey = 'home' | 'category' | 'contact' | 'mine';

interface Props {
  active: TabKey;
}

const ITEMS: { key: TabKey; label: string; url: string }[] = [
  { key: 'home', label: '首页', url: '/pages/index/index' },
  { key: 'category', label: '服务分类', url: '/pages/category/index' },
  { key: 'contact', label: '联系客服', url: '/pages/contact/index' },
  { key: 'mine', label: '我的', url: '/pages/mine/index' },
];

export default function TabBar({ active }: Props) {
  const { theme } = useTheme();
  const embedded = useContext(SectionContext);
  const icons: Record<TabKey, LineIconName> = { home: 'home', category: 'grid', contact: 'chat', mine: 'user' };
  const go = (item: { key: TabKey; url: string }) => {
    if (item.key === active) return;
    void navigation.switchSection({ url: item.url }).catch(() => {
      Taro.showToast({ title: '暂时无法切换，请重试', icon: 'none' });
    });
  };

  if (embedded) return null;
  return (
    <View className="tabbar">
      <View className="tabbar__inner">
        {ITEMS.map((item) => (
          <View
            key={item.key}
            className={`tabbar__item ${item.key === active ? 'tabbar__item--active' : ''}`}
            data-click-feedback="true" onClick={() => go(item)}
          >
            <View className="tabbar__icon-wrap">
              <Image className="tabbar__line-icon" src={lineIcon(icons[item.key], item.key === active ? (theme === 'light' ? '#785b92' : '#cfb0eb') : (theme === 'light' ? '#92849d' : '#95869f'))} mode="aspectFit" />
            </View>
            <Text className="tabbar__label">{item.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
