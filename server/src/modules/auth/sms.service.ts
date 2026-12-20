import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Dysmsapi20170525, { SendSmsRequest } from '@alicloud/dysmsapi20170525';
import * as OpenApi from '@alicloud/openapi-client';
import * as Util from '@alicloud/tea-util';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  constructor(private readonly config: ConfigService) {}

  private get accessKeyId() {
    return (this.config.get<string>('ALIYUN_SMS_ACCESS_KEY_ID') || this.config.get<string>('SMS_ACCESS_KEY_ID') || '').trim();
  }
  private get accessKeySecret() {
    return (this.config.get<string>('ALIYUN_SMS_ACCESS_KEY_SECRET') || this.config.get<string>('SMS_ACCESS_KEY_SECRET') || '').trim();
  }
  private get signName() {
    return (this.config.get<string>('ALIYUN_SMS_SIGN_NAME') || this.config.get<string>('SMS_SIGN_NAME') || '').trim();
  }
  private get templateCode() {
    return (this.config.get<string>('ALIYUN_SMS_TEMPLATE_CODE') || this.config.get<string>('SMS_TEMPLATE_CODE') || '').trim();
  }

  get configured() {
    if (this.config.get('ENABLE_LIVE_SMS') !== 'true') return false;
    const provider = (this.config.get<string>('SMS_PROVIDER') || 'aliyun').trim().toLowerCase();
    if (provider && provider !== 'aliyun') return false;
    return !!(this.accessKeyId && this.accessKeySecret && this.signName && this.templateCode);
  }

  private client() {
    const conf = new OpenApi.Config({
      accessKeyId: this.accessKeyId,
      accessKeySecret: this.accessKeySecret,
    });
    conf.endpoint = this.config.get<string>('ALIYUN_SMS_ENDPOINT') || 'dysmsapi.aliyuncs.com';
    return new Dysmsapi20170525(conf);
  }

  async sendCode(phone: string, code: string) {
    if (!this.configured) throw new BadRequestException('短信服务尚未开通，请先使用邮箱验证码');
    if (!/^1[3-9]\d{9}$/.test(phone)) throw new BadRequestException('手机号格式不正确');
    if (!/^\d{4,6}$/.test(code)) throw new BadRequestException('验证码格式不正确');
    const request = new SendSmsRequest({
      phoneNumbers: phone,
      signName: this.signName,
      templateCode: this.templateCode,
      templateParam: JSON.stringify({ code }),
    });
    try {
      const response = await this.client().sendSmsWithOptions(request, new Util.RuntimeOptions({}));
      const body: any = response.body || {};
      const ok = String(body.code || '').toUpperCase() === 'OK';
      if (!ok) {
        const detail = `${body.code || 'Unknown'}${body.message ? ': ' + body.message : ''}`;
        this.logger.warn(`Aliyun SMS rejected phone=***${phone.slice(-4)} detail=${detail}`);
        throw new BadRequestException(`短信发送失败（${detail}）。若签名仍在运营商报备中，请稍后再试或改用邮箱验证码`);
      }
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      const detail = e?.data?.Message || e?.message || '网络错误';
      this.logger.warn(`Aliyun SMS error phone=***${phone.slice(-4)} detail=${String(detail).slice(0, 180)}`);
      throw new BadRequestException(`短信发送失败（${String(detail).slice(0, 120)}）。请稍后重试或使用邮箱验证码`);
    }
  }
}
