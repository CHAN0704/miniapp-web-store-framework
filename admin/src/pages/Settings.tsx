import { useEffect, useState } from 'react';
import { Button, Card, Form, Input, Switch, Divider, message, Spin, Alert, Space } from 'antd';
import { SaveOutlined, ReloadOutlined } from '@ant-design/icons';
import { settingApi } from '../services/api';
import PhoneSecurity from '../components/PhoneSecurity';

const { TextArea } = Input;

export default function Settings() {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const s = await settingApi.get();
      form.setFieldsValue({
        siteName: s['site.name'] || '',
        slogan: s['site.slogan'] || '',
        subSlogan: s['site.subSlogan'] || '',
        notice: s['site.notice'] || '',
        wechat: s['service.wechat'] || '',
        phone: s['service.phone'] || '',
        hours: s['service.hours'] || '',
        copyDownloadLink: s['delivery.copyDownloadLink'] === '1',
        payWechat: s['pay.wechat'] !== '0',
        payAlipay: s['pay.alipay'] !== '0',
        payBalance: s['pay.balance'] !== '0',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      await settingApi.update({
        'site.name': v.siteName || '',
        'site.slogan': v.slogan || '',
        'site.subSlogan': v.subSlogan || '',
        'site.notice': v.notice || '',
        'service.wechat': v.wechat || '',
        'service.phone': v.phone || '',
        'service.hours': v.hours || '',
        'delivery.copyDownloadLink': v.copyDownloadLink ? '1' : '0',
        'pay.wechat': v.payWechat ? '1' : '0',
        'pay.alipay': v.payAlipay ? '1' : '0',
        'pay.balance': v.payBalance ? '1' : '0',
      });
      message.success('已保存');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">系统设置</h2>
          <p className="page-sub">小程序首页文案、客服信息与支付开关</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>
            重新加载
          </Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            保存
          </Button>
        </Space>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      ) : (
        <Card bordered={false}>
          <Form form={form} layout="vertical">
            <Divider orientation="left" style={{ fontSize: 13 }}>
              站点信息
            </Divider>

            <Form.Item name="siteName" label="站点名称">
              <Input placeholder="数字商店示例" />
            </Form.Item>

            <Form.Item name="slogan" label="首页主标语（回车换行）">
              <TextArea rows={2} placeholder={'用数字的力量\n创造更多可能'} />
            </Form.Item>

            <Form.Item name="subSlogan" label="副标语">
              <Input placeholder="专业 · 高效 · 定制化" />
            </Form.Item>

            <Form.Item name="notice" label="首页底部提示 / 公告">
              <Input placeholder="新用户下单立减 10 元..." />
            </Form.Item>

            <Divider orientation="left" style={{ fontSize: 13 }}>
              客服信息
            </Divider>

            <Form.Item name="wechat" label="客服微信">
              <Input placeholder="demo_store-service" />
            </Form.Item>

            <Form.Item name="phone" label="客服电话">
              <Input placeholder="400-000-0000" />
            </Form.Item>

            <Form.Item name="hours" label="服务时间">
              <Input placeholder="周一至周日 09:00 - 22:00" />
            </Form.Item>

            <Divider orientation="left" style={{ fontSize: 13 }}>
              文件交付
            </Divider>
            <Form.Item name="copyDownloadLink" label="显示复制下载链接" valuePropName="checked" extra="默认直接下载和打开文件；开启后，订单交付内容额外显示复制下载链接按钮。外部链接类型仍可复制。">
              <Switch />
            </Form.Item>
            <Divider orientation="left" style={{ fontSize: 13 }}>
              支付方式开关
            </Divider>

            <Space size={40}>
              <Form.Item name="payWechat" label="微信支付" valuePropName="checked">
                <Switch />
              </Form.Item>
              <Form.Item name="payAlipay" label="支付宝" valuePropName="checked">
                <Switch />
              </Form.Item>
              <Form.Item name="payBalance" label="余额支付" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Space>

            <Alert
              style={{ marginTop: 8 }}
              type="warning"
              showIcon
              message="在线支付按商户配置启用"
              description="网站支付宝由服务端商户配置启用；小程序使用独立配置的官方虚拟支付及已发布的商品道具。生产环境不允许 Mock 支付。"
            />
          </Form>
        </Card>
      )}
      <PhoneSecurity />
    </>
  );
}
