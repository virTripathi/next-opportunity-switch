import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaService } from './prisma/prisma.service.js';
import { AutoPrWorkflow } from './workflows/auto-pr.workflow.js';
import { FeedbackTriageWorkflow } from './workflows/feedback-triage.workflow.js';
import { SlackService } from './slack/slack.service.js';
import { SlackSocketService } from './slack/slack-socket.service.js';
import { SlackController } from './slack/slack.controller.js';
import { APP_CONFIG, loadConfig } from './config/index.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [loadConfig],
    }),
  ],
  controllers: [SlackController],
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: () => loadConfig(),
    },
    PrismaService,
    SlackService,
    SlackSocketService,
    AutoPrWorkflow,
    FeedbackTriageWorkflow,
  ],
  exports: [APP_CONFIG],
})
export class AppModule {}
