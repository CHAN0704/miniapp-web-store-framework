import { useRef, useState } from 'react';
import { Button, Input, Popconfirm, Space, message } from 'antd';
import { DeleteOutlined, PictureOutlined, UploadOutlined } from '@ant-design/icons';
import { uploadApi } from '../services/api';
import ImageDisplayEditor from './ImageDisplayEditor';
import { imageLayerStyle, normalizeImageDisplay, type ImageDisplayMeta } from '../utils/image-display';

// Reconstructed from the live admin bundle (function Zm) + BOT-47 「清除」 button.
export default function ImageField({ value = '', onChange, onBusyChange, display, onDisplayChange }: {
  value?: string; onChange?: (v: string) => void; onBusyChange?: (busy: boolean) => void;
  display?: ImageDisplayMeta; onDisplayChange?: (value: ImageDisplayMeta) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const photo = normalizeImageDisplay({ ...display, url: value });
  async function upload(file: File) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      message.info('请选择不超过 10MB 的 JPG、PNG、WebP 或 GIF 图片');
      return;
    }
    setBusy(true); onBusyChange?.(true);
    try { const res = await uploadApi.upload(file); onChange?.(res.url); } catch { /* interceptor shows error */ } finally { setBusy(false); onBusyChange?.(false); }
  }
  return (
    <div>
      <div className="image-field-preview" style={{ width: '100%', minHeight: 120, border: '1px dashed var(--border-color)', borderRadius: 12, marginBottom: 10, display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
        {value ? onDisplayChange && photo?.displayMode === 'cover'
          ? <div style={{ width: '100%', aspectRatio: '2.2', position: 'relative', overflow: 'hidden' }}><div style={imageLayerStyle(photo, value)} /></div>
          : <img src={value} alt="图片预览" style={{ width: '100%', maxHeight: onDisplayChange ? undefined : 220, objectFit: 'contain', display: 'block' }} />
          : <PictureOutlined style={{ fontSize: 30, color: 'var(--text-muted)' }} />}
      </div>
      {onDisplayChange && <Space wrap style={{ marginBottom: 10 }}>
        <Button disabled={!value || busy} onClick={() => setAdjusting(true)}>裁切 / 调整显示</Button>
        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{photo?.displayMode === 'cover' ? '裁剪填充' : '完整显示'} · 应用后请保存商品</span>
      </Space>}
      <Space.Compact style={{ width: '100%' }}>
        <Input value={value} disabled={busy} onChange={e => onChange?.(e.target.value)} placeholder="图片链接或点击上传" />
        <Button icon={<UploadOutlined />} loading={busy} onClick={() => input.current?.click()}>上传图片</Button>
        <Popconfirm title="清除这张图片？" description="只清空这里的图片地址，保存后生效。" okText="清除" cancelText="取消" disabled={!value || busy}
          onConfirm={() => { onChange?.(''); message.success('已清除，未保存前可关闭抽屉放弃'); }}>
          <Button danger icon={<DeleteOutlined />} disabled={!value || busy} aria-label="清除图片">清除</Button>
        </Popconfirm>
      </Space.Compact>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden style={{ display: 'none' }} disabled={busy}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
      {onDisplayChange && <ImageDisplayEditor open={adjusting} photo={photo} naturalContain
        frames={[{ key: 'showcase', label: '作品展示效果（随屏幕宽度适配）', ratio: 2.2 }]}
        onCancel={() => setAdjusting(false)} onOk={({ url: _url, ...meta }) => { onDisplayChange(meta); setAdjusting(false); }} />}
    </div>
  );
}
