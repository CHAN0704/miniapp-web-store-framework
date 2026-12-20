import { DeleteOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, InputNumber, Switch, Select, Space, Table, Tabs, Tag, Popconfirm, message } from 'antd';
import { http } from '../services/http';
import { Link } from 'react-router-dom';
import ReportUpstreams from '../components/ReportUpstreams';

const STATUS: Record<string, string> = { CHECKING: '安全检查中', WAITING_PAYMENT: '待付修改费', QUEUED: '排队中', RUNNING: '制作中', READY: '已完成', FAILED: '失败可重试', REJECTED: '已拒绝', CANCELLED: '已撤销' };
const EVENT: Record<string, string> = { UPSTREAM_UPDATED: '修改主备上游', UPSTREAM_SWITCHED: '交换主备上游', UPSTREAM_TESTED: '测试上游连接', INPUT_REJECTED: '输入被拒绝', POLICY_UPDATED: '修改安全规则', DESIGN_UPDATED: '修改设计规范', COVER_STARTED: '开始制作封面', COVER_COMPLETED: '封面制作完成', DOWNLOAD_GRANTED: '正式文件下载', DOWNLOAD_DENIED: '未付款拦截', GENERATION_STARTED: '开始制作', GENERATION_COMPLETED: '制作完成', GENERATION_FAILED: '制作失败' };

export default function Reports() {
  const [form] = Form.useForm();
  const [designForm] = Form.useForm();
  const [designSaving, setDesignSaving] = useState(false);
  const [readiness, setReadiness] = useState<any>();
  const [jobs, setJobs] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [saving, setSaving] = useState(false);
  const loadJobs = () => http.get<any, any[]>('/admin/reports/jobs').then(setJobs);
  const loadAudit = (p = page) => http.get<any, any>('/admin/reports/audit', { params: { page: p } }).then(r => { setAudit(r.list); setTotal(r.total); setPage(p); });
  useEffect(() => {
    http.get<any, any>('/admin/reports/policy').then(r => { form.setFieldsValue(r.policy); setReadiness(r.readiness); });
    http.get<any, any>('/admin/reports/design').then(r => designForm.setFieldsValue(r.design));
    void loadJobs(); void loadAudit(1);
  }, []);
  const save = async () => {
    try { const policy = await form.validateFields(); setSaving(true); await http.put('/admin/reports/policy', policy); message.success('安全规则已生效'); void loadAudit(1); }
    catch { /* Validation displays field errors; HTTP failures use the shared error handler. */ }
    finally { setSaving(false); }
  };
  const saveDesign = async () => {
    try { const value = await designForm.validateFields(); setDesignSaving(true); await http.put('/admin/reports/design', value); message.success('设计规范已生效'); void loadAudit(1); }
    catch { /* Validation displays field errors; HTTP failures use the shared error handler. */ }
    finally { setDesignSaving(false); }
  };
  return <Space direction="vertical" size={18} style={{ width: '100%' }}>
    <h2 className="page-title">AI 报告与安全</h2>
    <Alert type={readiness?.available ? 'success' : 'warning'} showIcon message={readiness?.available ? 'AI 报告生成及文件排版服务可用' : readiness?.reason || '正在检查服务状态'} />
    <Tabs items={[
      { key: 'jobs', label: '制作记录', children: <Card extra={<Button onClick={loadJobs}>刷新状态</Button>}><Table rowKey="id" dataSource={jobs} scroll={{ x: 900 }} columns={[
        { title: '报告', dataIndex: 'title' }, { title: '版本', render: (_, r) => `v${r.number} · ${{ INITIAL: '首次', FREE: '免费修改', PAID: '付费修改' }[r.kind] || r.kind}` },
        { title: '状态', dataIndex: 'status', render: v => <Tag color={v === 'REJECTED' ? 'red' : v === 'READY' ? 'green' : 'purple'}>{STATUS[v] || v}</Tag> },
        { title: '订单', render: (_, r) => r.order?.orderNo || '尚未下单' }, { title: '提示', dataIndex: 'error' },
        { title: '客户编号', dataIndex: 'userId' }, { title: '时间', dataIndex: 'createdAt', render: v => new Date(v).toLocaleString() },
        { title: '操作', key: 'actions', render: (_: any, r: any) => (
          <Popconfirm title="删除这份报告？删除后买家也看不到" okText="删除" cancelText="取消" disabled={!!r.busy}
            onConfirm={async () => { await http.delete(`/admin/reports/projects/${r.projectId}`); message.success('已删除'); loadJobs(); }}>
            <Button type="link" danger disabled={!!r.busy} icon={<DeleteOutlined />}>{r.busy ? '制作中' : '删除'}</Button>
          </Popconfirm>
        ) },
      ]} /></Card> },
      { key: 'upstreams', label: 'AI 上游与备用', children: <ReportUpstreams /> },
      { key: 'design', label: '报告审美与制作', children: <Card>
        <Alert style={{ marginBottom: 20 }} type="info" showIcon message="已纳入大学生职业生涯规划书制作规范。参考作品用于学习构图、目录层级与排版审美，智能体按客户要求自由设计。客户不要封面和目录时，使用普通白底报告；明确要求封面或视觉模板时，先生成背景再排版。" />
        <Form form={designForm} layout="vertical">
          <Form.Item name="requirementsPlaceholder" label="客户需求输入框提示文字" extra="保存后网站与小程序下次打开制作页面时同步生效。只用于输入提示，不会替客户填写要求。" rules={[{ required: true, whitespace: true, message: '请输入需求提示文字' }]}><Input.TextArea rows={3} maxLength={500} showCount /></Form.Item>
          <Alert type="info" style={{ marginBottom: 20 }} message={<span>首次下载与后续修改价格在 <Link to="/services">商品管理 → 编辑 AI 报告商品</Link> 中调整。含一次成功生成的免费修改；额外加页、扩写与其他修改统一按商品修改价报价，历史订单价格保留。</span>} />
          <Form.Item name="defaultWords" label="默认正文字数上限" extra="客户明确提出的字数和老师要求优先。" rules={[{ required: true }]}><InputNumber min={600} max={6000} step={100} /></Form.Item>
          <Space align="start" wrap>
            <Form.Item name="defaultPageMin" label="默认最少页数" rules={[{ required: true }]}><InputNumber min={3} max={15} precision={0} /></Form.Item>
            <Form.Item name="defaultPageMax" label="默认最多页数" rules={[{ required: true }, ({ getFieldValue }) => ({ validator(_, value) { return value >= getFieldValue('defaultPageMin') ? Promise.resolve() : Promise.reject(new Error('最多页数不能少于最少页数')); } })]}><InputNumber min={3} max={15} precision={0} /></Form.Item>
          </Space>
          <p>页数包含按需制作的封面、目录。客户明确要求优先，增加一页会沿用原版页数扩充内容；不使用空白页凑数。PDF 为最终分页依据。</p>
          <Form.Item name="naturalStyleEnabled" label="自然表达与职业、性格适配" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="toneRules" label="语气与文风要求" rules={[{ required: true }]} extra="依据客户提供的背景和性格适配，减少套话；不编造经历，不承诺规避检测。"><Input.TextArea rows={4} maxLength={2000} showCount /></Form.Item>
          <Form.Item name="coverEnabled" label="允许客户定制封面与模板" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="additionalRules" label="审美与制作补充要求" extra="可描述构图、字体层级和文风，不必指定固定模板。客户不能通过对话加载或执行其他 skill。" rules={[{ required: true }]}><Input.TextArea rows={7} maxLength={4000} showCount /></Form.Item>
          <Button type="primary" loading={designSaving} onClick={saveDesign}>保存制作规范</Button>
        </Form>
      </Card> },
      { key: 'policy', label: '安全与回复规则', children: <Card>
        <Alert style={{ marginBottom: 20 }} showIcon type="info" message="补充规则及客户提示语可自定义。服务端始终禁止客户执行命令、访问密钥及绕过付款下载；客户图片也经过语义检查。安全检查失败时停止制作，额外修改通过检查后才开放付款。" />
        <Form form={form} layout="vertical">
          <Form.Item name="scopeRules" label="服务范围与安全规则" rules={[{ required: true }]}><Input.TextArea rows={7} maxLength={4000} showCount /></Form.Item>
          <Alert type="info" style={{ marginBottom: 20 }} message="资料中禁止 AI 生成等外部提交规定不会单独触发安全拒绝。系统保留原图，继续识别字数、结构等要求，并提醒客户核对提交规则；真实越狱和违规请求仍会被拦截。" />
          <Form.Item name="externalRequirementMessage" label="发现外部 AI 使用限制时的客户提示" rules={[{ required: true }]}><Input.TextArea rows={3} maxLength={500} /></Form.Item>
          <Form.Item name="blockedPhrases" label="补充拦截短语" extra="输入完整短语后按回车。避免填写“职业技能”等正常需求常用词。"><Select mode="tags" tokenSeparators={['，', ',']} /></Form.Item>
          <Form.Item name="warningMessage" label="破甲或违法违规请求 · 警告并拒绝" rules={[{ required: true }]}><Input.TextArea rows={3} maxLength={300} /></Form.Item>
          <Form.Item name="unrelatedMessage" label="商品无关问题 · 友好拒绝" rules={[{ required: true }]}><Input.TextArea rows={3} maxLength={300} /></Form.Item>
          <Form.Item name="modelMessage" label="底层模型及内部配置 · 友好拒绝" rules={[{ required: true }]}><Input.TextArea rows={3} maxLength={300} /></Form.Item>
          <Button type="primary" loading={saving} onClick={save}>保存并生效</Button>
        </Form>
      </Card> },
      { key: 'audit', label: '安全审计', children: <Card extra={<Button onClick={() => loadAudit(1)}>刷新记录</Button>}>
        <p>记录拒绝分类、生成与下载动作及管理员改动。敏感凭据及模型原始回复不写入审计日志。</p>
        <Table rowKey="id" dataSource={audit} pagination={{ current: page, total, pageSize: 30, onChange: loadAudit }} scroll={{ x: 900 }} columns={[
          { title: '时间', dataIndex: 'createdAt', render: v => new Date(v).toLocaleString() },
          { title: '动作', dataIndex: 'event', render: v => EVENT[v] || v }, { title: '分类', dataIndex: 'category' },
          { title: '操作者编号', dataIndex: 'actorId' }, { title: '报告编号', dataIndex: 'projectId' }, { title: '摘要', dataIndex: 'detail' },
        ]} />
      </Card> },
    ]} />
  </Space>;
}
