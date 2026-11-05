import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { inspectDomSnapshot } from './tools/dom-inspector.tool.js';
import { writeExtractorFiles } from './tools/codegen-extractor.tool.js';
import { runExtractorTest } from './tools/test-runner.tool.js';
import { createParserGitPr } from './tools/git-pr.tool.js';
import { evaluateFeedbackDiscrepancy } from './tools/discrepancy-evaluator.tool.js';
import { SwitchFeedbackTriageRequest } from '@next-opportunity/shared-types';

export function createSwitchMcpServer(defaultRepoPath: string): McpServer {
  const server = new McpServer({
    name: 'next-opportunity-switch-mcp',
    version: '1.0.0',
  });

  // Tool 1: Inspect DOM Snapshot
  server.tool(
    'inspect_dom_snapshot',
    'Analyzes Tier 0 DOM snapshot HTML or JSON-LD to identify job title, company, description, and CSS selectors.',
    {
      domSnapshot: z.string().describe('Sanitized HTML or JSON-LD snapshot string'),
      targetUrl: z.string().describe('Target job page URL'),
    },
    async ({ domSnapshot, targetUrl }) => {
      const result = inspectDomSnapshot(domSnapshot, targetUrl);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // Tool 2: Generate Extractor Code
  server.tool(
    'generate_extractor',
    'Generates a TypeScript extractor, Vitest unit test, and registers it in detector.ts.',
    {
      domain: z.string().describe('Domain identifier (e.g. ashbyhq, workday)'),
      targetUrl: z.string().describe('Sample job URL'),
      inspectionJson: z.string().describe('JSON stringified DomInspectionResult'),
      repoPath: z.string().optional().describe('Target next-opportunity repo path'),
    },
    async ({ domain, targetUrl, inspectionJson, repoPath }) => {
      const inspection = JSON.parse(inspectionJson);
      const targetRepo = repoPath || defaultRepoPath;
      const result = writeExtractorFiles(targetRepo, domain, inspection, targetUrl);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // Tool 3: Run Extractor Test
  server.tool(
    'run_extractor_test',
    'Executes Vitest against the generated extractor spec file to verify that extraction passes unit tests.',
    {
      specPath: z.string().describe('Absolute path to .extractor.spec.ts'),
      repoPath: z.string().optional().describe('Target next-opportunity repo path'),
    },
    async ({ specPath, repoPath }) => {
      const targetRepo = repoPath || defaultRepoPath;
      const result = await runExtractorTest(targetRepo, specPath);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // Tool 4: Create Git PR
  server.tool(
    'create_git_pr',
    'Creates a feature branch, commits extractor files, and generates a GitHub PR or compare link.',
    {
      domain: z.string().describe('Domain name for the extractor'),
      files: z.array(z.string()).describe('List of file paths to stage and commit'),
      repoPath: z.string().optional().describe('Target next-opportunity repo path'),
    },
    async ({ domain, files, repoPath }) => {
      const targetRepo = repoPath || defaultRepoPath;
      const result = await createParserGitPr(targetRepo, domain, files);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // Tool 5: Triage Match Feedback
  server.tool(
    'triage_match_feedback',
    'Evaluates discrepancy between candidate feedback and job score (identifies ontology gaps, truncations, or hard filter mismatches).',
    {
      jobId: z.string(),
      userId: z.string(),
      jobTitle: z.string(),
      company: z.string(),
      jobUrl: z.string(),
      originalScore: z.number(),
      userFeedback: z.string(),
      pageMarkdown: z.string(),
      matchedSkills: z.array(z.string()).optional(),
      missingSkills: z.array(z.string()).optional(),
    },
    async (params) => {
      const result = evaluateFeedbackDiscrepancy(params as SwitchFeedbackTriageRequest);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  return server;
}

// Standalone CLI runner for MCP Stdio transport
if (import.meta.url === `file://${process.argv[1]}`) {
  const repoPath =
    process.env.NEXT_OPPORTUNITY_REPO_PATH ||
    '/Users/virattripathi/myprojects/next-opportunity';
  const server = createSwitchMcpServer(repoPath);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
