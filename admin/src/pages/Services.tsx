import { useEffect, useMemo, useState } from 'react';
import {
  Button, Card, Input, Select, Space, Table, Tag, Switch, Popconfirm, message, Pagination,
} from 'antd';
import { PlusOutlined, ReloadOutlined, SearchOutlined, SortAscendingOutlined } from '@ant-design/icons';
import { categoryApi, serviceApi } from '../services/api';
import { fen } from '../utils';
import ServiceEditor from '../components/ServiceEditor';
import OrderEditor from '../components/OrderEditor';


interface ServiceRow {
  id: string;
  categoryId: string;
  categoryName?: string;
  title: string;
  subtitle: string;
  cover: string;
  price: number;
  originalPrice: number;
  unit: string;
  tags: string;
  features: string;
  gallery: string;
  summary: string;
  deliveryType: string;
  deliveryTemplate: string;
  deliveryNote: string;
  duration: string;
  sales: number;
  salesReal?: number;
  salesOffset?: number;
  sort: number;
  status: string;
}

export default function Services() {
  const [list, setList] = useState<ServiceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);

  const [open, setOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceRow | null>(null);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await serviceApi.list({ page: p, pageSize: 10, keyword, categoryId });
      setList(res.list);
      setTotal(res.total);
      setPage(res.page);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    categoryApi.list().then(setCats).catch(() => null);
  }, []);

  useEffect(() => {
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword, categoryId]);

  const openCreate = () => { setEditing(null); setOpen(true); };
  const openEdit = async (row: ServiceRow) => {
    // BOT-49: list rows keep JSON string fields; detailAdmin returns parsed arrays (also avoids DeliveryItemsEditor crash).
    try {
      const detail = await serviceApi.detail(row.id);
      setEditing(detail);
      setOpen(true);
    } catch {
      /* http interceptor shows the error */
    }
  };

  const toggleStatus = async (row: ServiceRow, checked: boolean) => {
    await serviceApi.setStatus(row.id, checked ? 'ON_SALE' : 'OFF_SHELF');
    message.success(checked ? '已上架' : '已下架');
    load();
  };

  const columns = useMemo(
    () => [
      {
        title: '商品',
        dataIndex: 'title',
        render: (_: any, row: ServiceRow) => (
          <div>
            <div style={{ fontWeight: 500 }}>{row.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{row.subtitle}</div>
          </div>
        ),
      },
      { title: '分类', dataIndex: 'categoryName', width: 110 },
      {
        title: '价格',
        dataIndex: 'price',
        width: 110,
        render: (v: number, row: ServiceRow) => (
          <span style={{ color: 'var(--text-accent)', fontWeight: 600 }}>
            ¥{fen(v)}<span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>/{row.unit}</span>
          </span>
        ),
      },
      {
        title: '交付',
        dataIndex: 'deliveryType',
        width: 90,
        render: (v: string, row: ServiceRow) =>
          v === 'AI_REPORT' ? <Tag color="purple">{row.id === 'ai-career-ppt' ? 'AI PPT' : 'AI 报告'}</Tag> : v === 'AUTO' ? <Tag color="green">自动</Tag> : <Tag color="blue">人工</Tag>,
      },
      { title: '销量', dataIndex: 'sales', width: 110, render: (_: any, row: ServiceRow) => (<span>{row.sales}<small style={{ opacity: 0.65, marginLeft: 4 }}>实{row.salesReal ?? row.sales}</small></span>) },
      {
        title: '上架',
        dataIndex: 'status',
        width: 90,
        render: (v: string, row: ServiceRow) => (
          <Switch
            size="small"
            checked={v === 'ON_SALE'}
            onChange={(checked) => toggleStatus(row, checked)}
          />
        ),
      },
      {
        title: '操作',
        width: 140,
        render: (_: any, row: ServiceRow) => (
          <Space>
            <a onClick={() => openEdit(row)}>编辑</a>
            <Popconfirm
              title="确认删除？有历史订单时仅会下架"
              onConfirm={async () => {
                await serviceApi.remove(row.id);
                message.success('操作成功');
                load();
              }}
            >
              <a style={{ color: '#ff7875' }}>删除</a>
            </Popconfirm>
          </Space>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">商品管理</h2>
          <p className="page-sub">共 {total} 个商品 · 图片、标签和价格同步到网站与小程序</p>
        </div>
        <Space className="services-toolbar">
          <Button icon={<SortAscendingOutlined />} onClick={() => setOrderOpen(true)}>拖拽排序</Button>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索标题"
            style={{ width: 200 }}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Select
            allowClear
            placeholder="全部分类"
            style={{ width: 140 }}
            options={cats.map((c) => ({ label: c.name, value: c.id }))}
            onChange={setCategoryId}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>
            刷新
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            发布商品
          </Button>
        </Space>
      </div>

      <Card bordered={false} className="admin-list-card">
        <div className="admin-mobile-cards">
          {list.map((row) => (
            <div className="admin-mcard" key={row.id}>
              <div className="admin-mcard__head">
                <div className="admin-mcard__title">{row.title}</div>
                <Tag color={row.status === 'ON_SALE' ? 'green' : 'default'}>{row.status === 'ON_SALE' ? '上架' : '下架'}</Tag>
              </div>
              <div className="admin-mcard__sub">{row.subtitle}</div>
              <div className="admin-mcard__meta">
                <span>{row.categoryName || '未分类'}</span>
                <span className="admin-mcard__price">¥{fen(row.price)}/{row.unit}</span>
                <span>{row.id === 'ai-career-ppt' ? 'AI PPT' : row.deliveryType === 'AI_REPORT' ? 'AI 报告' : row.deliveryType === 'AUTO' ? '自动' : '人工'}</span>
                <span>销量 {row.sales}（实{row.salesReal ?? row.sales}）</span>
              </div>
              <div className="admin-mcard__actions">
                <Button size="small" type="link" onClick={() => openEdit(row)}>编辑</Button>
                <Switch size="small" checked={row.status === 'ON_SALE'} onChange={(checked) => toggleStatus(row, checked)} />
                <Popconfirm title="确认删除？有历史订单时仅会下架" onConfirm={async () => { await serviceApi.remove(row.id); message.success('操作成功'); load(); }}>
                  <Button size="small" type="link" danger>删除</Button>
                </Popconfirm>
              </div>
            </div>
          ))}
        </div>
        <div className="admin-mobile-pager">
          <Pagination current={page} total={total} pageSize={10} showSizeChanger={false} onChange={(p) => load(p)} />
        </div>
        <Table
          className="admin-desktop-table"
          rowKey="id"
          loading={loading}
          dataSource={list}
          columns={columns as any}
          scroll={{ x: 800 }}
          pagination={{
            current: page,
            total,
            pageSize: 10,
            showSizeChanger: false,
            onChange: (p) => load(p),
          }}
        />
      </Card>

      <ServiceEditor open={open} item={editing} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void load(); }} />
      <OrderEditor open={orderOpen} kind="services" onClose={() => setOrderOpen(false)} onSaved={() => { void load(); }} />
    </>
  );
}
