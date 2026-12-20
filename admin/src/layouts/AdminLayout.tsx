import { useEffect, useState } from 'react';
import { Layout, Menu, Avatar, Dropdown, Badge, Space, Typography } from 'antd';
import {
  DashboardOutlined,
  LayoutOutlined,
  AppstoreOutlined,
  ShoppingOutlined,
  InboxOutlined,
  TagsOutlined,
  TeamOutlined,
  SettingOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { orderApi } from '../services/api';
import { ADMIN_KEY, TOKEN_KEY } from '../services/http';

import ThemeToggle from '../theme/ThemeToggle';
import { useAdminTheme } from '../theme/AdminTheme';

const { Sider, Header, Content } = Layout;

const MENU = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: '数据看板' },
  { key: '/home', icon: <LayoutOutlined />, label: '首页装修' },
  { key: '/services', icon: <AppstoreOutlined />, label: '商品管理' },
  { key: '/reports', icon: <SettingOutlined />, label: 'AI 报告与安全' },
  { key: '/categories', icon: <TagsOutlined />, label: '分类管理' },
  { key: '/orders', icon: <ShoppingOutlined />, label: '订单管理' },
  { key: '/deliveries', icon: <InboxOutlined />, label: '交付管理' },
  { key: '/users', icon: <TeamOutlined />, label: '用户管理' },
  { key: '/settings', icon: <SettingOutlined />, label: '系统设置' },
];

export default function AdminLayout() {
  const { mode } = useAdminTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [pending, setPending] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  const admin = (() => {
    try {
      return JSON.parse(localStorage.getItem(ADMIN_KEY) || '{}');
    } catch {
      return {};
    }
  })();

  useEffect(() => {
    orderApi
      .pending()
      .then((list) => setPending(list?.length || 0))
      .catch(() => null);
  }, [location.pathname]);

  const logout = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ADMIN_KEY);
    navigate('/login', { replace: true });
  };

  const items = MENU.map((m) => ({
    ...m,
    label:
      m.key === '/deliveries' && pending > 0 ? (
        <Space>
          {m.label}
          <Badge count={pending} size="small" />
        </Space>
      ) : (
        m.label
      ),
  }));

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        breakpoint="lg"
        collapsedWidth={0}
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        trigger={null}
        width={216}
        style={{ borderRight: '1px solid var(--border-color)' }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '0 18px',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              background: 'linear-gradient(135deg,#c4b5fd,#8b5cf6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#1e1038',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            智
          </div>
          {!collapsed && (
            <div style={{ lineHeight: 1.25 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>数字商店</div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: 1 }}>ADMIN</div>
            </div>
          )}
        </div>

        <Menu
          theme={mode}
          mode="inline"
          selectedKeys={[location.pathname]}
          items={items}
          onClick={({ key }) => navigate(key)}
          style={{ background: 'transparent', marginTop: 8 }}
        />
      </Sider>

      <Layout style={{ minWidth: 0 }}>
        <Header
          className="admin-header"
          style={{
            height: 64,
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <Space size={16}>
            <span
              onClick={() => setCollapsed(!collapsed)}
              style={{ cursor: 'pointer', fontSize: 18, color: 'var(--text-secondary)' }}
            >
              {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            </span>
            <Typography.Text className="admin-header-path" style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              管理后台 / {MENU.find((m) => m.key === location.pathname)?.label || ''}
            </Typography.Text>
          </Space>

          <Space size={20}>
          <ThemeToggle />
          <Dropdown
            menu={{
              items: [{ key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout }],
            }}
          >
            <Space style={{ cursor: 'pointer' }}>
              <Avatar size={30} style={{ background: 'linear-gradient(135deg,#c4b5fd,#8b5cf6)', color: '#1e1038' }}>
                {(admin.nickname || 'A').slice(0, 1)}
              </Avatar>
              <span className="admin-account-name" style={{ fontSize: 13, color: 'var(--text-primary)' }}>{admin.nickname || '管理员'}</span>
            </Space>
          </Dropdown>
          </Space>
        </Header>

        <Content className="admin-content" style={{ padding: 24, overflow: 'auto' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
