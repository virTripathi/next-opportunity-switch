import { Injectable, Inject, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { inspectDomSnapshot } from '../mcp/tools/dom-inspector.tool.js';
import { writeExtractorFiles } from '../mcp/tools/codegen-extractor.tool.js';
import { runExtractorTest } from '../mcp/tools/test-runner.tool.js';
import { createParserGitPr } from '../mcp/tools/git-pr.tool.js';
import {
  SwitchParserJobRequest,
  SwitchParserJobResult,
} from '@next-opportunity/shared-types';

@Injectable()
export class AutoPrWorkflow {
  private readonly logger = new Logger(AutoPrWorkflow.name);
  private readonly repoPath: string;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    this.repoPath =
      process.env.NEXT_OPPORTUNITY_REPO_PATH ||
      '/Users/virattripathi/myprojects/next-opportunity';
  }

  async execute(request: SwitchParserJobRequest): Promise<SwitchParserJobResult> {
    const startTime = Date.now();
    this.logger.log(`Starting Auto-PR workflow for domain: ${request.domain} (${request.url})`);

    // 1. Initialize WorkflowRun and ParserJob in SQLite
    const workflowRun = await this.prisma.workflowRun.create({
      data: {
        workflowType: 'AUTO_PR_PARSER',
        triggerSource: 'SLACK_EVENT',
        triggerReferenceId: request.id,
        slackChannelId: request.slackChannelId,
        slackThreadTs: request.slackThreadTs,
        status: 'ANALYZING',
      },
    });

    const parserJob = await this.prisma.parserJob.create({
      data: {
        workflowRunId: workflowRun.id,
        domain: request.domain,
        targetUrl: request.url,
        domSnapshot:
          typeof request.domSnapshot === 'string'
            ? request.domSnapshot.slice(0, 50000)
            : JSON.stringify(request.domSnapshot).slice(0, 50000),
      },
    });

    try {
      // 2. Step 1: DOM Inspection
      const t0 = Date.now();
      const inspection = inspectDomSnapshot(request.domSnapshot, request.url);
      await this.prisma.mcpAuditLog.create({
        data: {
          workflowRunId: workflowRun.id,
          toolName: 'inspect_dom_snapshot',
          inputPayload: JSON.stringify({ url: request.url }),
          outputPayload: JSON.stringify(inspection),
          durationMs: Date.now() - t0,
        },
      });

      this.logger.log(
        `DOM inspected for ${request.domain}: confidence=${inspection.confidence}, hasJsonLd=${inspection.hasJsonLd}`,
      );

      // Update to EXECUTING
      await this.prisma.workflowRun.update({
        where: { id: workflowRun.id },
        data: { status: 'EXECUTING' },
      });

      // 3. Step 2: Code Generation
      const t1 = Date.now();
      const codeGen = writeExtractorFiles(
        this.repoPath,
        request.domain,
        inspection,
        request.url,
      );

      await this.prisma.mcpAuditLog.create({
        data: {
          workflowRunId: workflowRun.id,
          toolName: 'generate_extractor',
          inputPayload: JSON.stringify({ domain: request.domain }),
          outputPayload: JSON.stringify({
            extractorPath: codeGen.extractorPath,
            specPath: codeGen.specPath,
            registered: codeGen.registeredInDetector,
          }),
          durationMs: Date.now() - t1,
        },
      });

      this.logger.log(`Generated extractor & spec for ${request.domain}`);

      // 4. Step 3: Run Vitest Unit Tests
      const t2 = Date.now();
      const testResult = await runExtractorTest(this.repoPath, codeGen.specPath);

      await this.prisma.mcpAuditLog.create({
        data: {
          workflowRunId: workflowRun.id,
          toolName: 'run_extractor_test',
          inputPayload: JSON.stringify({ specPath: codeGen.specPath }),
          outputPayload: JSON.stringify(testResult),
          durationMs: Date.now() - t2,
          isError: !testResult.passed,
        },
      });

      if (!testResult.passed) {
        this.logger.warn(`Vitest unit tests failed for ${request.domain}`);
        await this.prisma.workflowRun.update({
          where: { id: workflowRun.id },
          data: {
            status: 'FAILED',
            errorMessage: 'Vitest verification failed: ' + testResult.output.slice(0, 500),
          },
        });
        await this.prisma.parserJob.update({
          where: { id: parserJob.id },
          data: {
            testRunPassed: false,
            testOutput: testResult.output,
          },
        });

        return {
          jobId: parserJob.id,
          domain: request.domain,
          status: 'TESTS_FAILED',
          generatedFiles: {
            extractorPath: codeGen.extractorPath,
            specPath: codeGen.specPath,
          },
          testOutput: testResult.output,
          confidence: inspection.confidence,
          errorMessage: 'Unit tests failed to verify the extractor output.',
        };
      }

      this.logger.log(`Vitest unit tests passed for ${request.domain}`);

      // 5. Step 4: Create Git Branch & PR
      const t3 = Date.now();
      const filesToCommit = [
        codeGen.extractorPath,
        codeGen.specPath,
        `${this.repoPath}/apps/extension/src/content/detector.ts`,
      ];

      const gitPr = await createParserGitPr(
        this.repoPath,
        request.domain,
        filesToCommit,
      );

      await this.prisma.mcpAuditLog.create({
        data: {
          workflowRunId: workflowRun.id,
          toolName: 'create_git_pr',
          inputPayload: JSON.stringify({ domain: request.domain, files: filesToCommit }),
          outputPayload: JSON.stringify(gitPr),
          durationMs: Date.now() - t3,
        },
      });

      // 6. Complete WorkflowRun & ParserJob
      await this.prisma.workflowRun.update({
        where: { id: workflowRun.id },
        data: { status: 'COMPLETED' },
      });

      await this.prisma.parserJob.update({
        where: { id: parserJob.id },
        data: {
          testRunPassed: true,
          testOutput: testResult.output,
          gitBranchName: gitPr.branchName,
          pullRequestUrl: gitPr.pullRequestUrl,
          confidenceScore: inspection.confidence,
          generatedExtractorPath: codeGen.extractorPath,
          generatedSpecPath: codeGen.specPath,
        },
      });

      this.logger.log(
        `Auto-PR workflow completed successfully for ${request.domain} in ${Date.now() - startTime}ms`,
      );

      return {
        jobId: parserJob.id,
        domain: request.domain,
        status: 'SUCCESS',
        generatedFiles: {
          extractorPath: codeGen.extractorPath,
          specPath: codeGen.specPath,
        },
        testOutput: testResult.output,
        gitBranch: gitPr.branchName,
        pullRequestUrl: gitPr.pullRequestUrl,
        confidence: inspection.confidence,
      };
    } catch (err: any) {
      this.logger.error(`Auto-PR workflow failed with error: ${err.message}`, err.stack);
      await this.prisma.workflowRun.update({
        where: { id: workflowRun.id },
        data: { status: 'FAILED', errorMessage: err.message },
      });

      return {
        jobId: parserJob.id,
        domain: request.domain,
        status: 'ERROR',
        generatedFiles: { extractorPath: '', specPath: '' },
        errorMessage: err.message,
        confidence: 0,
      };
    }
  }
}
