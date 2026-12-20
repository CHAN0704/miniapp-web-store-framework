import { useEffect, useState } from 'react';
import { Alert, Button, Drawer, Empty, Space, Spin, Tag, message } from 'antd';
import { categoryApi, serviceApi } from '../services/api';
import SortableList from './SortableList';

export default function OrderEditor({ open, kind, onClose, onSaved }: { open: boolean; kind: 'services' | 'categories'; onClose: () => void; onSaved: () => void }) {
  const [items, setItems] = useState<any[]>([]), [revision, setRevision] = useState('');
  const [loading, setLoading] = useState(false), [saving, setSaving] = useState(false), [dirty, setDirty] = useState(false);
  const api = kind === 'services' ? serviceApi : categoryApi;
  async function load() {
    setLoading(true);
    try { const res = await api.order(); setItems(res.items); setRevision(res.revision); setDirty(false); }
    catch { /* HTTP layer displays errors. */ }
    finally { setLoading(false); }
  }
  useEffect(() => { if (open) void load(); }, [open, kind]);
  async function save() {
    setSaving(true);
    try { const res = await api.reorder(items.map(i => i.id), revision); setItems(res.items); setRevision(res.revision); setDirty(false); message.success('顺序已保存，网站与小程序将按新顺序展示'); onSaved(); }
    catch { /* Keep the current draft so the administrator can inspect it. */ }
    finally { setSaving(false); }
  }
  return <Drawer title={kind === 'services' ? '全部商品排序' : '分类卡片排序'} width={720} open={open} onClose={() => { if (!saving) onClose(); }} extra={<Button type="primary" onClick={save} loading={saving} disabled={loading || !dirty}>保存顺序</Button>}>
    <Alert type="info" showIcon message="拖动左侧手柄调整顺序，保存后同步生效" description={kind === 'services' ? '这里包含全部商品。首页精选商品可在「首页装修」中独立排序。下架商品不会出现在买家页面。' : '同时调整首页分类卡片和服务分类页的顺序。已关闭的分类不会展示。'} style={{ marginBottom: 18 }} />
    <Space style={{ marginBottom: 16 }}><span>{items.length} 项 {dirty ? '· 有未保存的调整' : ''}</span><Button size="small" disabled={saving} onClick={load}>重新加载</Button></Space>
    {loading ? <Spin /> : items.length ? <SortableList items={items} disabled={saving} label={i => i.title || i.name} onChange={next => { setItems(next); setDirty(true); }} renderItem={(item, index) => <div className="sort-item">
      <div style={{ color: 'var(--text-muted)', width: 24 }}>{index + 1}</div>
      {item.cover && <img src={item.cover} alt="" className="sort-item__thumb" />}
      <div className="sort-item__info"><div className="sort-item__title">{item.title || item.name}</div><div className="sort-item__sub">{item.category?.name || item.subtitle}</div></div>
      <Tag color={['ON', 'ON_SALE'].includes(item.status) ? 'green' : 'default'}>{['ON', 'ON_SALE'].includes(item.status) ? '展示中' : '已关闭'}</Tag>
    </div>} /> : <Empty description="暂无项目" />}
  </Drawer>;
}
