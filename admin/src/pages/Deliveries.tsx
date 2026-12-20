import { useEffect, useState } from 'react';
import {
  Button, Card, Form, Input, Modal, Select, Space, Table, Tag, message, Alert, Empty,
} from 'antd';
import { SendOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { orderApi } from '../services/api';
import { fen } from '../utils';

interface Pending {
  id: string;
  orderNo: string;
  serviceTitle: string;
  amount: number;
  paidAt: string;
  contact: string;
  remark: string;
  user?: { nickname: string; phone: string };
}

export default function Deliveries() {
  const [list, setList] = useState<Pending[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<Pending | null>(null);
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setList(await orderApi.pending());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openDeliver = (row: Pending) => {
    setTarget(row);
    form.resetFields();
    form.setFieldsValue({ type: 'LINK', items: [{ label: '网盘链接', value: '' }], note: '' });
    setOpen(true);
  };

  const submit = async () => {
    const v = await form.validateFields();
    await orderApi.deliver(target!.id, {
      type: v.type,
      title: v.title || target!.serviceTitle,
      items: (v.items || []).filter((i: any) => i?.label && i?.value),
      note: v.note || '',
    });
    message.success('已交付');
    setOpen(false);
    load();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">交付管理</h2>
          <p className="page-sub">已付款但未交付的人工订单，共 {list.length} 单</p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={load}>
          刷新
        </Button>
      </div>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="自动发货的服务在支付成功后会立即发放，不会出现在这里。此队列只包含需要人工处理的订单。"
      />

      <Card bordered={false}>
        {list.length === 0 && !loading ? (
          <Empty description="没有待交付订单，一切正常" style={{ padding: 60 }} />
        ) : (
          <>
          <div className="admin-mobile-cards">
            {list.map((row: any) => (
              <div className="admin-mcard" key={row.id}>
                <div className="admin-mcard__head">
                  <div className="admin-mcard__title">{row.orderNo || row.serviceTitle}</div>
                  <Tag>{row.status}</Tag>
                </div>
                <div className="admin-mcard__sub">{row.serviceTitle}</div>
                <div className="admin-mcard__meta"><span>¥{((row.amount||0)/100).toFixed(2)}</span><span>{row.contact || ''}</span></div>
                <div className="admin-mcard__actions">
                  <Button type="primary" size="small" onClick={() => openDeliver(row)}>交付</Button>
                </div>
              </div>
            ))}
          </div>
          <Table
            className="admin-desktop-table"
            rowKey="id"
            loading={loading}
            dataSource={list}
            pagination={false}
            columns={[
              {
                title: '订单号',
                dataIndex: 'orderNo',
                width: 190,
                render: (v: string) => (
                  <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{v}</span>
                ),
              },
              {
                title: '服务',
                dataIndex: 'serviceTitle',
                render: (v: string, row: Pending) => (
                  <div>
                    <div>{v}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {row.user?.nickname} {row.user?.phone || ''}
                    </div>
                  </div>
                ),
              },
              {
                title: '金额',
                dataIndex: 'amount',
                width: 100,
                render: (v: number) => <Tag color="purple">¥{fen(v)}</Tag>,
              },
              {
                title: '用户联系方式',
                dataIndex: 'contact',
                width: 170,
                render: (v: string) => v || <span style={{ color: 'var(--text-muted)' }}>未填写</span>,
              },
              {
                title: '支付时间',
                dataIndex: 'paidAt',
                width: 150,
                render: (v: string) => (v ? dayjs(v).format('MM-DD HH:mm') : '—'),
              },
              {
                title: '操作',
                width: 110,
                render: (_: any, row: Pending) => (
                  <Button type="primary" size="small" icon={<SendOutlined />} onClick={() => openDeliver(row)}>
                    交付
                  </Button>
                ),
              },
            ]}
          />
          </>
        )}
      </Card>

      <Modal
        title={`交付 · ${target?.orderNo || ''}`}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={submit}
        okText="确认交付"
        cancelText="取消"
        width={620}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="title" label="交付标题">
            <Input placeholder={target?.serviceTitle} />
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
                    <Form.Item name={[field.name, 'label']} rules={[{ required: true }]}>
                      <Input placeholder="标签" style={{ width: 160 }} />
                    </Form.Item>
                    <Form.Item name={[field.name, 'value']} rules={[{ required: true }]}>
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
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
