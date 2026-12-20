import { View, Text, Image, Video, Button } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useEffect, useRef, useState } from 'react';
import { userStore } from '../../store/user';
import { canPreviewFile, downloadDeliveryFile, openDeliveryDocument, saveDeliveryDocument, deliveryFileError } from '../../utils/delivery-file';
import { ensureWechatPrivacy, privacyErrorMessage } from '../../utils/privacy';
import './index.scss';

export interface DeliveryViewItem {
  id: string; type: 'LINK' | 'FILE' | 'VIDEO' | 'IMAGE' | 'TEXT'; title: string; text?: string; url?: string;
  downloadUrl?: string; fileName?: string; size?: number; mime?: string;
}
interface Props {
  status: string;
  /** INTEGRATE: page passes a loader that calls GET /orders/:id/delivery-items with the existing request util. */
  load: () => Promise<{ visible: boolean; items: DeliveryViewItem[]; notice?: string }>;
}

const PAID = ['PAID', 'DELIVERED', 'COMPLETED'];
const isWeapp = process.env.TARO_ENV === 'weapp';
const fmt = (n?: number) => !n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.ceil(n / 1024)}KB`;
const copy = (data: string, tip = '已复制') => Taro.setClipboardData({ data }).then(() => Taro.showToast({ title: tip, icon: 'none' })).catch(() => null);

export default function DeliveryPanel({ status, load }: Props) {
  const [data, setData] = useState<{ visible: boolean; items: DeliveryViewItem[]; notice?: string; allowCopyDownload?: boolean }>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const opening = useRef(false);
  const refresh = () => { setLoading(true); load().then(setData).catch(() => setData({ visible: false, items: [] })).finally(() => setLoading(false)); };
  useEffect(() => { if (PAID.includes(status)) refresh(); }, [status]);

  if (!PAID.includes(status)) {
    return <View className="dp dp--locked"><Text className="dp__title">交付内容</Text><Text className="dp__notice">付款后在本页查看/下载交付内容，无需微信联系。</Text></View>;
  }

  async function openFile(it: DeliveryViewItem, save = false) {
    if (opening.current) return;
    opening.current = true; setBusy(it.id);
    const account = userStore.user?.id;
    const token = userStore.token;
    try {
      // Renew the short signed link on every explicit download, including old open pages.
      const latest = await load();
      if (token !== userStore.token) return;
      setData(latest);
      const current = latest.items.find(item => item.id === it.id);
      if (!latest.visible || !current) throw new Error('文件暂不可用，请刷新后重试');
      if (!isWeapp) {
        const anchor = document.createElement('a');
        anchor.href = current.downloadUrl || current.url || '';
        anchor.download = current.fileName || current.title || '交付文件';
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        return;
      }
      if (!account) throw new Error('请先登录');
      Taro.showLoading({ title: '正在下载', mask: true });
      const path = await downloadDeliveryFile(current, account);
      Taro.hideLoading();
      if (token !== userStore.token) return;
      if (save || !canPreviewFile(current)) await saveDeliveryDocument(path, current);
      else await openDeliveryDocument(path, current);
    } catch (error) {
      Taro.hideLoading();
      if (token !== userStore.token) return;
      const message = deliveryFileError(error);
      if (message) await Taro.showModal({ title: '文件暂未打开', content: message, showCancel: false, confirmText: '我知道了' });
    } finally { opening.current = false; setBusy(''); }
  }

  async function saveImage(url: string) {
    if (!isWeapp) { window.open(url, '_blank'); return; }
    const token = userStore.token;
    if (!token) return;
    try {
      await ensureWechatPrivacy();
      if (token !== userStore.token) return;
      const r = await Taro.downloadFile({ url });
      if (token !== userStore.token) return;
      if (r.statusCode !== 200) throw new Error('图片下载失败');
      await Taro.saveImageToPhotosAlbum({ filePath: r.tempFilePath });
      Taro.showToast({ title: '已保存到相册', icon: 'success' });
    } catch (error: any) {
      if (/cancel/i.test(error?.errMsg || '')) return;
      await Taro.showModal({ title: '图片未保存', content: privacyErrorMessage(error) || '请检查网络和相册写入权限后重试。', showCancel: false });
    }
  }

  const items = data?.items || [];
  return <View className="dp">
    <View className="dp__head"><Text className="dp__title">交付内容</Text><Text className="dp__refresh" onClick={refresh}>{loading ? '加载中…' : '刷新'}</Text></View>
    <Text className="dp__notice">{data?.notice || '付款后在本页查看/下载，无需微信联系。'}</Text>
    {!loading && !items.length && <Text className="dp__empty">商家正在准备交付内容，稍后刷新本页查看。</Text>}
    {items.map(it => <View key={it.id} className="dp__item">
      <View className="dp__row"><Text className={`dp__tag dp__tag--${it.type.toLowerCase()}`}>{({ LINK: '链接', FILE: '文件', VIDEO: '视频', IMAGE: '图片', TEXT: '说明' } as any)[it.type]}</Text>
        <Text className="dp__name">{it.title || it.fileName || '交付内容'}</Text>{it.size ? <Text className="dp__size">{fmt(it.size)}</Text> : null}</View>
      {it.type === 'TEXT' && <Text className="dp__text" userSelect onLongPress={() => copy(it.text || '')}>{it.text}</Text>}
      {it.type === 'TEXT' && <View className="dp__actions"><Button className="dp__btn" size="mini" onClick={() => copy(it.text || '')}>复制文字</Button></View>}
      {it.type === 'LINK' && <><Text className="dp__link" userSelect>{it.url}</Text>
        <View className="dp__actions"><Button className="dp__btn" size="mini" onClick={() => copy(it.url || '', '链接已复制')}>复制链接</Button>
          {!isWeapp && <Button className="dp__btn dp__btn--primary" size="mini" onClick={() => window.open(it.url, '_blank', 'noopener')}>打开</Button>}</View></>}
      {it.type === 'IMAGE' && it.url && <><Image className="dp__image" src={it.url} mode="widthFix" showMenuByLongpress onClick={() => Taro.previewImage({ current: it.url!, urls: items.filter(x => x.type === 'IMAGE' && x.url).map(x => x.url!) })} />
        <View className="dp__actions"><Button className="dp__btn" size="mini" onClick={() => Taro.previewImage({ current: it.url!, urls: [it.url!] })}>预览</Button><Button className="dp__btn dp__btn--primary" size="mini" onClick={() => saveImage(it.downloadUrl || it.url!)}>保存图片</Button></View></>}
      {it.type === 'VIDEO' && it.url && <><Video className="dp__video" src={it.url} controls showFullscreenBtn objectFit="contain" />
        <View className="dp__actions"><Button className="dp__btn" size="mini" disabled={!!busy} onClick={() => openFile(it, true)}>{isWeapp ? '保存或发送视频' : '下载视频'}</Button>
          {data?.allowCopyDownload && <Button className="dp__btn" size="mini" onClick={() => copy(it.downloadUrl || it.url!, '视频下载链接已复制（10 分钟内有效）')}>复制下载链接</Button>}</View></>}
      {it.type === 'FILE' && <><View className="dp__actions"><Button className="dp__btn dp__btn--primary" size="mini" loading={busy === it.id} disabled={!!busy} onClick={() => openFile(it)}>{isWeapp && canPreviewFile(it) ? '打开文件' : '下载文件'}</Button>
        {isWeapp && <Button className="dp__btn" size="mini" disabled={!!busy} onClick={() => openFile(it, true)}>保存或发送文件</Button>}
        {data?.allowCopyDownload && <Button className="dp__btn" size="mini" onClick={() => copy(it.downloadUrl || it.url || '', '下载链接已复制（10 分钟内有效）')}>复制下载链接</Button>}</View>
        {isWeapp && <Text className="dp__notice">文件会先下载到本机。打开后可通过右上角菜单保存或发送，也可直接点“保存或发送文件”。</Text>}</>}
    </View>)}
  </View>;
}
