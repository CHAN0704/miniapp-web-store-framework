import { useEffect, useState } from 'react';
import {
  Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Switch, Tag, message,
} from 'antd';
import { PlusOutlined, SortAscendingOutlined } from '@ant-design/icons';
import { categoryApi } from '../services/api';
import OrderEditor from '../components/OrderEditor';
import ImageField from '../components/ImageField';

interface Cat {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  cover: string;
  sort: number;
  status: string;
  serviceCount: number;
}

const ICON_OPTIONS = [
  { label: '服务器 server', value: 'server' },
  { label: '盾牌 shield', value: 'shield' },
  { label: '尺规 ruler', value: 'ruler' },
  { label: '相机 camera', value: 'camera' },
  { label: '书籍 book', value: 'book' },
  { label: '电脑 laptop', value: 'laptop' },
  { label: 'U盘 usb', value: 'usb' },
  { label: '手机 phone', value: 'phone' },
];

export default function Categories() {
  const [list, setList] = useState<Cat[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState<string>();
  const [editing, setEditing] = useState<Cat | null>(null);
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setList(await categoryApi.list());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ sort: 99, status: 'ON', icon: 'server' });
    setOpen(true);
  };

  const openEdit = (row: Cat) => {
    setEditing(row);
    form.setFieldsValue(row);
    setOpen(true);
  };

  const submit = async () => {
    const v = await form.validateFields();
    if (imageBusy || saving) return;
    setSaving(true);
    try {
    if (editing) {
      await categoryApi.update(editing.id, v);
      message.success('已保存');
    } else {
      await categoryApi.create(v);
      message.success('已创建');
    }
    setOpen(false);
    load();
    } finally { setSaving(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">分类管理</h2>
          <p className="page-sub">首页九宫格与分类页的数据源</p>
        </div>
        <Space><Button icon={<SortAscendingOutlined />} onClick={() => setOrderOpen(true)}>拖拽排序</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建分类
        </Button></Space>
      </div>

      <Card bordered={false}>
        <div className="admin-mobile-cards">
          {list.map((row: any) => (
            <div className="admin-mcard" key={row.id}>
              <div className="admin-mcard__head">
                <div className="admin-mcard__title">{row.name}</div>
                <Tag color={row.status === 'ON' ? 'green' : 'default'}>{row.status === 'ON' ? '显示' : '隐藏'}</Tag>
              </div>
              <div className="admin-mcard__meta"><span>排序 {row.sort}</span></div>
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
              title: '分类',
              dataIndex: 'name',
              render: (v: string, row: Cat) => (
                <Space>
                  <Tag color="purple">{row.icon}</Tag>
                  <span style={{ fontWeight: 500 }}>{v}</span>
                </Space>
              ),
            },
            {
              title: '副标题',
              dataIndex: 'subtitle',
              render: (v: string) => (
                <span style={{ whiteSpace: 'pre-line', fontSize: 12, color: 'var(--text-secondary)' }}>{v}</span>
              ),
            },
            { title: '服务数', dataIndex: 'serviceCount', width: 90 },
            { title: '排序', dataIndex: 'sort', width: 80 },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (v: string, row: Cat) => <Switch size="small" checked={v === 'ON'} loading={toggling === row.id} disabled={!!toggling} onChange={async checked => {
                setToggling(row.id);
                try { await categoryApi.update(row.id, { name: row.name, status: checked ? 'ON' : 'OFF' }); await load(); message.success(checked ? '分类已展示' : '分类已隐藏'); }
                finally { setToggling(undefined); }
              }} />,
            },
            {
              title: '操作',
              width: 130,
              render: (_: any, row: Cat) => (
                <Space>
                  <a onClick={() => openEdit(row)}>编辑</a>
                  <Popconfirm
                    title="确认删除？分类下有服务时不可删除"
                    onConfirm={async () => {
                      await categoryApi.remove(row.id);
                      message.success('已删除');
                      load();
                    }}
                  >
                    <a style={{ color: '#ff7875' }}>删除</a>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={editing ? '编辑分类' : '新建分类'}
        open={open}
        onCancel={() => { if (!saving && !imageBusy) setOpen(false); }}
        onOk={submit}
        confirmLoading={saving}
        okButtonProps={{ disabled: imageBusy }}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input placeholder="如：CAD制图" maxLength={20} />
          </Form.Item>
          <Form.Item name="subtitle" label="副标题（回车换行）">
            <Input.TextArea rows={2} placeholder={'工程图纸、三维建模\n图纸优化'} />
          </Form.Item>
          <Form.Item name="icon" label="图标">
            <Select options={ICON_OPTIONS} />
          </Form.Item>
          <Form.Item name="cover" label="卡片图片">
            <ImageField onBusyChange={setImageBusy} />
          </Form.Item>
          <Space size={16} style={{ display: 'flex' }}>
            <Form.Item name="sort" label="排序" style={{ flex: 1 }}>
              <InputNumber style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="status" label="状态" style={{ flex: 1 }}>
              <Select
                options={[
                  { label: '启用', value: 'ON' },
                  { label: '停用', value: 'OFF' },
                ]}
              />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
      <OrderEditor open={orderOpen} kind="categories" onClose={() => setOrderOpen(false)} onSaved={() => { void load(); }} />
    </>
  );
}
