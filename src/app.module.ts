import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaService } from './prisma/prisma.service.js';
import { AutoPrWorkflow } from './workflows/auto-pr.workflow.js';
import { FeedbackTriageWorkflow } from './workflows/feedback-triage.workflow.js';
import { SlackService } from './slack/slack.service.js';
import { SlackController } from './slack/slack.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
  ],
  controllers: [SlackController],
  providers: [
    PrismaService,
    SlackService,
    AutoPrWorkflow,
    FeedbackTriageWorkflow,
  ],
})
export class AppModule {}
