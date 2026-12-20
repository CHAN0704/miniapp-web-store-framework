import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';

/** Limit credential requests per source address; Nginx overwrites X-Real-IP. */
@Injectable()
export class AuthThrottleGuard implements CanActivate {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const ip = request.headers['x-real-ip'] || request.ip || request.socket?.remoteAddress || 'unknown';
    const key = `${ip}:${request.path}`;
    const now = Date.now();
    const sendingCode = request.path.endsWith('/send-code');
    for (const [storedKey, value] of this.windows) {
      if (value.resetAt <= now) this.windows.delete(storedKey);
    }
    let window = this.windows.get(key);
    if (!window) {
      if (this.windows.size >= 10000) {
        throw new HttpException('登录请求较多，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
      }
      window = { count: 0, resetAt: now + (sendingCode ? 600000 : 60000) };
      this.windows.set(key, window);
    }
    const limit = sendingCode ? 5 : request.path.endsWith('/register') ? 5 : 15;
    if (++window.count > limit) {
      throw new HttpException(sendingCode ? '验证码请求过多，请十分钟后再试' : '操作太频繁，请一分钟后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (sendingCode && request.body?.channel === 'SMS') {
      const dailyKey = `sms-daily:${ip}`;
      let daily = this.windows.get(dailyKey);
      if (!daily) {
        if (this.windows.size >= 10000) throw new HttpException('验证码请求较多，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
        daily = { count: 0, resetAt: now + 86400000 };
        this.windows.set(dailyKey, daily);
      }
      // Reserve before sending, including failed attempts, so parallel requests cannot bypass the cap.
      if (++daily.count > 20) throw new HttpException('此 IP 今日短信请求已达上限，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
