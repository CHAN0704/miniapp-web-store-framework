import Taro from '@tarojs/taro';

/** Reads may resume after reconnect; writes must never be replayed automatically. */
export async function waitForConnection(timeout = 60000): Promise<void> {
  const network = await Taro.getNetworkType().catch(() => ({ networkType: 'unknown' }));
  if (network.networkType !== 'none') return;
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      Taro.offNetworkStatusChange(onChange);
      if (error) reject(error); else resolve();
    };
    const onChange = (status: { isConnected: boolean }) => {
      if (status.isConnected) finish();
    };
    const timer = setTimeout(() => finish(new Error('网络仍未连接，请稍后重试')), timeout);
    Taro.onNetworkStatusChange(onChange);
    // Close the race between getNetworkType and listener registration.
    Taro.getNetworkType().then((s) => {
      if (s.networkType !== 'none') finish();
    }).catch(() => null);
  });
}

export async function withReadRetry<T>(operation: () => Promise<T>, shouldRetry: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await waitForConnection();
    try {
      const value = await operation();
      if (!shouldRetry(value) || attempt >= 3) return value;
    } catch (error) {
      if (attempt >= 3) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** attempt, 8000)));
  }
}
