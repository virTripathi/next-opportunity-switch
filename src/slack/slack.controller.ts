import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Post,
} from '@nestjs/common';
import { AutoPrWorkflow } from '../workflows/auto-pr.workflow.js';
import { FeedbackTriageWorkflow } from '../workflows/feedback-triage.workflow.js';
import { SlackService } from './slack.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  SwitchFeedbackTriageRequest,
  SwitchParserJobRequest,
} from '@next-opportunity/shared-types';
import { config } from '../config/index.js';

@Controller('slack')
export class SlackController {
  private readonly logger = new Logger(SlackController.name);

  constructor(
    @Inject(AutoPrWorkflow) private readonly autoPrWorkflow: AutoPrWorkflow,
    @Inject(FeedbackTriageWorkflow) private readonly feedbackTriageWorkflow: FeedbackTriageWorkflow,
    @Inject(SlackService) private readonly slackService: SlackService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Post('interactions')
  @HttpCode(HttpStatus.OK)
  async handleSlackInteractions(@Body() body: any) {
    this.logger.log(`Received Slack interaction payload`);
    let payload = body;

    // Slack sends interactive payloads as urlencoded 'payload' string
    if (typeof body.payload === 'string') {
      try {
        payload = JSON.parse(body.payload);
      } catch {
        // use raw body
      }
    }

    const actions = payload.actions || [];
    const triggerPrAction = actions.find(
      (a: any) => a.action_id === 'trigger_auto_pr',
    );

    if (triggerPrAction && triggerPrAction.value) {
      try {
        const actionData = JSON.parse(triggerPrAction.value);
        this.logger.log(
          `Triggering Auto-PR from Slack button for domain: ${actionData.domain}`,
        );

        // Fetch DOM snapshot from next-opportunity API or database if available
        let domSnapshot = '';
        if (actionData.reportId) {
          const apiBase = config('targetRepo.apiBaseUrl');
          try {
            const res = await fetch(
              `${apiBase}/jobs/missed-job/${actionData.reportId}`,
            );
            if (res.ok) {
              const report = await res.json();
              domSnapshot = report.domSnapshot || '';
            }
          } catch {
            // fallback
          }
        }

        const request: SwitchParserJobRequest = {
          id: actionData.reportId || `job-${Date.now()}`,
          url: actionData.url,
          domain: actionData.domain,
          domSnapshot: domSnapshot || `<html><body><h1>${actionData.domain} Job</h1></body></html>`,
          slackThreadTs: payload.container?.message_ts,
          slackChannelId: payload.channel?.id,
        };

        // Notify thread that workflow has started
        await this.slackService.postThreadMessage(
          request.slackThreadTs,
          `🤖 *Switch Agent activated!* Analyzing Tier 0 DOM snapshot for \`${request.domain}\`...`,
        );

        // Execute in background
        this.autoPrWorkflow
          .execute(request)
          .then(async (result) => {
            if (result.status === 'SUCCESS' && result.pullRequestUrl) {
              const cards = this.slackService.buildAutoPrSuccessCard(
                result.domain,
                result.pullRequestUrl,
                result.gitBranch || 'feat/parser',
                result.confidence,
              );
              await this.slackService.postThreadMessage(
                request.slackThreadTs,
                `✅ *PR Opened for ${result.domain}!*`,
                cards,
              );
            } else {
              await this.slackService.postThreadMessage(
                request.slackThreadTs,
                `⚠️ Auto-PR workflow finished with status: *${result.status}*. Error: ${result.errorMessage || 'Check logs'}`,
              );
            }
          })
          .catch(async (err) => {
            await this.slackService.postThreadMessage(
              request.slackThreadTs,
              `❌ Failed to generate PR: ${err.message}`,
            );
          });

        return {
          response_type: 'ephemeral',
          text: `⚡ Switch agent initiated parser generation for ${actionData.domain}. Watch thread for updates!`,
        };
      } catch (err: any) {
        this.logger.error(`Error processing trigger_auto_pr action: ${err.message}`);
      }
    }

    return { ok: true };
  }

  @Post('trigger-pr')
  @HttpCode(HttpStatus.OK)
  async triggerPrDirectly(@Body() request: SwitchParserJobRequest) {
    this.logger.log(`Direct trigger for Auto-PR: ${request.domain}`);
    const result = await this.autoPrWorkflow.execute(request);
    return result;
  }

  @Post('triage-feedback')
  @HttpCode(HttpStatus.OK)
  async triageFeedbackDirectly(@Body() request: SwitchFeedbackTriageRequest) {
    this.logger.log(`Direct trigger for feedback triage: ${request.jobId}`);
    const result = await this.feedbackTriageWorkflow.execute(request);
    return result;
  }

  @Get('workflows/runs')
  async listWorkflowRuns() {
    return this.prisma.workflowRun.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        parserJob: true,
        feedbackTriage: true,
        auditLogs: {
          orderBy: { executedAt: 'desc' },
          take: 5,
        },
      },
    });
  }
}
