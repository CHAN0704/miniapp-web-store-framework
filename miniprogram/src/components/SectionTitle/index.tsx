import { View, Text } from '@tarojs/components';
import './index.scss';

interface Props {
  title: string;
  action?: string;
  onAction?: () => void;
  compact?: boolean;
}

export default function SectionTitle({ title, action, onAction, compact }: Props) {
  return (
    <View className={`section-title ${compact ? 'section-title--compact' : ''}`}>
      <View className="section-title__left">
        <View className="section-title__bar" />
        <Text className="section-title__text">{title}</Text>
      </View>
      {action && (
        <View className="section-title__action" data-click-feedback="true" onClick={onAction}>
          <Text className="section-title__action-text">{action}</Text>
          <View className="section-title__chevron" />
        </View>
      )}
    </View>
  );
}
