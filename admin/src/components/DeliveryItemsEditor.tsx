import { useEffect, useRef, useState } from 'react';
import { Button, Empty, Input, Progress, Select, Space, Tag, message } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, LinkOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { DELIVERY_ACCEPT, DELIVERY_LIMIT_TEXT, deliveryApi, type DeliveryItemDraft, type DeliveryType } from '../services/delivery-api';
import './delivery.css';

const TYPE_LABEL: Record<DeliveryType, string> = { LINK: '链接', FILE: '文件', VIDEO: '视频', IMAGE: '图片', TEXT: '文字说明' };
const fmtSize = (n?: number) => !n ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(n / 1024)}KB`;

/** One editable delivery row; reused by the product editor list and the order re-send form. */
export function DeliveryRow({ value, onChange, onRemove, onUp, onDown, compact, disabled = false, onBusyChange }: {
  value: DeliveryItemDraft; onChange: (v: DeliveryItemDraft) => void; onRemove?: () => void; onUp?: () => void; onDown?: () => void; compact?: boolean;
  disabled?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number>();
  const needsFile = value.type === 'FILE' || value.type === 'VIDEO' || value.type === 'IMAGE';
  async function upload(file: File) {
    if (disabled || progress !== undefined) return;
    setProgress(0);
    onBusyChange?.(true);
    try {
      const asset = await deliveryApi.upload(file, setProgress);
      if (asset.kind !== value.type) message.info(`已按实际类型识别为「${TYPE_LABEL[asset.kind]}」`);
      onChange({ ...value, type: asset.kind, assetId: asset.id, url: '', fileName: asset.originalName, size: asset.size, previewUrl: asset.previewUrl, title: value.title || asset.originalName.replace(/\.[^.]+$/, '') });
    } catch { /* http interceptor shows server message (type/size) */ }
    finally { setProgress(undefined); onBusyChange?.(false); }
  }
  return <div className={`delivery-row${compact ? ' delivery-row--compact' : ''}`}>
    <Space.Compact style={{ width: '100%' }}>
      <Select disabled={disabled} value={value.type} style={{ width: 110 }} options={Object.entries(TYPE_LABEL).map(([v, l]) => ({ value: v, label: l }))}
        onChange={(type: DeliveryType) => onChange({ type, title: value.title })} />
      <Input disabled={disabled} value={value.title} maxLength={80} placeholder="标题（买家看到的名称）" onChange={e => onChange({ ...value, title: e.target.value })} />
    </Space.Compact>
    {value.type === 'LINK' && <Input disabled={disabled} prefix={<LinkOutlined />} value={value.url} placeholder="https://…（网盘、课程、在线文档等）" onChange={e => onChange({ ...value, url: e.target.value })} />}
    {value.type === 'TEXT' && <Input.TextArea disabled={disabled} value={value.text} rows={3} maxLength={5000} showCount placeholder="例如：提取码、激活方式、使用说明" onChange={e => onChange({ ...value, text: e.target.value })} />}
    {needsFile && <div className="delivery-file">
      {value.assetId ? <Space wrap>
        <Tag color="purple">{TYPE_LABEL[value.type]}</Tag><span className="delivery-file-name">{value.fileName || '已上传'}</span><span className="delivery-muted">{fmtSize(value.size)}</span>
        {value.previewUrl && value.type === 'IMAGE' && <img className="delivery-thumb" src={value.previewUrl} alt="预览" />}
        {value.previewUrl && <a href={value.previewUrl} target="_blank" rel="noreferrer">预览</a>}
        <Button disabled={disabled} size="small" onClick={() => input.current?.click()}>替换</Button>
      </Space> : <Button disabled={disabled} icon={<UploadOutlined />} loading={progress !== undefined} onClick={() => input.current?.click()}>上传{TYPE_LABEL[value.type]}</Button>}
      {progress !== undefined && <Progress percent={progress} size="small" />}
      <input ref={input} hidden style={{ display: 'none' }} disabled={disabled} type="file" accept={DELIVERY_ACCEPT[value.type as 'FILE']} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
    </div>}
    {(onRemove || onUp || onDown) && <div className="delivery-row-actions">
      {onUp && <Button disabled={disabled} size="small" icon={<ArrowUpOutlined />} onClick={onUp} aria-label="上移" />}
      {onDown && <Button disabled={disabled} size="small" icon={<ArrowDownOutlined />} onClick={onDown} aria-label="下移" />}
      {onRemove && <Button disabled={disabled} size="small" danger icon={<DeleteOutlined />} onClick={onRemove}>删除</Button>}
    </div>}
  </div>;
}

function asDraftList(raw: unknown): DeliveryItemDraft[] {
  if (Array.isArray(raw)) return raw as DeliveryItemDraft[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as DeliveryItemDraft[];
    } catch { /* ignore malformed JSON from listAdmin */ }
  }
  return [];
}

/** Form-controlled list for Service.deliveryItems (use inside <Form.Item name="deliveryItems">). */
export default function DeliveryItemsEditor({ value, onChange, onBusyChange }: { value?: DeliveryItemDraft[] | string; onChange?: (v: DeliveryItemDraft[]) => void; onBusyChange?: (busy: boolean) => void }) {
  const list = asDraftList(value);
  const latest = useRef(list);
  latest.current = list;
  const [activeUploads, setActiveUploads] = useState(0);
  const [batch, setBatch] = useState<{ done: number; total: number; name: string; percent: number }>();
  const [failed, setFailed] = useState<File[]>([]);
  const batchLock = useRef(false);
  const busy = activeUploads > 0 || !!batch;
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const fileInputs = useRef<Partial<Record<DeliveryType, HTMLInputElement | null>>>({});
  const set = (next: DeliveryItemDraft[]) => onChange?.(next);
  const move = (i: number, to: number) => { const next = [...list]; const [x] = next.splice(i, 1); next.splice(to, 0, x); set(next); };
  async function uploadBatch(files: File[]) {
    if (busy || batchLock.current || !files.length) return;
    const selected = files.slice(0, Math.max(0, 30 - latest.current.length));
    if (selected.length < files.length) message.info('每个商品最多 30 项发货内容，已按剩余位置选择');
    if (!selected.length) return;
    batchLock.current = true;
    onBusyChange?.(true);
    setFailed([]);
    const additions: DeliveryItemDraft[] = [];
    const failures: File[] = [];
    try {
      for (let i = 0; i < selected.length; i++) {
        const file = selected[i];
        setBatch({ done: i, total: selected.length, name: file.name, percent: 0 });
        try {
          const asset = await deliveryApi.upload(file, percent => setBatch({ done: i, total: selected.length, name: file.name, percent }));
          additions.push({ type: asset.kind, assetId: asset.id, title: asset.originalName.replace(/\.[^.]+$/, '').slice(0, 80), fileName: asset.originalName, size: asset.size, previewUrl: asset.previewUrl });
        } catch { failures.push(file); }
      }
      if (additions.length) set([...latest.current, ...additions]);
      setFailed(failures);
      if (failures.length) message.warning(`已添加 ${additions.length} 项，${failures.length} 项失败，可重试失败项`);
      else message.success(`已添加 ${additions.length} 项，请保存商品`);
    } finally { setBatch(undefined); batchLock.current = false; onBusyChange?.(false); }
  }
  return <div className="delivery-editor">
    <p className="delivery-muted">买家付款成功后，这些内容会自动出现在订单详情页（付款时快照到订单，之后修改商品不影响已付订单）。{DELIVERY_LIMIT_TEXT}</p>
    <Space wrap>
      {(['FILE', 'IMAGE', 'VIDEO'] as const).map(type => <span key={type}>
        <Button disabled={busy || list.length >= 30} icon={<UploadOutlined />} onClick={() => fileInputs.current[type]?.click()}>批量上传{TYPE_LABEL[type]}</Button>
        <input ref={el => { fileInputs.current[type] = el; }} type="file" multiple hidden style={{ display: 'none' }} disabled={busy} accept={DELIVERY_ACCEPT[type]}
          onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; void uploadBatch(files); }} />
      </span>)}
    </Space>
    {batch && <div role="status" className="delivery-upload-progress">
      <span>正在上传 {batch.done + 1}/{batch.total}：{batch.name}</span>
      <Progress percent={Math.floor((batch.done * 100 + batch.percent) / batch.total)} size="small" />
      <span className="delivery-muted">上传完成后可调整顺序，再保存商品。</span>
    </div>}
    {!!failed.length && <div className="delivery-upload-failed">
      <span>未成功：{failed.map(file => file.name).join('、')}</span>
      <Button disabled={busy || list.length >= 30} onClick={() => void uploadBatch(failed)}>重试失败项</Button>
    </div>}
    {!list.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有发货内容" />}
    {list.map((item, i) => <DeliveryRow key={item.id || i} value={item} disabled={busy}
      onBusyChange={uploading => setActiveUploads(n => Math.max(0, n + (uploading ? 1 : -1)))}
      onChange={v => set(list.map((x, j) => j === i ? v : x))}
      onRemove={() => set(list.filter((_, j) => j !== i))}
      onUp={i > 0 ? () => move(i, i - 1) : undefined}
      onDown={i < list.length - 1 ? () => move(i, i + 1) : undefined} />)}
    <Space wrap>
      {(['LINK', 'FILE', 'VIDEO', 'IMAGE', 'TEXT'] as DeliveryType[]).map(t => <Button key={t} icon={<PlusOutlined />} disabled={busy || list.length >= 30} onClick={() => set([...list, { type: t, title: '' }])}>{TYPE_LABEL[t]}</Button>)}
    </Space>
  </div>;
}
