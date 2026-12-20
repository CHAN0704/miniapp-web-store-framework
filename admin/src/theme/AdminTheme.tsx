import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { ConfigProvider, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
type Mode = 'light' | 'dark';
const Context = createContext<{ mode: Mode; setMode: (mode: Mode) => void }>({ mode: 'dark', setMode: () => {} });
export const useAdminTheme = () => useContext(Context);
export default function AdminTheme({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(() => { try { return localStorage.getItem('demo_store-admin-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } });
  const dark = mode === 'dark';
  useLayoutEffect(() => { document.documentElement.dataset.theme = mode; try { localStorage.setItem('demo_store-admin-theme', mode); } catch { /* Storage may be unavailable. */ } }, [mode]);
  return <Context.Provider value={{ mode, setMode }}><ConfigProvider locale={zhCN} theme={{
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: { colorPrimary: '#8B5CF6', colorInfo: '#8B5CF6', colorBgBase: dark ? '#0C0817' : '#F6F5FA', colorBgContainer: dark ? '#140D24' : '#FFFFFF', colorBgElevated: dark ? '#1A1130' : '#FFFFFF', colorBorder: dark ? 'rgba(167,139,250,0.22)' : '#DDD7EB', colorBorderSecondary: dark ? 'rgba(167,139,250,0.12)' : '#EAE6F2', borderRadius: 8, fontFamily: 'system-ui, PingFang SC, Microsoft YaHei, sans-serif' },
    components: {
      Layout: { siderBg: dark ? '#0A0613' : '#FFFFFF', headerBg: dark ? '#0E0919' : '#FFFFFF', bodyBg: dark ? '#0C0817' : '#F6F5FA' },
      Menu: { darkItemBg: 'transparent', darkItemSelectedBg: 'rgba(139,92,246,0.22)', darkItemSelectedColor: '#C4B5FD', itemSelectedBg: '#EDE7FE', itemSelectedColor: '#6D28D9' },
      Table: { headerBg: dark ? '#1A1130' : '#F4F1FB' },
    },
  }}>{children}</ConfigProvider></Context.Provider>;
}
