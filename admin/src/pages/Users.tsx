import { useEffect, useState } from 'react';
import { Avatar, Button, Card, Input, Space, Table, Tag, message } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { userApi } from '../services/api';
import { fen } from '../utils';

interface UserRow {
  id: string;
  username?: string;
  email?: string;
  nickname: string;
  avatar: string;
  phone: string;
  status: string;
  balance: number;
  createdAt: string;
  _count: { orders: number };
}

export default function Users() {
  const [list, setList] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await userApi.list({ page: p, pageSize: 10, keyword });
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
  }, [keyword]);

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">用户管理</h2>
          <p className="page-sub">共 {total} 位买家</p>
        </div>
        <Space>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="用户名 / 邮箱 / 昵称 / 手机号"
            style={{ width: 240 }}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>
            刷新
          </Button>
        </Space>
      </div>

      <Card bordered={false}>
        <div className="admin-mobile-cards">{list.map((row: any) => (
            <div className="admin-mcard" key={row.id}>
              <div className="admin-mcard__head"><div className="admin-mcard__title">{row.nickname || row.phone || row.id?.slice?.(-8)}</div><Tag color={row.status==='BANNED'?'red':'green'}>{row.status==='BANNED'?'已封禁':'正常'}</Tag></div>
              <div className="admin-mcard__meta"><span>{row.phone || '未绑定手机'}</span><span>{row.role || 'USER'}</span><span>余额 ¥{((row.balance||0)/100).toFixed(2)}</span></div>
            </div>
          ))}</div>
        <Table className="admin-desktop-table"
          rowKey="id"
          scroll={{ x: 1050 }}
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
              title: '用户',
              dataIndex: 'nickname',
              render: (v: string, row: UserRow) => (
                <Space>
                  <Avatar src={row.avatar || undefined} size={32}>
                    {(v || 'U').slice(0, 1)}
                  </Avatar>
                  <div>
                    <div>{v || '未命名'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {row.id.slice(-10).toUpperCase()}
                    </div>
                  </div>
                </Space>
              ),
            },
            {
              title: '用户名', dataIndex: 'username', width: 150, render: (v: string) => v || '未设置',
            },
            {
              title: '注册邮箱', dataIndex: 'email', width: 240, render: (v: string) => v || '未绑定（旧账号）',
            },
            {
              title: '手机号',
              dataIndex: 'phone',
              width: 140,
              render: (v: string) => v || <span style={{ color: 'var(--text-muted)' }}>—</span>,
            },
            { title: '订单数', dataIndex: ['_count', 'orders'], width: 90 },
            {
              title: '余额',
              dataIndex: 'balance',
              width: 100,
              render: (v: number) => `¥${fen(v)}`,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (v: string) =>
                v === 'ACTIVE' ? <Tag color="green">正常</Tag> : <Tag color="red">已封禁</Tag>,
            },
            {
              title: '注册时间',
              dataIndex: 'createdAt',
              width: 140,
              render: (v: string) => dayjs(v).format('YYYY-MM-DD'),
            },
            {
              title: '操作',
              width: 100,
              render: (_: any, row: UserRow) => (
                <a
                  style={{ color: row.status === 'ACTIVE' ? '#ff7875' : '#52c41a' }}
                  onClick={async () => {
                    await userApi.setStatus(row.id, row.status === 'ACTIVE' ? 'BANNED' : 'ACTIVE');
                    message.success('已更新');
                    load();
                  }}
                >
                  {row.status === 'ACTIVE' ? '封禁' : '解封'}
                </a>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}
