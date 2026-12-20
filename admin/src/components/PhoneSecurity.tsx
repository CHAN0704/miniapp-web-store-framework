import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, message } from 'antd';
import { authApi } from '../services/api';

export default function PhoneSecurity() {
  const [bound, setBound] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => { authApi.profile().then(user => setBound(user.verifiedPhone || '')).catch(() => {}); }, []);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(v => v - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  const send = async () => {
    if (busy || remaining) return;
    if (!/^1[3-9]\d{9}$/.test(phone)) { message.error('请输入正确的手机号'); return; }
    setBusy(true);
    try { await authApi.sendPhoneCode(phone, 'BIND_PHONE'); setRemaining(60); message.success('验证码已提交发送'); }
    catch (e: any) { message.error(e?.response?.data?.message || '发送失败'); }
    finally { setBusy(false); }
  };
  const bind = async (values: { code: string }) => {
    if (busy) return;
    setBusy(true);
    try { await authApi.bindPhone(phone, values.code); setBound(phone); message.success('手机号已验证绑定'); }
    catch (e: any) { message.error(e?.response?.data?.message || '绑定失败'); }
    finally { setBusy(false); }
  };
  return <Card title="管理员账号安全" bordered={false} style={{ marginTop: 20 }}>
    {bound ? <Alert type="success" message={`已绑定 ${bound.slice(0, 3)}****${bound.slice(-4)}，可用短信找回密码。更换号码请联系客服。`} /> : <Form layout="vertical" onFinish={bind}>
      <Alert type="info" message="验证绑定手机号后，可以通过短信验证码找回管理员密码。邮箱找回继续可用。" style={{ marginBottom: 16 }} />
      <Form.Item label="手机号" required><Input value={phone} maxLength={11} onChange={e => setPhone(e.target.value)} placeholder="输入管理员手机号" /></Form.Item>
      <Form.Item name="code" label="验证码" rules={[{ required: true, pattern: /^\d{6}$/, message: '请输入 6 位验证码' }]}><Input.Search enterButton={remaining ? `${remaining}秒后重发` : '发送验证码'} onSearch={send} loading={busy} /></Form.Item>
      <Button type="primary" htmlType="submit" loading={busy}>验证并绑定</Button>
    </Form>}
  </Card>;
}
