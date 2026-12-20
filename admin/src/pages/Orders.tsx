import { useEffect, useState } from 'react';
import {
  Button, Card, Descriptions, Drawer, Form, Input, Select, Space, Table, Tag, Modal, message, Alert, Pagination,
} from 'antd';
import { ReloadOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { orderApi } from '../services/api';
import OrderDeliveryPanel from '../components/OrderDeliveryPanel';
import { fen, STATUS_COLOR, STATUS_TEXT } from '../utils';

interface OrderRow {
  id: string;
  orderNo: string;
  serviceTitle: string;
  amount: number;
  quantity: number;
  status: string;
  deliveryType: string;
  payMethod: string;
  contact: string;
  remark: string;
  createdAt: string;
  paidAt?: string;
  cancelReason?: string;
  cancelledAt?: string;
  user?: { nickname: string; phone: string };
  delivery?: { id: string; type: string; operator: string; createdAt: string };
}

const orderStatusText = (row: { status: string; cancelReason?: string }) =>
  row.status === 'CANCELLED' && row.cancelReason === 'TIMEOUT' ? '已超时'
    : row.status === 'CANCELLED' && row.cancelReason === 'USER' ? '用户已取消'
    : STATUS_TEXT[row.status] || row.status;

export default function Orders() {
  const [list, setList] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('ACTIVE');
  const [keyword, setKeyword] = useState('');

  const [detail, setDetail] = useState<any>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const [deliverOpen, setDeliverOpen] = useState(false);
  const [deliverTarget, setDeliverTarget] = useState<OrderRow | null>(null);
  const [deliverForm] = Form.useForm();

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await orderApi.list({ page: p, pageSize: 10, status, keyword });
      setList(res.list);
      setTotal(res.total);
      setPage(res.page);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, keyword]);

  const openDetail = async (row: OrderRow) => {
    const d = await orderApi.detail(row.id);
    setDetail(d);
    setDetailOpen(true);
  };

  const openDeliver = (row: OrderRow) => {
    setDeliverTarget(row);
    deliverForm.resetFields();
    deliverForm.setFieldsValue({
      type: 'LINK',
      items: [{ label: '网盘链接', value: '' }],
      note: '',
    });
    setDeliverOpen(true);
  };

  const submitDeliver = async () => {
    const v = await deliverForm.validateFields();
    await orderApi.deliver(deliverTarget!.id, {
      type: v.type,
      title: v.title || deliverTarget!.serviceTitle,
      items: (v.items || []).filter((i: any) => i?.label && i?.value),
      note: v.note || '',
    });
    message.success('交付完成，用户端已可见');
    setDeliverOpen(false);
    load();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">订单管理</h2>
          <p className="page-sub">共 {total} 笔订单 · 用户取消记录可在「已取消」或「全部状态」查看</p>
        </div>
        <Space>
          <Select
            value={status}
            style={{ width: 150 }}
            onChange={setStatus}
            options={[
              { label: '进行中（默认）', value: 'ACTIVE' },
              { label: STATUS_TEXT.PENDING, value: 'PENDING' },
              { label: STATUS_TEXT.PAID, value: 'PAID' },
              { label: STATUS_TEXT.DELIVERED, value: 'DELIVERED' },
              { label: STATUS_TEXT.COMPLETED, value: 'COMPLETED' },
              { label: STATUS_TEXT.CANCELLED, value: 'CANCELLED' },
              { label: '已超时', value: 'TIMEOUT' },
              { label: STATUS_TEXT.REFUNDED, value: 'REFUNDED' },
              { label: '全部状态', value: 'ALL' },
            ]}
          />
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="订单号 / 服务名 / 联系方式"
            style={{ width: 240 }}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>
            刷新
          </Button>
        </Space>
      </div>

      <Card bordered={false} className="admin-list-card">
        <div className="admin-mobile-cards">
          {list.map((row) => (
            <div className="admin-mcard" key={row.id}>
              <div className="admin-mcard__head">
                <div className="admin-mcard__title" style={{ fontFamily: 'monospace', fontSize: 13 }}>{row.orderNo}</div>
                <Tag color={STATUS_COLOR[row.status]}>{orderStatusText(row)}</Tag>
              </div>
              <div className="admin-mcard__sub">{row.serviceTitle}</div>
              {row.cancelledAt && <div className="admin-mcard__sub">取消时间：{dayjs(row.cancelledAt).format('YYYY-MM-DD HH:mm:ss')}</div>}
              <div className="admin-mcard__meta">
                <span className="admin-mcard__price">¥{fen(row.amount)}</span>
                <span>{row.deliveryType === 'AUTO' ? '自动交付' : row.deliveryType === 'AI_REPORT' ? 'AI 报告' : '人工交付'}</span>
                <span>{dayjs(row.createdAt).format('MM-DD HH:mm')}</span>
                <span>{row.user?.nickname || '匿名'} · {row.quantity} 件</span>
              </div>
              <div className="admin-mcard__actions">
                <Button size="small" onClick={() => openDetail(row)}>详情</Button>
                {['PAID', 'DELIVERED', 'COMPLETED'].includes(row.status) && (
                  <Button size="small" type="primary" ghost onClick={() => openDeliver(row)}>交付</Button>
                )}
                {['PAID', 'DELIVERED', 'COMPLETED'].includes(row.status) && (
                  <Button size="small" danger onClick={() => Modal.confirm({
                    title: '确认退款？',
                    content: '确认后订单会变为“已退款”。系统不会自动原路退款，请先确认已在支付宝或微信支付商户后台完成退款。',
                    onOk: async () => { await orderApi.refund(row.id); message.success('已退款'); load(); },
                  })}>退款</Button>
                )}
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
          pagination={{
            current: page,
            total,
            pageSize: 10,
            showSizeChanger: false,
            onChange: (p) => load(p),
          }}
          columns={[
            {
              title: '订单号',
              dataIndex: 'orderNo',
              width: 190,
              render: (v: string) => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{v}</span>,
            },
            {
              title: '服务',
              dataIndex: 'serviceTitle',
              render: (v: string, row: OrderRow) => (
                <div>
                  <div>{v}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {row.user?.nickname || '匿名'} · {row.quantity} 件
                  </div>
                </div>
              ),
            },
            {
              title: '金额',
              dataIndex: 'amount',
              width: 100,
              render: (v: number) => <span style={{ color: 'var(--text-accent)' }}>¥{fen(v)}</span>,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (v: string, row: any) => <Tag color={STATUS_COLOR[v]}>{orderStatusText(row)}{row.deletedByUser ? '·买家已删' : ''}</Tag>,
            },
            {
              title: '交付',
              dataIndex: 'deliveryType',
              width: 90,
              render: (v: string) => (v === 'AUTO' ? '自动' : '人工'),
            },
            {
              title: '下单时间',
              dataIndex: 'createdAt',
              width: 150,
              render: (v: string) => dayjs(v).format('MM-DD HH:mm'),
            },
            {
              title: '操作',
              width: 170,
              render: (_: any, row: OrderRow) => (
                <Space>
                  <a onClick={() => openDetail(row)}>详情</a>
                  {['PAID', 'DELIVERED', 'COMPLETED'].includes(row.status) && (
                    <a onClick={() => openDeliver(row)}>交付</a>
                  )}
                  {['PAID', 'DELIVERED', 'COMPLETED'].includes(row.status) && (
                    <a
                      style={{ color: '#ff7875' }}
                      onClick={() =>
                        Modal.confirm({
                          title: '确认退款？',
                          content: '确认后订单会变为“已退款”。系统不会自动原路退款，请先确认已在支付宝或微信支付商户后台完成退款。',
                          onOk: async () => {
                            await orderApi.refund(row.id);
                            message.success('已退款');
                            load();
                          },
                        })
                      }
                    >
                      退款
                    </a>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      {/* 订单详情 */}
      <Drawer title="订单详情" width={600} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="订单号">{detail.orderNo}</Descriptions.Item>
              <Descriptions.Item label="服务">{detail.serviceTitle}</Descriptions.Item>
              <Descriptions.Item label="金额">¥{fen(detail.amount)}</Descriptions.Item>
              <Descriptions.Item label="状态">
                <Tag color={STATUS_COLOR[detail.status]}>{orderStatusText(detail)}</Tag>
              </Descriptions.Item>
              {detail.status === 'CANCELLED' && <Descriptions.Item label="取消原因">{detail.cancelReason === 'USER' ? '用户主动取消（未支付）' : detail.cancelReason === 'TIMEOUT' ? '超过支付时限自动关闭' : '订单已取消'}</Descriptions.Item>}
              {detail.cancelledAt && <Descriptions.Item label="取消时间">{dayjs(detail.cancelledAt).format('YYYY-MM-DD HH:mm:ss')}</Descriptions.Item>}
              <Descriptions.Item label="下单时间">
                {dayjs(detail.createdAt).format('YYYY-MM-DD HH:mm:ss')}
              </Descriptions.Item>
              <Descriptions.Item label="支付时间">
                {detail.paidAt ? dayjs(detail.paidAt).format('YYYY-MM-DD HH:mm:ss') : '未支付'}
              </Descriptions.Item>
              <Descriptions.Item label="买家">
                {detail.user?.nickname} {detail.user?.phone || ''}
              </Descriptions.Item>
              <Descriptions.Item label="联系方式">{detail.contact || '—'}</Descriptions.Item>
              <Descriptions.Item label="备注">{detail.remark || '—'}</Descriptions.Item>
            </Descriptions>
            {detail.status !== 'CANCELLED' && <div style={{ marginTop: 24 }}><OrderDeliveryPanel orderId={detail.id} status={detail.status} /></div>}

            {detail.deliveryContent ? (
              <Card size="small" title="已交付内容" style={{ marginTop: 16 }} bordered={false}>
                <div className="code-block">{JSON.stringify(detail.deliveryContent, null, 2)}</div>
              </Card>
            ) : ['PAID', 'DELIVERED', 'COMPLETED'].includes(detail.status) ? (
              <Alert
                style={{ marginTop: 16 }}
                type="warning"
                showIcon
                message="尚未交付"
                description="该订单已支付但还没有交付记录，可在列表中点「交付」补发。"
              />
            ) : null}

            {detail.payments?.length > 0 && (
              <Card size="small" title="支付流水" style={{ marginTop: 16 }} bordered={false}>
                <div className="code-block">{JSON.stringify(detail.payments, null, 2)}</div>
              </Card>
            )}
          </>
        )}
      </Drawer>

      {/* 人工交付 */}
      <Modal
        title={`人工交付 · ${deliverTarget?.orderNo || ''}`}
        open={deliverOpen}
        onCancel={() => setDeliverOpen(false)}
        onOk={submitDeliver}
        okText="确认交付"
        cancelText="取消"
        width={620}
        okButtonProps={{ icon: <SendOutlined /> }}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="提交后立即生效，买家在小程序「订单详情」即可查看，并会记录查看时间。"
        />
        <Form form={deliverForm} layout="vertical">
          <Form.Item name="title" label="交付标题">
            <Input placeholder={deliverTarget?.serviceTitle} />
          </Form.Item>

          <Form.Item name="type" label="交付类型">
            <Select
              options={[
                { label: '链接 LINK', value: 'LINK' },
                { label: '卡密/提取码 CODE', value: 'CODE' },
                { label: '文件 FILE', value: 'FILE' },
                { label: '文本 TEXT', value: 'TEXT' },
              ]}
            />
          </Form.Item>

          <Form.List name="items">
            {(fields, { add, remove }) => (
              <>
                {fields.map((field) => (
                  <Space key={field.key} align="baseline" style={{ display: 'flex', marginBottom: 8 }}>
                    <Form.Item
                      name={[field.name, 'label']}
                      rules={[{ required: true, message: '标签' }]}
                    >
                      <Input placeholder="标签，如 网盘链接" style={{ width: 160 }} />
                    </Form.Item>
                    <Form.Item
                      name={[field.name, 'value']}
                      rules={[{ required: true, message: '内容' }]}
                    >
                      <Input placeholder="交付内容" style={{ width: 280 }} />
                    </Form.Item>
                    <a onClick={() => remove(field.name)} style={{ color: '#ff7875' }}>
                      删除
                    </a>
                  </Space>
                ))}
                <Button type="dashed" onClick={() => add({ label: '', value: '' })} block>
                  + 添加一条
                </Button>
              </>
            )}
          </Form.List>

          <Form.Item name="note" label="交付说明" style={{ marginTop: 16 }}>
            <Input.TextArea rows={2} placeholder="链接长期有效，如有问题请联系客服" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
