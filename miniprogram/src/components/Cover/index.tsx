import { View, Image, Text } from '@tarojs/components';
import { useEffect, useState } from 'react';
import { iconFor } from '../../utils/format';
import './index.scss';
import Taro from '@tarojs/taro';
import { artwork } from '../../assets/artwork';
import { resolveMediaUrl } from '../../utils/media';
import { coverBackgroundStyle, resolveDisplay, type ImageDisplayMeta } from '../../utils/image-display';

interface Props {
  src?: string;
  /** 无图时的图标 key，见 utils/format ICON_MAP */
  icon?: string;
  width?: string;
  height?: string;
  radius?: string;
  className?: string;
  children?: any;
  onClick?: () => void;
  /** aspectFill for product thumbs; aspectFit for icon-like art */
  mode?: 'aspectFill' | 'aspectFit' | 'scaleToFill' | 'widthFix';
  lazyLoad?: boolean;
  /** Optional storefront crop / contain params. When set, render via background so focal point works on H5 + weapp. */
  display?: ImageDisplayMeta | null;
  /** BOT-51: contain 时按原图比例撑开高度（widthFix），整张图完整显示，不再受固定高度限制。 */
  natural?: boolean;
}

/**
 * 统一封面：有图走 Image，无图/加载失败走主题化渐变占位。
 * 相对路径 /uploads/... 会补成 HTTPS 绝对地址，避免真机空白图。
 * 传入 display 时用 background-position / contain 留白，不改原图。
 */
export default function Cover({
  src,
  icon,
  width = '100%',
  height = '160px',
  radius = '16px',
  className = '',
  children,
  onClick,
  mode = 'aspectFill',
  lazyLoad = true,
  display,
  natural = false,
}: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src, icon, display]);

  const resolved = resolveMediaUrl(src);
  const fallbackArt = artwork[icon || ''] || '';
  const imageSrc = !failed ? (resolved || fallbackArt) : fallbackArt;
  const unit = (value: string) => (/^\d+(\.\d+)?px$/.test(value) ? Taro.pxTransform(parseFloat(value)) : value);
  const hasDisplay = !!display && !!resolved && !failed;
  const d = resolveDisplay(display);
  const bg = hasDisplay ? coverBackgroundStyle(resolved, d) : undefined;
  const useNatural = natural && hasDisplay && d.displayMode === 'contain';

  return (
    <View
      className={`cover ${className}${imageSrc ? '' : ' cover--empty'}${hasDisplay ? ` cover--display cover--${d.displayMode}` : ''}${useNatural ? ' cover--natural' : ''}`}
      style={{ width: unit(width), height: unit(height), borderRadius: unit(radius) }}
      onClick={onClick}
    >
      {useNatural ? (
        <Image
          className="cover__natural"
          src={resolved}
          mode="widthFix"
          lazyLoad={lazyLoad}
          onError={() => setFailed(true)}
        />
      ) : hasDisplay ? (
        <>
          {d.displayMode === 'contain' && (
            <View className="cover__blur" style={{ backgroundImage: `url("${resolved.replace(/"/g, '%22')}")` }} />
          )}
          <View className="cover__bg" style={bg} />
        </>
      ) : imageSrc ? (
        <Image
          className="cover__img"
          src={imageSrc}
          mode={mode}
          lazyLoad={lazyLoad}
          onError={() => setFailed(true)}
        />
      ) : (
        <View className="cover__ph">
          <View className="cover__glow" />
          <Text className="cover__icon">{iconFor(icon)}</Text>
        </View>
      )}
      {children}
    </View>
  );
}
