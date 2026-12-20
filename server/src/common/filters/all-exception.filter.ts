import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class AllExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = '服务器开小差了，请稍后再试';
    let code = 500;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = status;
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (res && typeof res === 'object') {
        const m = (res as any).message;
        message = Array.isArray(m) ? m[0] : m || exception.message;
      }
    } else if (exception instanceof Error) {
      // Prisma 唯一约束等已知错误给出友好提示
      if ((exception as any).code === 'P2002') {
        status = HttpStatus.BAD_REQUEST;
        code = 400;
        message = '数据已存在，请勿重复提交';
      } else if ((exception as any).code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        code = 404;
        message = '数据不存在或已被删除';
      }
      this.logger.error(
        `${request.method} ${request.url} -> ${exception.message}`,
        exception.stack,
      );
    }

    response.status(status).json({ code, message, data: null });
  }
}
