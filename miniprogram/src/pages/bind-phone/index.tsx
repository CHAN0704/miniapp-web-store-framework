import { useEffect, useState } from 'react';
import { View, Text, Input } from '@tarojs/components';
import Taro from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import PageTransition from '../../components/PageTransition';
import { userStore, UserInfo } from '../../store/user';
import { openLogin } from '../../utils/auth';
import { navigation } from '../../utils/navigation';
import './index.scss';

function maskPhone(phone: string) {
  if (!phone || phone.length < 7) return phone || '';
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

export default function BindPhonePage() {
  const [user, setUser] = useState<UserInfo | null>(userStore.user);
  const [mode, setMode] = useState<'view' | 'bind'>(userStore.user?.verifiedPhone ? 'view' : 'bind');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => userStore.subscribe(setUser), []);
  useEffect(() => {
    if (!userStore.token) { void openLogin('/pages/bind-phone/index'); return; }
    void userStore.restore().then(() => {
      setUser(userStore.user);
      setMode(userStore.user?.verifiedPhone ? 'view' : 'bind');
    });
  }, []);
  useEffect(() => {
    if (!remaining) return;
    const t = setTimeout(() => setRemaining(v => v - 1), 1000);
    return () => clearTimeout(t);
  }, [remaining]);

  const sendCode = async () => {
    if (busy || remaining) return;
    if (!/^1[3-9]\d{9}$/.test(phone)) { setNotice('请输入正确的手机号'); return; }
    setBusy(true); setNotice('');
    try {
      await userStore.sendPhoneCode(phone, 'BIND_PHONE');
      setRemaining(60);
      setNotice('验证码已提交发送，请留意短信');
    } catch (e: any) {
      setNotice(e?.message || '发送失败，请稍后重试');
    } finally { setBusy(false); }
  };

  const bind = async () => {
    if (busy) return;
    if (!/^1[3-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(code)) {
      setNotice('请输入手机号和 6 位验证码');
      return;
    }
    setBusy(true); setNotice('');
    try {
      await userStore.bindPhone(phone, code);
      setCode(''); setPhone('');
      Taro.showToast({ title: mode === 'view' ? '换绑成功' : '手机号已绑定', icon: 'success' });
      setMode('view');
      setUser(userStore.user);
    } catch (e: any) {
      setNotice(e?.message || '绑定失败');
    } finally { setBusy(false); }
  };

  const bound = user?.verifiedPhone || '';

  return (
    <PageTransition className="page bind-phone">
      <NavBar title={bound && mode === 'view' ? '账号安全' : (bound ? '换绑手机号' : '绑定手机号')} showBack />
      <View className="bp-wrap">
        {mode === 'view' && bound ? (
          <View className="bp-card">
            <Text className="bp-card__label">已绑定手机号</Text>
            <Text className="bp-card__phone">{maskPhone(bound)}</Text>
            <Text className="bp-card__hint">绑定后可使用短信登录和找回密码</Text>
            <View className="bp-btn bp-btn--ghost" data-click-feedback="true" onClick={() => { setMode('bind'); setNotice(''); setPhone(''); setCode(''); }}>
              <Text className="bp-btn__text">换绑手机号</Text>
            </View>
          </View>
        ) : (
          <View className="bp-card">
            <Text className="bp-card__title">{bound ? '换绑手机号' : '绑定手机号'}</Text>
            <Text className="bp-card__hint">{bound ? '验证新号码后原号码将解绑' : '绑定后可使用短信登录和找回密码'}</Text>
            <Input
              className="bp-input"
              type="number"
              maxlength={11}
              placeholder="请输入手机号"
              value={phone}
              onInput={(e) => setPhone(String(e.detail.value || '').replace(/\D/g, '').slice(0, 11))}
            />
            <View className="bp-code-row">
              <Input
                className="bp-input bp-input--code"
                type="number"
                maxlength={6}
                placeholder="6 位验证码"
                value={code}
                onInput={(e) => setCode(String(e.detail.value || '').replace(/\D/g, '').slice(0, 6))}
              />
              <View
                className={`bp-code-btn${busy || remaining > 0 ? ' bp-code-btn--disabled' : ''}`}
                data-click-feedback="true"
                onClick={sendCode}
              >
                <Text className="bp-code-btn__text">{remaining > 0 ? `${remaining}s` : '获取验证码'}</Text>
              </View>
            </View>
            {!!notice && <Text className="bp-notice">{notice}</Text>}
            <View className={`bp-btn${busy ? ' bp-btn--disabled' : ''}`} data-click-feedback="true" onClick={bind}>
              <Text className="bp-btn__text">{busy ? '提交中…' : '验证并绑定'}</Text>
            </View>
            {bound && (
              <View className="bp-link" data-click-feedback="true" onClick={() => setMode('view')}>
                <Text>返回</Text>
              </View>
            )}
          </View>
        )}
        <View className="bp-link" data-click-feedback="true" onClick={() => navigation.navigateBack()}>
          <Text>返回「我的」</Text>
        </View>
      </View>
    </PageTransition>
  );
}
