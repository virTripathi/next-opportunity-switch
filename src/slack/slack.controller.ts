import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AutoPrWorkflow } from '../workflows/auto-pr.workflow.js';
import { FeedbackTriageWorkflow } from '../workflows/feedback-triage.workflow.js';
import { SlackService } from './slack.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  SwitchFeedbackTriageRequest,
  SwitchParserJobRequest,
} from '@next-opportunity/shared-types';
import { config } from '../config/index.js';
import {
  escapeSlackMrkdwn,
  SlackSignatureGuard,
  SwitchApiKeyGuard,
} from './slack-security.js';
import {
  validateExtractorDomain,
  validateSafeHttpUrl,
  validateSafeReportId,
} from '../mcp/tools/safety.util.js';

@Controller('slack')
export class SlackController {
  private readonly logger = new Logger(SlackController.name);

  constructor(
    @Inject(AutoPrWorkflow) private readonly autoPrWorkflow: AutoPrWorkflow,
    @Inject(FeedbackTriageWorkflow) private readonly feedbackTriageWorkflow: FeedbackTriageWorkflow,
    @Inject(SlackService) private readonly slackService: SlackService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @UseGuards(SlackSignatureGuard)
  @Post('interactions')
  @HttpCode(HttpStatus.OK)
  async handleSlackInteractions(@Body() body: any) {
    this.logger.log(`Received Slack interaction payload`);
    let payload = body;

    // Slack sends interactive payloads as urlencoded 'payload' string
    if (typeof body?.payload === 'string') {
      try {
        payload = JSON.parse(body.payload);
      } catch {
        throw new BadRequestException('Malformed Slack interaction payload');
      }
    }

    const actions = payload.actions || [];
    const triggerPrAction = actions.find(
      (a: any) => a.action_id === 'trigger_auto_pr',
    );

    if (triggerPrAction && triggerPrAction.value) {
      let actionData: any;
      try {
        actionData = JSON.parse(triggerPrAction.value);
      } catch {
        throw new BadRequestException('Malformed trigger_auto_pr payload');
      }

      const safeDomain = validateExtractorDomain(String(actionData.domain || ''));
      const safeUrl = validateSafeHttpUrl(String(actionData.url || ''));
      const safeReportId = actionData.reportId
        ? validateSafeReportId(String(actionData.reportId))
        : undefined;

      this.logger.log(`Triggering Auto-PR from Slack button for domain: ${safeDomain}`);

      // Fetch DOM snapshot from next-opportunity API if available
      let domSnapshot = '';
      if (safeReportId) {
        const apiBase = config('targetRepo.apiBaseUrl').replace(/\/+$/, '');
        const switchKey = config('targetRepo.apiSwitchKey', '');
        try {
          const res = await fetch(
            `${apiBase}/jobs/missed-job/${encodeURIComponent(safeReportId)}`,
            {
              headers: switchKey ? { 'x-switch-key': switchKey } : {},
            },
          );
          if (res.ok) {
            const bodyJson = await res.json();
            const report = bodyJson?.data ?? bodyJson;
            domSnapshot = report?.domSnapshot || '';
          }
        } catch (err: any) {
          this.logger.warn(`Could not fetch missed-job snapshot ${safeReportId}: ${err.message}`);
        }
      }

      const request: SwitchParserJobRequest = {
        id: safeReportId || `job-${Date.now()}`,
        url: safeUrl,
        domain: safeDomain,
        domSnapshot:
          domSnapshot ||
          `<html><body><h1>${escapeSlackMrkdwn(safeDomain)} Job</h1></body></html>`,
        slackThreadTs: payload.container?.message_ts,
        slackChannelId: payload.channel?.id,
      };

      // Notify thread that workflow has started
      await this.slackService.postThreadMessage(
        request.slackThreadTs,
        `🤖 *Switch Agent activated!* Analyzing Tier 0 DOM snapshot for \`${escapeSlackMrkdwn(request.domain)}\`...`,
      );

      // Execute in background
      this.autoPrWorkflow
        .execute(request)
        .then(async (result) => {
          if (result.status === 'SUCCESS' && result.pullRequestUrl) {
            const cards = this.slackService.buildAutoPrSuccessCard(
              escapeSlackMrkdwn(result.domain),
              result.pullRequestUrl,
              result.gitBranch || 'feat/parser',
              result.confidence,
            );
            await this.slackService.postThreadMessage(
              request.slackThreadTs,
              `✅ *PR Opened for ${escapeSlackMrkdwn(result.domain)}!*`,
              cards,
            );
          } else {
            await this.slackService.postThreadMessage(
              request.slackThreadTs,
              `⚠️ Auto-PR workflow finished with status: *${result.status}*. Error: ${escapeSlackMrkdwn(result.errorMessage || 'Check logs')}`,
            );
          }
        })
        .catch(async (err) => {
          await this.slackService.postThreadMessage(
            request.slackThreadTs,
            `❌ Failed to generate PR: ${escapeSlackMrkdwn(err.message)}`,
          );
        });

      return {
        response_type: 'ephemeral',
        text: `⚡ Switch agent initiated parser generation for ${escapeSlackMrkdwn(safeDomain)}. Watch thread for updates!`,
      };
    }

    return { ok: true };
  }

  @UseGuards(SwitchApiKeyGuard)
  @Post('trigger-pr')
  @HttpCode(HttpStatus.OK)
  async triggerPrDirectly(@Body() request: SwitchParserJobRequest) {
    try {
      validateExtractorDomain(request.domain);
      validateSafeHttpUrl(request.url);
    } catch (err: any) {
      throw new BadRequestException(err.message);
    }
    this.logger.log(`Direct trigger for Auto-PR: ${request.domain}`);
    return this.autoPrWorkflow.execute(request);
  }

  @UseGuards(SwitchApiKeyGuard)
  @Post('triage-feedback')
  @HttpCode(HttpStatus.OK)
  async triageFeedbackDirectly(@Body() request: SwitchFeedbackTriageRequest) {
    try {
      validateSafeHttpUrl(request.jobUrl);
    } catch (err: any) {
      throw new BadRequestException(err.message);
    }
    this.logger.log(`Direct trigger for feedback triage: ${request.jobId}`);
    return this.feedbackTriageWorkflow.execute(request);
  }

  @UseGuards(SwitchApiKeyGuard)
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
