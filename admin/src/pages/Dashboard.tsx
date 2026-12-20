import { useEffect, useState } from 'react';
import { Card, Col, Row, Table, Tag, Spin, Empty, Progress } from 'antd';
import { statsApi } from '../services/api';
import { fen } from '../utils';

interface Stat {
  visitors?: { todayGuestIps: number; totalGuestIps: number; todayViews: number; todayGuestViews: number; startedAt: string | null; trend: { date: string; guestIps: number; guestViews: number }[] };
  todayOrders: number;
  todayPaidCount: number;
  todayRevenue: number;
  pendingDelivery: number;
  totalUsers: number;
  totalServices: number;
  totalRevenue: number;
  totalPaidOrders: number;
  trend: { date: string; amount: number; count: number }[];
  topServices: { id: string; title: string; sales: number; price: number }[];
}

export default function Dashboard() {
  const [data, setData] = useState<Stat | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    statsApi
      .get()
      .then(setData)
      .catch(() => null)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    );
  }

  const trend = data?.trend || [];
  const maxAmount = Math.max(1, ...trend.map((t) => t.amount));

  const cards = [
    { label: '今日营收', value: `¥${fen(data?.todayRevenue || 0)}`, hint: `今日成交 ${data?.todayPaidCount || 0} 单` },
    { label: '今日订单', value: data?.todayOrders || 0, hint: '含未支付订单' },
    { label: '待人工交付', value: data?.pendingDelivery || 0, hint: '已付款等待处理' },
    { label: '累计营收', value: `¥${fen(data?.totalRevenue || 0)}`, hint: `累计 ${data?.totalPaidOrders || 0} 单` },
    { label: '在售服务', value: data?.totalServices || 0, hint: '状态为「在售」' },
    { label: '用户总数', value: data?.totalUsers || 0, hint: '不含管理员' },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">数据看板</h2>
          <p className="page-sub">实时概览店铺经营情况</p>
        </div>
      </div>

      <Row gutter={[16, 16]}>
        {cards.map((c) => (
          <Col xs={24} sm={12} lg={8} xl={4} key={c.label}>
            <div className="stat-card">
              <div className="stat-card__glow" />
              <div className="stat-card__label">{c.label}</div>
              <div className="stat-card__value">{c.value}</div>
              <div className="stat-card__hint">{c.hint}</div>
            </div>
          </Col>
        ))}
      </Row>

      <Card title="网站游客访问统计" bordered={false} style={{ marginTop: 16 }} extra={<a onClick={() => statsApi.get().then(setData)}>刷新统计</a>}>
        <Row gutter={[16, 16]}>
          {[{ label: '今日游客独立 IP', value: data?.visitors?.todayGuestIps || 0 }, { label: '累计游客独立 IP', value: data?.visitors?.totalGuestIps || 0 }, { label: '今日游客浏览量', value: data?.visitors?.todayGuestViews || 0 }, { label: '今日网站浏览量', value: data?.visitors?.todayViews || 0 }].map(item => <Col xs={12} lg={6} key={item.label}><div className="stat-card"><div className="stat-card__label">{item.label}</div><div className="stat-card__value">{item.value}</div></div></Col>)}
        </Row>
        <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>游客指访问时未登录的访客；北京时间按天去重，累计跨天去重。同一 IP 可被多人共用，不等于实际人数。仅统计网站页面访问，不含小程序、图片请求和后台接口。统计从本功能上线后开始。</p>
        <Table size="small" pagination={false} rowKey="date" dataSource={data?.visitors?.trend || []} columns={[{ title: '日期（北京时间）', dataIndex: 'date' }, { title: '游客独立 IP', dataIndex: 'guestIps' }, { title: '游客浏览量', dataIndex: 'guestViews' }]} />
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={14}>
          <Card title="近 7 天成交趋势" bordered={false}>
            {trend.length === 0 ? (
              <Empty description="暂无数据" style={{ padding: 40 }} />
            ) : (
              <>
                <div className="trend">
                  {trend.map((t) => (
                    <div className="trend__col" key={t.date}>
                      <div
                        className="trend__bar"
                        style={{ height: `${Math.max(4, (t.amount / maxAmount) * 130)}px` }}
                        title={`¥${fen(t.amount)} / ${t.count} 单`}
                      />
                      <span className="trend__label">{t.date}</span>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
                  柱高代表当日成交金额，悬停可查看明细
                </div>
              </>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card title="热销服务 Top 5" bordered={false}>
            {data?.topServices?.length ? (
              <Table
                size="small"
                pagination={false}
                rowKey="id"
                dataSource={data.topServices}
                columns={[
                  { title: '服务', dataIndex: 'title', ellipsis: true },
                  {
                    title: '已售',
                    dataIndex: 'sales',
                    width: 80,
                    render: (v: number) => <Tag color="purple">{v}</Tag>,
                  },
                  {
                    title: '价格',
                    dataIndex: 'price',
                    width: 90,
                    render: (v: number) => `¥${fen(v)}`,
                  },
                ]}
              />
            ) : (
              <Empty description="暂无数据" />
            )}
          </Card>
        </Col>
      </Row>

      <Row style={{ marginTop: 16 }}>
        <Col span={24}>
          <Card title="交付健康度" bordered={false}>
            <Row gutter={24}>
              <Col span={12}>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  待人工交付占比
                </div>
                <Progress
                  percent={Math.min(
                    100,
                    Math.round(
                      ((data?.pendingDelivery || 0) / Math.max(1, data?.totalPaidOrders || 1)) * 1000,
                    ) / 10,
                  )}
                  strokeColor="#8B5CF6"
                />
              </Col>
              <Col span={12}>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  自动发货覆盖
                </div>
                <Progress percent={100} strokeColor="#22C55E" format={() => '已启用'} />
              </Col>
            </Row>
          </Card>
        </Col>
      </Row>
    </>
  );
}
