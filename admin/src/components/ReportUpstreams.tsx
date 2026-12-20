import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Form, Input, InputNumber, Popconfirm, Row, Space, Spin, Switch, Tag, message } from 'antd';
import { ReloadOutlined, SwapOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { http } from '../services/http';

type SlotName = 'primary' | 'backup';
interface Slot {
  enabled: boolean; baseUrl: string; apiKey?: string; model: string; imageModel: string;
  timeoutSeconds: number; hasKey?: boolean; temporarilyUnavailable?: boolean;
  lastTest?: { ok: boolean; latencyMs: number; message: string; checkedAt: string };
}
interface Settings { autoFailover: boolean; failoverAfterSeconds: number; primary: Slot; backup: Slot; encryptionReady: boolean; configurationError: boolean; lastUsed?: { slot: SlotName; at: string } }

export default function ReportUpstreams() {
  const [form] = Form.useForm();
  const [settings, setSettings] = useState<Settings>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<SlotName>();
  const [results, setResults] = useState<Partial<Record<SlotName, Slot['lastTest']>>>({});
  const update = (data: Settings) => {
    setSettings(data);
    form.setFieldsValue({ autoFailover: data.autoFailover, failoverAfterSeconds: data.failoverAfterSeconds, primary: { ...data.primary, apiKey: '' }, backup: { ...data.backup, apiKey: '' } });
    setResults({ primary: data.primary.lastTest, backup: data.backup.lastTest });
  };
  const load = async () => {
    setLoading(true);
    try { update(await http.get<any, Settings>('/admin/reports/upstreams')); }
    catch { /* Shared request handler displays failure. */ }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const slotValue = (slot: SlotName) => {
    const value = form.getFieldValue(slot);
    return { enabled: !!value.enabled, baseUrl: value.baseUrl || '', apiKey: value.apiKey || '', model: value.model || '', imageModel: value.imageModel || '', timeoutSeconds: value.timeoutSeconds };
  };
  const save = async () => {
    try {
      await form.validateFields(); setSaving(true);
      const data = await http.put<any, Settings>('/admin/reports/upstreams', { autoFailover: !!form.getFieldValue('autoFailover'), failoverAfterSeconds: form.getFieldValue('failoverAfterSeconds'), primary: slotValue('primary'), backup: slotValue('backup') });
      update(data); message.success('主备上游已保存，之后的请求立即使用新配置');
    } catch { /* Shared request handler and form show errors. */ }
    finally { setSaving(false); }
  };
  const test = async (slot: SlotName) => {
    try {
      await form.validateFields([[slot, 'baseUrl'], [slot, 'model'], [slot, 'imageModel'], [slot, 'timeoutSeconds']]);
      setTesting(slot);
      const data = await http.post<any, NonNullable<Slot['lastTest']>>('/admin/reports/upstreams/test', { slot, settings: slotValue(slot) }, { timeout: 35000 });
      setResults(v => ({ ...v, [slot]: data }));
    } catch { /* Shared request handler displays failure. */ }
    finally { setTesting(undefined); }
  };
  const swap = async () => {
    setSaving(true);
    try { update(await http.post<any, Settings>('/admin/reports/upstreams/swap')); message.success('已交换主用与备用服务'); }
    catch { /* Shared request handler displays failure. */ }
    finally { setSaving(false); }
  };
  if (loading) return <Spin />;
  if (!settings) return <Button onClick={load}>重新加载上游配置</Button>;
  return <Space direction="vertical" size={18} style={{ width: '100%' }}>
    <Alert type="info" showIcon message="主用异常时自动尝试备用服务" description="支持兼容 Responses API 的服务商。每家可填写各自的模型名称。连接失败、超时、鉴权失败或限流时切换；安全拒绝不会触发绕过。连接测试仅发送固定测试文字，可能消耗少量接口额度，不包含客户资料。封面使用同一家服务商的 images/generations 接口，需支持返回 base64 图片。" />
    {(!settings.encryptionReady || settings.configurationError) && <Alert type="error" showIcon message={settings.configurationError ? '已存配置无法解密，请重新填写完整密钥并保存，或联系服务器维护人员' : '服务器尚未配置专用加密密钥，暂时不能保存上游设置'} />}
    <Form form={form} layout="vertical" onValuesChange={changed => {
      setResults(previous => ({ ...previous, ...(changed.primary ? { primary: undefined } : {}), ...(changed.backup ? { backup: undefined } : {}) }));
    }}>
      <Form.Item name="autoFailover" label="自动故障切换" valuePropName="checked" extra="需要先填写并启用备用服务。主用失败后短暂避让约 60 秒；之后的新请求会重新尝试主用服务。保存或交换配置会清除避让状态。"><Switch /></Form.Item>
      <Form.Item name="failoverAfterSeconds" label="主用延迟切换阈值（秒）" rules={[{ required: true }]} extra="主用超过这个时间仍未完成响应，就中止等待并尝试备用；连接本身最多等待 8 秒。报告生成本来需要时间，建议先使用 60 秒，阈值过短可能导致重复生成和额外接口费用。"><InputNumber min={15} max={180} precision={0} /></Form.Item>
      <Row gutter={[18, 18]}>
        {(['primary', 'backup'] as SlotName[]).map(slot => <Col xs={24} xl={12} key={slot}><Card title={slot === 'primary' ? '主用服务' : '备用服务'} extra={<Tag color={settings[slot].hasKey ? 'green' : 'default'}>{settings[slot].hasKey ? '已有密钥' : '未配置密钥'}</Tag>}>
          <Form.Item name={[slot, 'enabled']} label="启用此服务" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name={[slot, 'baseUrl']} label="API Base URL" extra="填写带版本路径的地址；只填域名时自动补 /v1。更换地址请同时重新填入对应密钥。"><Input placeholder="https://你的服务商/v1" maxLength={300} autoComplete="off" /></Form.Item>
          <Form.Item name={[slot, 'apiKey']} label="API Key" extra="已存密钥以掩码显示，留空保留原密钥。密钥加密保存在服务器，接口不会返回原文。"><Input.Password placeholder={settings[slot].hasKey ? '••••••••（留空保留）' : '填写该服务商 API Key'} maxLength={500} autoComplete="new-password" /></Form.Item>
          <Form.Item name={[slot, 'model']} label="报告与安全检查模型"><Input maxLength={100} placeholder="服务商支持的 Responses 模型名称" /></Form.Item>
          <Form.Item name={[slot, 'imageModel']} label="封面图片模型"><Input maxLength={100} placeholder="gpt-image-2" /></Form.Item>
          <Form.Item name={[slot, 'timeoutSeconds']} label="单次请求超时（秒）" rules={[{ required: true }]} extra="HTTPS 连接最多等待 8 秒；生成请求按此上限等待。生成已发出后重试，服务商可能仍计费。"><InputNumber min={30} max={300} precision={0} /></Form.Item>
          <Button icon={<ThunderboltOutlined />} loading={testing === slot} disabled={!!testing || saving} onClick={() => test(slot)}>测试连接与模型</Button>
          {results[slot] && <Alert style={{ marginTop: 14 }} type={results[slot]?.ok ? 'success' : 'warning'} showIcon message={results[slot]?.message} description={`完整 JSON 请求耗时 ${results[slot]?.latencyMs} ms；仅验证报告接口，未测试图片生成。${new Date(results[slot]!.checkedAt).toLocaleString()}`} />}
        </Card></Col>)}
      </Row>
      <Space style={{ marginTop: 18 }} wrap>
        <Button type="primary" onClick={save} loading={saving} disabled={!!testing || !settings.encryptionReady}>保存并生效</Button>
        <Popconfirm title="交换已保存的主用与备用服务？" description="未保存的表单修改会被覆盖。" onConfirm={swap} okText="交换" cancelText="取消"><Button icon={<SwapOutlined />} disabled={saving || !!testing || !settings.backup.enabled || !settings.backup.hasKey}>将备用设为主用</Button></Popconfirm>
        <Button icon={<ReloadOutlined />} onClick={load} disabled={saving || !!testing}>刷新已保存配置</Button>
      </Space>
    </Form>
    {settings.lastUsed && <Alert type="success" message={`最近成功请求使用${settings.lastUsed.slot === 'primary' ? '主用' : '备用'}服务 · ${new Date(settings.lastUsed.at).toLocaleString()}`} />}
    <Alert type="warning" showIcon message="上游切换可能将报告资料发送给备用服务商" description="请仅配置你有权使用、已核实数据处理规则的服务商，并保持客户资料处理告知与实际使用一致。备用服务也故障时，任务仍会失败并保留记录；主备机制不能保证永不中断。" />
  </Space>;
}
