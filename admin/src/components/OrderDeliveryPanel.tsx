import { useEffect, useState } from 'react';
import { Button, Empty, List, Popconfirm, Space, Tag, message } from 'antd';
import { deliveryApi, type DeliveryItemDraft } from '../services/delivery-api';
import { DeliveryRow } from './DeliveryItemsEditor';
import './delivery.css';

const LABEL: Record<string, string> = { LINK: '链接', FILE: '文件', VIDEO: '视频', IMAGE: '图片', TEXT: '文字' };

/** Order detail: what the buyer sees + "单独补发". */
export default function OrderDeliveryPanel({ orderId, status }: { orderId: string; status: string }) {
  const [items, setItems] = useState<any[]>([]);
  const [draft, setDraft] = useState<DeliveryItemDraft>({ type: 'LINK', title: '' });
  const [busy, setBusy] = useState(false);
  const load = () => deliveryApi.orderItems(orderId).then(r => setItems(r.items || [])).catch(() => setItems([]));
  useEffect(() => { void load(); }, [orderId]);
  const paid = ['PAID', 'DELIVERED', 'COMPLETED'].includes(status);
  async function send() {
    setBusy(true);
    try { await deliveryApi.addOrderItem(orderId, draft); message.success(paid ? '已补发，买家刷新订单页即可看到' : '已添加，买家付款后可见'); setDraft({ type: 'LINK', title: '' }); await load(); }
    catch { /* interceptor */ } finally { setBusy(false); }
  }
  return <div className="order-delivery">
    <h4>交付内容 <span className="delivery-muted">{paid ? '买家已可在订单详情查看' : '买家付款后可见'}</span></h4>
    {items.length ? <List size="small" dataSource={items} renderItem={(it: any) => <List.Item actions={it.source === 'MANUAL' ? [
      <Popconfirm key="d" title="删除这条补发内容？" onConfirm={async () => { await deliveryApi.removeOrderItem(orderId, it.id); await load(); }}><a>删除</a></Popconfirm>] : []}>
      <Space wrap><Tag>{LABEL[it.type]}</Tag><Tag color={it.source === 'MANUAL' ? 'gold' : 'purple'}>{it.source === 'MANUAL' ? '补发' : '商品自动'}</Tag>
        <strong>{it.title || it.fileName || '未命名'}</strong>
        {it.url && <a href={it.url} target="_blank" rel="noreferrer">{it.type === 'LINK' ? '打开' : '预览'}</a>}
        {it.type === 'TEXT' && <span className="delivery-muted">{String(it.text).slice(0, 60)}</span>}</Space>
    </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无交付内容" />}
    <div className="order-delivery-send">
      <h4>单独补发</h4>
      <DeliveryRow value={draft} onChange={setDraft} compact />
      <Space><Button type="primary" loading={busy} onClick={send}>补发给该订单</Button>
        {paid && <Button onClick={async () => { const r = await deliveryApi.resnapshot(orderId); message.info(r.created ? `已补齐 ${r.created} 条商品发货内容` : '商品发货内容已在订单中，无需补齐'); await load(); }}>按商品补齐</Button>}</Space>
    </div>
  </div>;
}
