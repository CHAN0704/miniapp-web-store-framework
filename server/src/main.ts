import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { AppModule } from './app.module';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { AllExceptionFilter } from './common/filters/all-exception.filter';

async function bootstrap() {
  // rawBody：微信支付 APIv3 回调验签需要原始 JSON 字节
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  if ((process.env.JWT_SECRET?.trim().length || 0) < 32) { await app.close(); throw new Error('JWT_SECRET must contain at least 32 characters'); }
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ['http://127.0.0.1:10086', 'http://localhost:10086', 'http://127.0.0.1:5173', 'http://localhost:5173'],
    credentials: true,
  });
  app.enableShutdownHooks();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new AllExceptionFilter());
  app.getHttpAdapter().getInstance().get('/health', (_req: any, res: any) => {
    res.status(200).json({ status: 'ok' });
  });

  // 上传文件静态访问：/uploads/xxx.png
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads/', maxAge: '30d', immutable: true });

  // 用 APP_PORT 而不是 PORT：避免系统里已有的 PORT 环境变量把 .env 覆盖掉
  const port = Number(process.env.APP_PORT || process.env.PORT || 3000);
  await app.listen(port, process.env.APP_HOST || '127.0.0.1');
  Logger.log(`🚀 数字商店示例服务已启动: http://localhost:${port}/api`, 'Bootstrap');
}

bootstrap();
