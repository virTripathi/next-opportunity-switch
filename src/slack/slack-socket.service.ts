import {
  Injectable,
  Inject,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { SocketModeClient } from '@slack/socket-mode';
import { WebClient } from '@slack/web-api';
import { AutoPrWorkflow } from '../workflows/auto-pr.workflow.js';
import { FeedbackTriageWorkflow } from '../workflows/feedback-triage.workflow.js';
import { SlackService } from './slack.service.js';
import { config } from '../config/index.js';
import type { SwitchParserJobRequest } from '@next-opportunity/shared-types';
import { escapeSlackMrkdwn } from './slack-security.js';
import {
  validateExtractorDomain,
  validateSafeHttpUrl,
  validateSafeReportId,
} from '../mcp/tools/safety.util.js';

@Injectable()
export class SlackSocketService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SlackSocketService.name);
  private socketClient: SocketModeClient | null = null;
  private webClient: WebClient | null = null;

  constructor(
    @Inject(AutoPrWorkflow) private readonly autoPrWorkflow: AutoPrWorkflow,
    @Inject(FeedbackTriageWorkflow)
    private readonly feedbackTriageWorkflow: FeedbackTriageWorkflow,
    @Inject(SlackService) private readonly slackService: SlackService,
  ) {}

  async onModuleInit() {
    const appToken = config('slack.appToken');
    const botToken = config('slack.botToken');

    if (!appToken || !appToken.startsWith('xapp-')) {
      this.logger.log(
        'ℹ️ Socket Mode idle: SLACK_APP_TOKEN (xapp-...) not provided in .env. (MCP and HTTP modes active).',
      );
      return;
    }

    try {
      this.socketClient = new SocketModeClient({ appToken });
      if (botToken && botToken.startsWith('xoxb-')) {
        this.webClient = new WebClient(botToken);
      }

      this.socketClient.on('interactive', async ({ body, ack }) => {
        await ack();
        await this.handleInteractive(body);
      });

      await this.socketClient.start();
      this.logger.log(
        '⚡ Slack Socket Mode connected via WebSocket! Ready to receive [⚡ Generate Parser PR] clicks directly.',
      );
    } catch (err: any) {
      this.logger.error(`Failed to connect to Slack Socket Mode: ${err.message}`);
    }
  }

  async onModuleDestroy() {
    if (this.socketClient) {
      await this.socketClient.disconnect();
    }
  }

  private async handleInteractive(body: any) {
    this.logger.log(`Received interactive event over Socket Mode WebSocket`);
    const actions = body.actions || [];
    const triggerAction = actions.find(
      (a: any) => a.action_id === 'trigger_auto_pr',
    );

    if (!triggerAction || !triggerAction.value) {
      return;
    }

    try {
      const actionData = JSON.parse(triggerAction.value);
      const safeDomain = validateExtractorDomain(String(actionData.domain || ''));
      const safeUrl = validateSafeHttpUrl(String(actionData.url || ''));
      const safeReportId = actionData.reportId
        ? validateSafeReportId(String(actionData.reportId))
        : undefined;
      const channelId = body.channel?.id;
      const threadTs = body.container?.message_ts;

      this.logger.log(`[Socket Mode] Triggering Auto-PR for domain: ${safeDomain}`);

      // 1. Thread acknowledgement
      if (this.webClient && channelId && threadTs) {
        await this.webClient.chat.postMessage({
          channel: channelId,
          thread_ts: threadTs,
          text: `🤖 *Switch Agent activated via Socket Mode!* Analyzing Tier 0 DOM snapshot for \`${escapeSlackMrkdwn(safeDomain)}\`...`,
        });
      }

      // 2. Fetch DOM snapshot from next-opportunity API if reportId is present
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
        slackThreadTs: threadTs,
        slackChannelId: channelId,
      };

      // 3. Execute Workflow
      const result = await this.autoPrWorkflow.execute(request);

      // 4. Post final status back to thread
      if (this.webClient && channelId && threadTs) {
        if (result.status === 'SUCCESS' && result.pullRequestUrl) {
          const cards = this.slackService.buildAutoPrSuccessCard(
            result.domain,
            result.pullRequestUrl,
            result.gitBranch || 'feat/parser',
            result.confidence,
          );
          await this.webClient.chat.postMessage({
            channel: channelId,
            thread_ts: threadTs,
            text: `✅ *PR Opened for ${result.domain}!*`,
            blocks: cards as any,
          });
        } else {
          await this.webClient.chat.postMessage({
            channel: channelId,
            thread_ts: threadTs,
            text: `⚠️ Auto-PR workflow finished with status: *${result.status}*. Error: ${result.errorMessage || 'Check logs'}`,
          });
        }
      }
    } catch (err: any) {
      this.logger.error(`Error in Socket Mode interactive handler: ${err.message}`);
    }
  }
}
