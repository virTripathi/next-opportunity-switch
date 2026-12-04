import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AppLogger } from './logger/app-logger.js';
import { config } from './config/index.js';

async function bootstrap() {
  const logger = new AppLogger('SwitchBootstrap');
  const app = await NestFactory.create(AppModule, {
    logger,
    rawBody: true,
  });

  const allowedOrigins = new Set<string>(config('app.corsOrigins', []));
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`), false);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: false,
  });

  const port = config('app.port', 3010);
  const host = config('app.host', '127.0.0.1');

  await app.listen(port, host);
  logger.log(`🚀 Next Opportunity Switch Agent is running on: http://${host}:${port}`);
  logger.log(`📁 Target Next-Opportunity Repo: ${config('targetRepo.path')}`);
  logger.log(`📝 Structured JSON Logs: ${config('app.logFilePath')}`);
  logger.log(`🔗 MCP Tools active & ready for Switch Agent Protocol invocations`);
}

bootstrap();
