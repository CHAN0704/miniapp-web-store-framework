import Taro from '@tarojs/taro';

export const POLICY_VERSION = '2026-12-15';
const CONSENT_KEY = 'demo_store_privacy_consent';
const ANALYTICS_KEY = 'demo_store_optional_analytics';
const listeners = new Set<() => void>();

export function hasPrivacyConsent(): boolean {
  try { return Taro.getStorageSync(CONSENT_KEY)?.version === POLICY_VERSION; }
  catch { return false; }
}
export function acceptPrivacyConsent() {
  Taro.setStorageSync(CONSENT_KEY, { version: POLICY_VERSION, acceptedAt: new Date().toISOString() });
  listeners.forEach(listener => listener());
}
export function assertPrivacyConsent() {
  if (!hasPrivacyConsent()) throw new Error('请先阅读并勾选同意用户服务协议和隐私政策');
}
export function hasAnalyticsConsent(): boolean {
  try { return Taro.getStorageSync(ANALYTICS_KEY) === POLICY_VERSION; }
  catch { return false; }
}
export function setAnalyticsConsent(enabled: boolean) {
  if (enabled) Taro.setStorageSync(ANALYTICS_KEY, POLICY_VERSION);
  else Taro.removeStorageSync(ANALYTICS_KEY);
  listeners.forEach(listener => listener());
}
export function revokePrivacyConsent() {
  Taro.removeStorageSync(CONSENT_KEY);
  setAnalyticsConsent(false);
}
export function onPrivacyChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// The platform's privacy authorization is separate from our own agreement checkbox.
export async function ensureWechatPrivacy() {
  assertPrivacyConsent();
  if (process.env.TARO_ENV !== 'weapp') return;
  if (typeof Taro.getPrivacySetting !== 'function') throw new Error('请更新微信后再使用此功能');
  try {
    const setting = await new Promise<Taro.getPrivacySetting.SuccessCallbackResult>((resolve, reject) => {
      Taro.getPrivacySetting({ success: resolve, fail: reject });
    });
    if (setting.needAuthorization) await new Promise<void>((resolve, reject) => {
      Taro.requirePrivacyAuthorize({ success: () => resolve(), fail: reject });
    });
    assertPrivacyConsent();
  } catch (error) {
    throw new Error(privacyErrorMessage(error) || '微信隐私授权检查未完成，请稍后再试');
  }
}

export function privacyErrorMessage(error: any): string {
  const msg = String(error?.errMsg || error?.message || '');
  const code = Number(error?.errno ?? error?.errCode);
  if (code === 112 || /privacy api banned|not declared|not declared in the privacy|未声明|未配置隐私/i.test(msg))
    return '此功能的微信隐私声明暂不可用，请联系商店客服';
  if (code === 103 || code === 104 || /privacy.*(deny|denied|reject|refuse|cancel)|requirePrivacyAuthorize:fail/i.test(msg))
    return '未同意微信隐私保护指引，已取消本次操作';
  if (/auth deny|auth denied|permission denied|authorize:fail|system permission|access denied/i.test(msg))
    return '未获得所需权限，可在微信或系统设置中管理';
  return /微信隐私|请更新微信|未获得所需权限|请先阅读并/.test(msg) ? msg : '';
}
