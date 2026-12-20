import { Segmented } from 'antd';
import { BulbOutlined, BulbFilled } from '@ant-design/icons';
import { useAdminTheme } from './AdminTheme';
export default function ThemeToggle() {
  const { mode, setMode } = useAdminTheme();
  return <Segmented aria-label="切换显示模式" value={mode} onChange={(value) => setMode(value as 'light' | 'dark')} options={[
    { value: 'light', label: '浅色', icon: <BulbOutlined /> },
    { value: 'dark', label: '深色', icon: <BulbFilled /> },
  ]} />;
}
