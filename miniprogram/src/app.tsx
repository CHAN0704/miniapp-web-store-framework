import { useEffect, PropsWithChildren } from 'react';
import { useLaunch } from '@tarojs/taro';
import { userStore } from './store/user';
import { installVisitTracking } from './utils/visits';
import { installMotion } from './utils/motion';
import './app.scss';

if (process.env.TARO_ENV === 'h5' && new URLSearchParams(window.location.search).get('wechat_login') === '1') {
  window.location.hash = '/pages/login/index';
}

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    if (userStore.token) void userStore.restore();
  });

  useEffect(() => {
    if (process.env.TARO_ENV === 'h5') return installMotion();
  }, []);

  useEffect(() => installVisitTracking(), []);

  return children;
}

export default App;
