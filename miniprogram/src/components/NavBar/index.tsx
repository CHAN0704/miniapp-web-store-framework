import { navigation } from '../../utils/navigation';
import { View, Text } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { getNavMetrics } from '../../utils/system';
import './index.scss';

interface Props {
  title?: string;
  showBack?: boolean;
  transparent?: boolean;
  /** 是否占位（固定定位时撑开内容高度），默认 true */
  placeholder?: boolean;
  onBack?: () => void;
}

export default function NavBar({
  title = '',
  showBack = false,
  transparent = false,
  placeholder = true,
  onBack,
}: Props) {
  const { statusBarHeight, navHeight, capsuleWidth } = getNavMetrics();
  const totalHeight = statusBarHeight + navHeight;

  const handleBack = () => {
    if (onBack) return onBack();
    const pages = Taro.getCurrentPages();
    if (pages.length > 1) navigation.navigateBack();
    else navigation.reLaunch({ url: '/pages/index/index' });
  };

  return (
    <>
      <View
        className={`navbar ${transparent ? 'navbar--transparent' : ''}`}
        style={{ paddingTop: `${statusBarHeight}px` }}
      >
        <View className="navbar__inner" style={{ height: `${navHeight}px`, paddingRight: `${Math.max(capsuleWidth, 24)}px` }}>
          {showBack && (
            <View className="navbar__back" data-click-feedback="true" onClick={handleBack} hoverClass="navbar__back--hover">
              <View className="navbar__arrow" />
            </View>
          )}
          <Text className="navbar__title" style={{ maxWidth: `calc(100% - ${capsuleWidth + 60}px)` }}>
            {title}
          </Text>
        </View>
      </View>
      {placeholder && <View style={{ height: `${totalHeight}px` }} />}
    </>
  );
}
