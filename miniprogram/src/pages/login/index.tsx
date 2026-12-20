import { useEffect, useRef, useState } from 'react';
import { View, Text, Form, Input, Button, Image } from '@tarojs/components';
import Taro, { useRouter, useDidShow } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import { userStore } from '../../store/user';
import { navigation } from '../../utils/navigation';
import { safeReturnUrl } from '../../utils/auth';
import { acceptPrivacyConsent, hasPrivacyConsent, revokePrivacyConsent } from '../../utils/privacy';
import wechatLogo from '../../assets/wechat-login.png';
import './index.scss';

export default function Login() {
  const router = useRouter();
  const [agreed, setAgreed] = useState(hasPrivacyConsent);
  useDidShow(() => setAgreed(hasPrivacyConsent()));
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [method, setMethod] = useState<'account' | 'email' | 'phone'>('account');
  const [registerMethod, setRegisterMethod] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [providers, setProviders] = useState<any>(null);
  const callbackStarted = useRef(false);
  useEffect(() => {
    userStore.providers().then(setProviders).catch(() => {});
    if (callbackStarted.current) return;
    callbackStarted.current = true;
    if (process.env.TARO_ENV === 'h5' && window.location.search.includes('wechat_login=1')) {
      setLoading(true);
      userStore.finishWechat().then(url => { if (url) return navigation.reLaunch({ url: safeReturnUrl(url) }); })
        .catch(error => setError(error.message)).finally(() => setLoading(false));
    }
  }, []);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [reset, setReset] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  const [username, setUsername] = useState('');
  const normalizedAccount = username.trim();
  const accountIsEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedAccount);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [resume, setResume] = useState(() => userStore.hasStoredSession && !hasPrivacyConsent());
  const resumeAccount = async () => {
    if (loading || !checkConsent()) return;
    setLoading(true);
    try {
      await userStore.restore();
      if (!userStore.token) { setResume(false); setError('登录已过期，请用原账号登录'); return; }
      await navigation.reLaunch({ url: safeReturnUrl(router.params?.returnUrl) });
    } finally { setLoading(false); }
  };
  const checkConsent = () => {
    if (!agreed) { setError('请先阅读并勾选同意《用户服务协议》和《隐私政策》'); void Taro.pageScrollTo({ selector: '.login-consent', duration: 200 }).catch(() => {}); return false; }
    acceptPrivacyConsent();
    return true;
  };
  const openLegal = (type: 'terms' | 'privacy') => navigation.navigateTo({ url: `/pages/legal/index?type=${type}` });
  const submit = async () => {
    if (submitting.current) return;
    if (!checkConsent()) return;
    setError('');
    if (reset) {
      if (method === 'phone' ? !/^1[3-9]\d{9}$/.test(phone.trim()) : !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('请输入已绑定的邮箱或手机号');
      if (!/^\d{6}$/.test(code)) return setError('请输入 6 位验证码');
      if (password.length < 8) return setError('新密码至少 8 位');
      if (password !== confirm) return setError('两次输入的密码不一致');
      submitting.current = true; setLoading(true);
      try {
        if (method === 'phone') await userStore.resetPhonePassword(phone.trim(), code, password);
        else await userStore.resetEmailPassword(email.trim(), code, password);
        setReset(false); setPassword(''); setConfirm(''); setCode('');
        setError('密码已重置，请登录');
      } catch (error: any) { setError(error.message || '重置失败，请稍后重试'); }
      finally { submitting.current = false; setLoading(false); }
      return;
    }
    if (mode === 'register') {
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(normalizedAccount)) return setError('用户名需为 3–24 位字母、数字或下划线');
      if (registerMethod === 'phone' ? !/^1[3-9]\d{9}$/.test(phone.trim()) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError(registerMethod === 'phone' ? '请输入正确的注册手机号' : '请输入正确的注册邮箱');
      if (password.length < 8) return setError('密码至少需要 8 个字符');
      if (password !== confirm) return setError('两次输入的密码不一致');
      if (!/^\d{6}$/.test(code)) return setError(registerMethod === 'phone' ? '请获取并填写 6 位短信验证码' : '请获取并填写 6 位邮箱验证码');
      submitting.current = true; setLoading(true);
      try {
        if (registerMethod === 'phone') await userStore.phoneAuthenticate('register', phone.trim(), code, password, normalizedAccount);
        else await userStore.register(normalizedAccount, email.trim().toLowerCase(), password, code);
        await navigation.whenIdle();
        await navigation.reLaunch({ url: safeReturnUrl(router.params?.returnUrl) });
      } catch (error: any) { setError(error.message || '注册失败，请稍后重试'); }
      finally { submitting.current = false; setLoading(false); }
      return;
    }
    if (method !== 'account') {
      if (method === 'phone' ? !/^1[3-9]\d{9}$/.test(phone.trim()) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('请输入正确的邮箱或手机号');
      if (!/^\d{6}$/.test(code)) return setError('请输入 6 位验证码');
      submitting.current = true; setLoading(true);
      try { if (method === 'phone') await userStore.phoneAuthenticate('login', phone.trim(), code); else await userStore.emailAuthenticate('login', email.trim(), code); await navigation.reLaunch({ url: safeReturnUrl(router.params?.returnUrl) }); }
      catch (error: any) { setError(error.message || '登录失败，请稍后重试'); }
      finally { submitting.current = false; setLoading(false); }
      return;
    }
    const account = normalizedAccount;
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(account) && !accountIsEmail) return setError('请输入正确的账号或邮箱');
    if (!password) return setError('请输入密码');
    submitting.current = true;
    setLoading(true);
    try {
      await userStore.authenticate(mode, account, password);
      let returnUrl = router.params?.returnUrl;
      if (returnUrl && !returnUrl.startsWith('/')) {
        try { returnUrl = decodeURIComponent(returnUrl); } catch { returnUrl = ''; }
      }
      await navigation.whenIdle();
      await navigation.reLaunch({ url: safeReturnUrl(returnUrl) });
    } catch (error: any) {
      setError(error.message || '登录失败，请稍后重试');
    } finally { submitting.current = false; setLoading(false); }
  };
  const sendEmailCode = async () => {
    if (sending || cooldown > 0) return;
    if (!checkConsent()) return;
    if (mode === 'register' && !reset) {
      if (registerMethod === 'phone' ? !/^1[3-9]\d{9}$/.test(phone.trim()) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError(registerMethod === 'phone' ? '请先填写正确的注册手机号' : '请先填写正确的注册邮箱');
      setSending(true);
      try { setError(''); if (registerMethod === 'phone') await userStore.sendPhoneCode(phone.trim(), 'REGISTER'); else await userStore.sendEmailCode(email.trim().toLowerCase(), 'REGISTER'); setSent(true); setCooldown(60); setError(registerMethod === 'phone' ? '验证码已提交发送，请留意短信' : '验证码已发送，请查收邮箱（含垃圾邮件箱）'); }
      catch (error: any) { setError(error.message || '验证码发送失败'); }
      finally { setSending(false); }
      return;
    }
    if (method === 'phone' ? !/^1[3-9]\d{9}$/.test(phone.trim()) : !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('请输入正确的邮箱或手机号');
    setSending(true);
    try { setError(''); await (method === 'phone' ? userStore.sendPhoneCode(phone.trim(), reset ? 'RESET_PASSWORD' : mode === 'register' ? 'REGISTER' : 'LOGIN') : userStore.sendEmailCode(email.trim(), reset ? 'RESET_PASSWORD' : mode === 'register' ? 'REGISTER' : 'LOGIN')); setSent(true); setCooldown(60); setError(method === 'phone' ? '验证码已提交发送，请留意短信' : '验证码已发送，请查收邮箱'); }
    catch (error: any) { setError(error.message || '验证码发送失败'); }
    finally { setSending(false); }
  };
  const switchMode = (value: 'login' | 'register') => {
    if (loading || value === mode) return;
    setMode(value); if (value === 'register') setMethod('account'); setReset(false); setCode(''); setSent(false); setCooldown(0); setPassword(''); setConfirm(''); setError(''); setShowPassword(false);
  };
  const wxLogin = async () => {
    if (loading) return;
    if (!checkConsent()) return;
    setLoading(true); setError('');
    try {
      if (process.env.TARO_ENV === 'h5') {
        const insideWechat = /MicroMessenger/i.test(navigator.userAgent);
        await userStore.startWechat(insideWechat ? 'official' : 'web', safeReturnUrl(router.params?.returnUrl));
        return;
      }
      const user = await userStore.login(true);
      if (!user) throw new Error('微信登录暂不可用，可使用账号密码登录');
      await navigation.whenIdle();
      await navigation.reLaunch({ url: safeReturnUrl(router.params?.returnUrl) });
    } catch (error: any) { setError(error.message); }
    finally { setLoading(false); }
  };
  const insideWechat = process.env.TARO_ENV === 'h5' && /MicroMessenger/i.test(navigator.userAgent);
  const wechatAvailable = process.env.TARO_ENV === 'weapp' ? providers?.wechat?.mini
    : insideWechat ? providers?.wechat?.official : providers?.wechat?.web;
  return (
    <PageTransition className="page customer-login">
      <NavBar title="账号中心" showBack transparent />
      <View className="login-aura login-aura--one" /><View className="login-aura login-aura--two" />
      <View className="login-intro">
        <View className="login-emblem"><Text>✦</Text></View>
        <Text className="login-eyebrow">DIGITAL STORE DEMO</Text>
        <Text className="login-heading">{reset ? '找回你的账号' : mode === 'login' ? '欢迎回来' : '开启你的数字生活'}</Text>
        <Text className="login-description">登录数字商店，随时查看订单与交付</Text>
      </View>
      <View className="login-panel">
        {resume && <View className="login-update">
          <Text>隐私政策已更新，补充了图片权限和 AI 服务商说明。请阅读并勾选下方协议，即可继续使用原账号。</Text>
          <Button className="login-submit login-resume" disabled={loading} onClick={resumeAccount}>继续使用原账号</Button>
        </View>}
        <View className="login-tabs">
          <View className={`login-tab ${mode === 'login' ? 'login-tab--active' : ''}`} data-click-feedback="true" onClick={() => switchMode('login')}><Text>账号登录</Text></View>
          <View className={`login-tab ${mode === 'register' ? 'login-tab--active' : ''}`} data-click-feedback="true" onClick={() => switchMode('register')}><Text>注册账号</Text></View>
        </View>
        {mode === 'login' && <View className="login-methods">{([{ key: 'account', label: '账号密码' }, { key: 'email', label: '邮箱验证码' }, { key: 'phone', label: '手机验证码' }] as const).filter(item => item.key !== 'phone' || providers?.sms).map(item => <Text key={item.key} className={method === item.key ? 'login-method--active' : ''} onClick={() => { if (loading) return; setMethod(item.key); if (item.key === 'account') setReset(false); setCode(''); setError(''); }}>{item.label}</Text>)}</View>}
        {mode === 'register' && <View className="login-methods login-register-methods">{([{ key: 'email', label: '邮箱注册' }, { key: 'phone', label: '手机号注册' }] as const).filter(item => item.key !== 'phone' || providers?.sms).map(item => <Text key={item.key} className={registerMethod === item.key ? 'login-method--active' : ''} onClick={() => { if (loading || sending || registerMethod === item.key) return; setRegisterMethod(item.key); setCode(''); setSent(false); setError(''); }}>{item.label}</Text>)}</View>}
        <Form onSubmit={submit}>
          <View className="login-fields" key={mode}>
            {mode === 'register' ? <>
              <View className="login-field"><Text className="login-field__label">用户名</Text><Input className="login-input" name="username" nativeProps={{ autoComplete: 'username', autoCapitalize: 'none', spellCheck: false }} placeholder="3–24 位字母、数字或下划线" value={username} maxlength={24} onInput={(event) => setUsername(event.detail.value)} /></View>
              {registerMethod === 'phone' ? <View className="login-field"><Text className="login-field__label">注册手机号（必填）</Text><Input className="login-input" name="phone" type="number" nativeProps={{ autoComplete: 'tel', inputMode: 'tel' }} placeholder="填写手机号，用于验证和找回密码" value={phone} maxlength={11} onInput={event => { setPhone(event.detail.value.replace(/\D/g, '').slice(0, 11)); setCode(''); setSent(false); }} /></View> : <View className="login-field"><Text className="login-field__label">注册邮箱（必填）</Text><Input className="login-input" name="email" nativeProps={{ autoComplete: 'email', inputMode: 'email', autoCapitalize: 'none', spellCheck: false }} placeholder="填写真实邮箱，用于验证和找回密码" value={email} maxlength={120} onInput={(event) => { setEmail(event.detail.value); setCode(''); setSent(false); }} /></View>}
            </> : method === 'account' ? <View className="login-field">
              <Text className="login-field__label">用户名 / 邮箱</Text>
              <Input className="login-input" name="username" nativeProps={{ autoComplete: 'username', autoCapitalize: 'none', spellCheck: false }} placeholder="输入用户名或邮箱" value={username} maxlength={120} onInput={(event) => setUsername(event.detail.value)} />
            </View> : <View className="login-field"><Text className="login-field__label">{method === 'phone' ? '手机号' : '邮箱'}</Text><Input className="login-input" placeholder={method === 'phone' ? '输入手机号' : '输入邮箱地址'} value={method === 'phone' ? phone : email} maxlength={method === 'phone' ? 11 : 120} onInput={(event) => method === 'phone' ? setPhone(event.detail.value) : setEmail(event.detail.value)} /><View className="login-code-row"><Input className="login-input" placeholder="6 位验证码" value={code} maxlength={6} onInput={(event) => setCode(event.detail.value)} /><Button className="login-code-btn" onClick={sendEmailCode} disabled={cooldown > 0 || sending}>{sending ? '发送中' : cooldown > 0 ? `${cooldown}秒后重发` : sent ? '重新发送' : '获取验证码'}</Button></View></View>}
            {(method === 'account' || mode === 'register' || reset) && <View className="login-field">
              <Text className="login-field__label">密码</Text>
              <View className="login-password">
                <Input className="login-input" name="password" nativeProps={{ autoComplete: mode === "register" ? "new-password" : "current-password" }} placeholder={mode === 'register' ? '设置密码，至少 8 位' : '输入密码'} password={!showPassword} value={password} maxlength={64} onInput={(event) => setPassword(event.detail.value)} onConfirm={mode === 'login' ? submit : undefined} />
                <View className="login-password__toggle" data-click-feedback="true" onClick={() => setShowPassword(!showPassword)}><Text>{showPassword ? '隐藏' : '显示'}</Text></View>
              </View>
            </View>}
            {(mode === 'register' || reset) && <View className="login-field">
              <Text className="login-field__label">确认密码</Text>
              <Input className="login-input" name="confirmPassword" nativeProps={{ autoComplete: "new-password" }} placeholder="再次输入密码" password={!showPassword} value={confirm} maxlength={64} onInput={(event) => setConfirm(event.detail.value)} onConfirm={submit} />
            </View>}
            {mode === 'register' && <View className="login-field login-registration-code"><Text className="login-field__label">{registerMethod === 'phone' ? '短信验证码' : '邮箱验证码'}</Text><View className="login-code-row"><Input className="login-input" name={registerMethod === 'phone' ? 'phoneCode' : 'emailCode'} type="number" placeholder={registerMethod === 'phone' ? '短信收到的 6 位验证码' : '邮箱收到的 6 位验证码'} value={code} maxlength={6} onInput={(event) => setCode(event.detail.value)} /><Button className="login-code-btn" onClick={sendEmailCode} disabled={cooldown > 0 || sending}>{sending ? '发送中' : cooldown > 0 ? `${cooldown}秒后重发` : sent ? '重新发送' : '获取验证码'}</Button></View><Text className="login-field__hint">{registerMethod === 'phone' ? '验证手机号即可注册，无需填写邮箱；手机号可用于登录和找回密码' : '验证邮箱即可注册，无需填写手机号；邮箱可用于登录和找回密码'}</Text></View>}
            {mode === 'login' && method === 'phone' && !reset && <Text className="login-field__hint">未注册的手机号验证成功后会创建账号。</Text>}
          </View>
          {error && <View className="login-error"><Text>{error}</Text></View>}
          <View className="login-consent">
            <View className={`login-consent__check ${agreed ? 'login-consent__check--on' : ''}`} role="checkbox" ariaChecked={agreed} ariaLabel="同意用户服务协议和隐私政策" onClick={() => { const next = !agreed; setAgreed(next); if (next) acceptPrivacyConsent(); else revokePrivacyConsent(); setError(''); }}><Text>{agreed ? '✓' : ''}</Text></View>
            <View className="login-consent__text"><Text onClick={() => { const next = !agreed; setAgreed(next); if (next) acceptPrivacyConsent(); else revokePrivacyConsent(); }}>我已阅读并同意</Text><Text className="login-consent__link" onClick={() => openLegal('terms')}>《用户服务协议》</Text><Text>和</Text><Text className="login-consent__link" onClick={() => openLegal('privacy')}>《隐私政策》</Text><Text className="login-consent__hint">用于账号验证、登录及订单服务；注册可选邮箱或手机号。不同意仍可浏览商品。</Text></View>
          </View>
          <Button className="login-submit" onClick={submit} loading={loading} disabled={loading} data-click-feedback="true">{loading ? '正在处理…' : reset ? '重置密码' : mode === 'login' ? '登 录' : '注册并登录'}</Button>
        </Form>
        <View className="login-help">
          <Text>{mode === 'login' ? '忘记密码或遇到问题？' : '注册即拥有专属账号，订单随时可查'}</Text>
          <Text className="login-help__link" onClick={() => { if (loading) return; setReset(!reset); if (method === 'account') setMethod('email'); setMode('login'); setPassword(''); setConfirm(''); setCode(''); setError(''); }}>{reset ? '返回登录' : '验证码找回密码'}</Text>
          <Text className="login-help__link" data-click-feedback="true" onClick={() => navigation.navigateTo({ url: '/pages/contact/index' })}>联系客服 ↗</Text>
          
        </View>
        {mode === 'login' && !reset && wechatAvailable && <Button className="login-wechat" onClick={wxLogin} disabled={loading}><Image className="login-wechat__icon" src={wechatLogo} mode="aspectFit" /><Text>{process.env.TARO_ENV === 'h5' && !insideWechat ? '微信扫码登录' : '微信快捷登录'}</Text></Button>}
      </View>
      <View className="login-browse" onClick={() => navigation.reLaunch({ url: '/pages/index/index' })}><Text>暂不登录，先逛逛 ›</Text></View>
      <View className="login-footer"><View className="login-footer__line" /><Text>你的每一份热爱，都值得认真对待</Text><View className="login-footer__line" /></View>
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
