import { useState } from 'react';
import { Button, Text, View, WebView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import PageTransition from '../../components/PageTransition';
import { ADMIN_LOGIN_URL } from '../../utils/admin-entry';
import './index.scss';

export default function AdminEntry() {
  const [failed, setFailed] = useState(false);
  if (!ADMIN_LOGIN_URL) return <View><NavBar title="管理员登录" showBack /><Text>未配置后台网址。</Text></View>;
  return (
    <PageTransition className="page admin-entry">
      <NavBar title="管理员登录" showBack />
      <View className="admin-entry__fallback">
        <Text className="admin-entry__title">管理员后台</Text>
        <Text className="admin-entry__hint">{failed ? '微信暂时无法打开后台网页，请复制地址后在浏览器中登录。' : '正在打开后台登录页…'}</Text>
        <Text className="admin-entry__address" selectable>{ADMIN_LOGIN_URL}</Text>
        <Button className="admin-entry__copy" onClick={() => Taro.setClipboardData({ data: ADMIN_LOGIN_URL })}>复制后台地址</Button>
        {failed && <Button className="admin-entry__retry" onClick={() => setFailed(false)}>重新打开</Button>}
      </View>
      {!failed && <WebView src={ADMIN_LOGIN_URL} onError={() => setFailed(true)} />}
    </PageTransition>
  );
}
