import { useEffect, useState } from 'react';
import { Button, Form, Input, Alert, Modal, Typography, Radio } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../services/api';
import { ADMIN_KEY, TOKEN_KEY } from '../services/http';

import ThemeToggle from '../theme/ThemeToggle';

export default function Login() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetPhone, setResetPhone] = useState('');
  const [resetChannel, setResetChannel] = useState<'email' | 'phone'>('email');
  const [sendBusy, setSendBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  const navigate = useNavigate();

  const onFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    setError('');
    try {
      const res = await authApi.login(values.username, values.password);
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(ADMIN_KEY, JSON.stringify(res.admin || {}));
      navigate('/dashboard', { replace: true });
    } catch (e: any) {
      setError(e?.response?.data?.message || '登录失败，请检查账号密码');
    } finally {
      setLoading(false);
    }
  };
  const resetPassword = async (values: { email: string; code: string; newPassword: string }) => {
    setResetLoading(true); setError('');
    try {
      if (resetChannel === 'phone') await authApi.resetPhonePassword(resetPhone.trim(), values.code, values.newPassword);
      else await authApi.resetPassword(resetEmail.trim(), values.code, values.newPassword);
      setResetOpen(false); setSent(false);
    } catch (e: any) { setError(e?.response?.data?.message || '密码重置失败'); } finally { setResetLoading(false); }
  };
  const sendResetCode = async () => {
    if (sendBusy || remaining) return;
    if (resetChannel === 'phone' ? !/^1[3-9]\d{9}$/.test(resetPhone.trim()) : !/^\S+@\S+\.\S+$/.test(resetEmail.trim())) { setError('请输入正确的邮箱或手机号'); return; }
    setSendBusy(true); setError('');
    try { if (resetChannel === 'phone') await authApi.sendPhoneCode(resetPhone.trim()); else await authApi.sendCode(resetEmail.trim()); setSent(true); setRemaining(60); }
    catch (e: any) { setError(e?.response?.data?.message || '发送失败，请重试'); }
    finally { setSendBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-theme-toggle"><ThemeToggle /></div>
      <div className="login-card">
        <div className="login-brand">
          <div className="login-brand__mark">智</div>
          <h2 className="login-title">数字商店示例</h2>
        </div>
        <p className="login-sub">ADMIN CONSOLE</p>

        {error && (
          <Alert type="error" message={error} showIcon style={{ marginBottom: 18 }} />
        )}

        <Form layout="vertical" onFinish={onFinish}>
          <Form.Item
            name="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
          >
            <Input size="large" prefix={<UserOutlined />} placeholder="请输入管理员账号" />
          </Form.Item>

          <Form.Item
            name="password"
            label="密码"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password size="large" prefix={<LockOutlined />} placeholder="请输入密码" />
          </Form.Item>

          <Button type="primary" htmlType="submit" size="large" block loading={loading}>
            登 录
          </Button>
          <Button type="link" block onClick={() => { setError(''); setResetOpen(true); }}>忘记密码？用邮箱或手机验证码找回</Button>
        </Form>


      </div>
      <Modal open={resetOpen} title="验证码找回密码" footer={null} onCancel={() => setResetOpen(false)}>
        {error && <Alert type="error" message={error} style={{ marginBottom: 16 }} />}
        <Form layout="vertical" onFinish={resetPassword}>
          <Radio.Group value={resetChannel} disabled={sendBusy || resetLoading} onChange={e => { setResetChannel(e.target.value); setError(''); }} style={{ marginBottom: 16 }}><Radio.Button value="email">邮箱验证码</Radio.Button><Radio.Button value="phone">手机验证码</Radio.Button></Radio.Group>
          <Form.Item label={resetChannel === 'email' ? '邮箱' : '手机号'} required><Input value={resetChannel === 'email' ? resetEmail : resetPhone} onChange={(e) => resetChannel === 'email' ? setResetEmail(e.target.value) : setResetPhone(e.target.value)} placeholder={resetChannel === 'email' ? '管理员绑定的邮箱' : '管理员已验证绑定的手机号'} /></Form.Item>
          <Form.Item name="code" label="验证码" rules={[{ required: true, pattern: /^\d{6}$/, message: '请输入 6 位数字验证码' }]}><Input.Search loading={sendBusy} enterButton={remaining ? `${remaining}秒后重发` : sent ? '重新发送' : '发送验证码'} onSearch={sendResetCode} /></Form.Item>
          <Form.Item name="newPassword" label="新密码" rules={[{ required: true, min: 8 }]}><Input.Password /></Form.Item>
          <Button type="primary" htmlType="submit" block loading={resetLoading}>重置密码</Button>
          <Typography.Text type="secondary">验证码有效期 5 分钟，发送间隔 60 秒。</Typography.Text>
        </Form>
      </Modal>
    </div>
  );
}
