import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  constructor(private config: ConfigService) {}

  async sendCode(email: string, code: string, purpose: string) {
    if (this.config.get('ENABLE_LIVE_EMAIL') !== 'true') throw new Error('邮箱服务未启用');
    const host = this.config.get<string>('SMTP_HOST');
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    if (!host || !user || !pass) {
      throw new Error('邮箱服务尚未配置，请联系管理员');
    }
    const nodemailer = await import('nodemailer');
    const transporter = nodemailer.createTransport({ host, port: Number(this.config.get('SMTP_PORT') || 465), secure: this.config.get('SMTP_SECURE') !== 'false', connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, auth: { user, pass } });
    await transporter.sendMail({ from: this.config.get('SMTP_FROM') || user, to: email, subject: '数字商店示例验证码', text: `您的${purpose === 'RESET_PASSWORD' ? '密码重置' : '登录/注册'}验证码是 ${code}，5 分钟内有效。` });
  }
}
