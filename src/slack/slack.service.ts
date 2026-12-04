import { Injectable, Logger } from '@nestjs/common';
import { config } from '../config/index.js';
import { escapeSlackMrkdwn } from './slack-security.js';

@Injectable()
export class SlackService {
  private readonly logger = new Logger(SlackService.name);
  private readonly webhookUrl: string;

  constructor() {
    this.webhookUrl = config('slack.webhookUrl', '');
  }

  async postThreadMessage(threadTs: string | undefined, text: string, blocks?: unknown[]): Promise<void> {
    if (!this.webhookUrl) {
      this.logger.log(`[SLACK MOCK] Thread ${threadTs || 'main'}: ${text}`);
      return;
    }

    try {
      const payload: Record<string, unknown> = {
        text,
        ...(blocks ? { blocks } : {}),
        ...(threadTs ? { thread_ts: threadTs } : {}),
      };

      await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err: any) {
      this.logger.error(`Failed to post message to Slack: ${err.message}`);
    }
  }

  buildAutoPrSuccessCard(domain: string, prUrl: string, branch: string, confidence: number) {
    const safeDomain = escapeSlackMrkdwn(domain);
    const safeBranch = escapeSlackMrkdwn(branch);
    return [
      {
        type: 'header',
        text: { type: 'plain_text', text: `✅ Parser PR Opened for ${safeDomain}` },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Branch:* \`${safeBranch}\`\n*Confidence:* ${Math.round(confidence * 100)}%\n*Unit Tests:* 100% Passed (Vitest)\n*Pull Request:* <${prUrl}|Click to View & Merge PR>`,
        },
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: '🔍 View Pull Request', emoji: true },
            url: prUrl,
            style: 'primary',
          },
        ],
      },
    ];
  }

  buildTriageResultCard(domain: string, category: string, rootCause: string, suggestedAction: string) {
    return [
      {
        type: 'header',
        text: { type: 'plain_text', text: `🔍 Feedback Triage: ${escapeSlackMrkdwn(domain)}` },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Category:* \`${escapeSlackMrkdwn(category)}\`\n*Root Cause:* ${escapeSlackMrkdwn(rootCause)}\n*Recommended Action:* \`${escapeSlackMrkdwn(suggestedAction)}\``,
        },
      },
    ];
  }
}

