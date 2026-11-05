import { Injectable, Inject, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { evaluateFeedbackDiscrepancy } from '../mcp/tools/discrepancy-evaluator.tool.js';
import {
  SwitchFeedbackTriageRequest,
  SwitchFeedbackTriageResult,
} from '@next-opportunity/shared-types';

@Injectable()
export class FeedbackTriageWorkflow {
  private readonly logger = new Logger(FeedbackTriageWorkflow.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async execute(
    request: SwitchFeedbackTriageRequest,
  ): Promise<SwitchFeedbackTriageResult> {
    const startTime = Date.now();
    this.logger.log(`Starting feedback triage workflow for Job ${request.jobId}`);

    const workflowRun = await this.prisma.workflowRun.create({
      data: {
        workflowType: 'FEEDBACK_TRIAGE',
        triggerSource: 'SLACK_EVENT',
        triggerReferenceId: request.jobId,
        slackChannelId: request.slackChannelId,
        slackThreadTs: request.slackThreadTs,
        status: 'ANALYZING',
      },
    });

    try {
      const t0 = Date.now();
      const triageResult = evaluateFeedbackDiscrepancy(request);

      await this.prisma.mcpAuditLog.create({
        data: {
          workflowRunId: workflowRun.id,
          toolName: 'triage_match_feedback',
          inputPayload: JSON.stringify({
            jobId: request.jobId,
            userFeedback: request.userFeedback,
            originalScore: request.originalScore,
          }),
          outputPayload: JSON.stringify(triageResult),
          durationMs: Date.now() - t0,
        },
      });

      await this.prisma.feedbackTriage.create({
        data: {
          workflowRunId: workflowRun.id,
          jobId: request.jobId,
          userId: request.userId,
          userEmail: request.userEmail,
          originalScore: request.originalScore,
          userFeedback: request.userFeedback,
          rootCauseCategory: triageResult.category,
          analysisMarkdown: triageResult.rootCause,
          suggestedAction: triageResult.suggestedAction,
          actionCompleted: false,
        },
      });

      await this.prisma.workflowRun.update({
        where: { id: workflowRun.id },
        data: { status: 'COMPLETED' },
      });

      this.logger.log(
        `Feedback triage completed: category=${triageResult.category} (${Date.now() - startTime}ms)`,
      );

      return triageResult;
    } catch (err: any) {
      this.logger.error(`Feedback triage failed: ${err.message}`, err.stack);
      await this.prisma.workflowRun.update({
        where: { id: workflowRun.id },
        data: { status: 'FAILED', errorMessage: err.message },
      });
      throw err;
    }
  }
}
