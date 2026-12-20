import { PropsWithChildren, useContext } from 'react';
import { View, PageMeta } from '@tarojs/components';
import { useTheme } from '../../store/theme';
import { SectionContext } from '../TabShell/lifecycle';

// Keep the shared page shell for theme classes only. Page changes should render
// immediately without a loading veil or fade animation.
export default function PageTransition({ className, children, onClick }: PropsWithChildren<{ className: string; onClick?: () => void }>) {
  const { theme } = useTheme();
  const section = useContext(SectionContext);
  return <>
    {process.env.TARO_ENV === 'weapp' && !section && <PageMeta pageStyle={`background-color:${theme === 'light' ? '#faf9fc' : '#100d18'};`} />}
    <View className={`${className} theme-${theme}`} onClick={onClick}>{children}</View>
  </>;
}
