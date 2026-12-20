import { useEffect, useRef, useState } from 'react';
import { Button, Modal, Radio, Slider, Space, message } from 'antd';
import type { ImageDisplay, ImageDisplayMeta } from '../utils/image-display';
import { DEFAULT_IMAGE_DISPLAY, imageLayerStyle } from '../utils/image-display';
import './ImageDisplayEditor.css';

/** Real storefront ratios (750 design width). */
export const PREVIEW_FRAMES = [
  { key: 'card', label: '列表卡片 ≈4:3', ratio: 1.35 },
  { key: 'banner', label: '详情横幅 ≈3:2', ratio: 1.48 },
  { key: 'square', label: '方图 1:1', ratio: 1 },
] as const;

function clamp(n: number, a: number, b: number) { return Math.min(b, Math.max(a, n)); }

function Frame({ url, meta, ratio, label, onDrag, naturalContain }: {
  url: string; meta: ImageDisplayMeta; ratio: number; label: string;
  onDrag?: (dx: number, dy: number, width: number, height: number) => void;
  naturalContain?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const safe = url.replace(/"/g, '%22');

  return (
    <div className="ide-frame-wrap">
      <div className="ide-frame-label">{label}</div>
      <div
        ref={ref}
        className={`ide-frame ${meta.displayMode === 'contain' ? 'ide-frame--contain' : ''}`}
        style={{ aspectRatio: naturalContain && meta.displayMode === 'contain' ? undefined : String(ratio) }}
        onPointerDown={e => {
          if (meta.displayMode !== 'cover' || !onDrag) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={e => {
          if (!drag.current || !onDrag || !ref.current) return;
          const rect = ref.current.getBoundingClientRect();
          onDrag(e.clientX - drag.current.x, e.clientY - drag.current.y, rect.width, rect.height);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {naturalContain && meta.displayMode === 'contain' ? <img src={url} alt="完整图片预览" style={{ width: '100%', display: 'block' }} /> : <>
        {meta.displayMode === 'contain' && (
          <div className="ide-frame__blur" style={{ backgroundImage: `url("${safe}")` }} />
        )}
        <div
          className="ide-frame__img"
          style={imageLayerStyle(meta, url)}
        />
        </>}
        {meta.displayMode === 'cover' && <span className="ide-frame__hint">拖动调整可见区域</span>}
      </div>
    </div>
  );
}

export default function ImageDisplayEditor({ open, photo, onCancel, onOk, frames = PREVIEW_FRAMES, naturalContain = false }: {
  open: boolean;
  photo: ImageDisplay | null;
  onCancel: () => void;
  onOk: (next: ImageDisplay) => void;
  frames?: readonly { key: string; label: string; ratio: number }[];
  naturalContain?: boolean;
}) {
  const [meta, setMeta] = useState<ImageDisplayMeta>(DEFAULT_IMAGE_DISPLAY);
  useEffect(() => {
    if (open && photo) setMeta({ displayMode: photo.displayMode, focalX: photo.focalX, focalY: photo.focalY, zoom: photo.zoom });
  }, [open, photo]);

  if (!photo) return null;

  function nudge(dx: number, dy: number, width: number, height: number) {
    // Dragging the image content: moving right reveals left → decrease focalX.
    setMeta(m => ({
      ...m,
      focalX: clamp(m.focalX - dx / Math.max(width, 1), 0, 1),
      focalY: clamp(m.focalY - dy / Math.max(height, 1), 0, 1),
    }));
  }

  return (
    <Modal
      open={open}
      title="调整显示区域"
      width={720}
      destroyOnClose
      onCancel={onCancel}
      onOk={() => { onOk({ ...photo, ...meta }); message.success('预览已应用，请保存商品使网站与小程序同步生效'); }}
      okText="应用"
      cancelText="取消"
    >
      <p className="ide-tip">原图不会被裁切或覆盖。这里只保存显示方式与焦点，网站与小程序按参数展示。</p>
      <Radio.Group
        value={meta.displayMode}
        optionType="button"
        buttonStyle="solid"
        options={[
          { label: '裁剪填充', value: 'cover' },
          { label: naturalContain ? '完整显示（原图比例）' : '完整显示（留白）', value: 'contain' },
        ]}
        onChange={e => setMeta(m => ({ ...m, displayMode: e.target.value }))}
        style={{ marginBottom: 16 }}
      />
      <div className="ide-frames" style={frames.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}>
        {frames.map(f => (
          <Frame key={f.key} url={photo.url} meta={meta} ratio={f.ratio} label={f.label} onDrag={nudge} naturalContain={naturalContain} />
        ))}
      </div>
      {meta.displayMode === 'cover' && (
        <div className="ide-zoom">
          <span>缩放</span>
          <Slider min={1} max={2.5} step={0.05} value={meta.zoom}
            onChange={v => setMeta(m => ({ ...m, zoom: v }))}
            tooltip={{ formatter: v => `${Math.round((v || 1) * 100)}%` }}
          />
          <Button size="small" onClick={() => setMeta(m => ({ ...m, focalX: 0.5, focalY: 0.5, zoom: 1 }))}>重置焦点</Button>
        </div>
      )}
      <Space className="ide-meta" size={16} wrap>
        <span>模式：{meta.displayMode === 'contain' ? '完整显示' : '裁剪填充'}</span>
        <span>焦点：{Math.round(meta.focalX * 100)}% / {Math.round(meta.focalY * 100)}%</span>
        {meta.displayMode === 'cover' && <span>缩放：{Math.round(meta.zoom * 100)}%</span>}
      </Space>
    </Modal>
  );
}
