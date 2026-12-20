import { View, Text } from '@tarojs/components';
import './index.scss';

interface Props {
  text?: string;
  hint?: string;
  children?: any;
}

export default function Empty({ text = '这里还空着', hint, children }: Props) {
  return (
    <View className="empty">
      <View className="empty__ring">
        <View className="empty__core" />
      </View>
      <Text className="empty__text">{text}</Text>
      {hint && <Text className="empty__hint">{hint}</Text>}
      {children}
    </View>
  );
}
