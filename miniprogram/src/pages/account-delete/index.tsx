import { useState } from 'react';
import Taro from '@tarojs/taro';
import { View, Text, Input, Button } from '@tarojs/components';
import { deleteAccount } from '../../services/bot47-api';
import { userStore } from '../../store/user';
import { revokePrivacyConsent } from '../../utils/privacy';
import './index.scss';

const PHRASE = '确认注销';

export default function AccountDeletePage() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (text.trim() !== PHRASE) { Taro.showToast({ title: `请输入“${PHRASE}”`, icon: 'none' }); return; }
    const { confirm } = await Taro.showModal({ title: '最后确认', content: '注销后无法恢复，当前账号会立即退出登录。', confirmText: '注销账号', cancelText: '取消', confirmColor: '#E5484D' });
    if (!confirm) return;
    setBusy(true);
    try {
      await deleteAccount(PHRASE);
      revokePrivacyConsent();
      userStore.clear();
      await Taro.showToast({ title: '账号已注销', icon: 'none' });
      setTimeout(() => Taro.reLaunch({ url: '/pages/index/index' }), 800);
    } catch (e: any) { Taro.showToast({ title: e?.message || '注销失败，请稍后再试', icon: 'none' }); }
    finally { setBusy(false); }
  };
  return (
    <View className='acct-del'>
      <Text className='acct-del__title'>注销账号</Text>
      <View className='acct-del__card'>
        <Text>· 手机号、昵称、头像、微信绑定会被清除，收藏会被删除。</Text>
        <Text>· 已有订单会保留，用于售后和对账，不再显示你的个人信息。</Text>
        <Text>· 注销后同一手机号或微信可以重新注册，但无法找回本账号的订单和报告。</Text>
        <Text>· 有待支付订单的话，建议先取消；有进行中的服务，建议先联系客服。</Text>
      </View>
      <Text className='acct-del__label'>请输入“{PHRASE}”继续</Text>
      <Input className='acct-del__input' value={text} onInput={e => setText(e.detail.value)} placeholder={PHRASE} />
      <Button className='acct-del__btn' disabled={busy || text.trim() !== PHRASE} loading={busy} onClick={submit}>注销账号</Button>
    </View>
  );
}
