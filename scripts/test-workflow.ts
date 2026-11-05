import { inspectDomSnapshot } from '../src/mcp/tools/dom-inspector.tool.js';
import { writeExtractorFiles } from '../src/mcp/tools/codegen-extractor.tool.js';
import { runExtractorTest } from '../src/mcp/tools/test-runner.tool.js';
import { evaluateFeedbackDiscrepancy } from '../src/mcp/tools/discrepancy-evaluator.tool.js';
import * as path from 'path';

async function runE2eVerification() {
  console.log('🧪 Starting Switch Workflow End-to-End Verification...\n');

  const targetRepo =
    process.env.NEXT_OPPORTUNITY_REPO_PATH ||
    '/Users/virattripathi/myprojects/next-opportunity';

  // 1. Simulate Tier 0 Client Snapshot from Ashby job board
  const sampleAshbySnapshot = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Senior Platform Engineer - Ashby</title>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "JobPosting",
          "title": "Senior Platform Engineer",
          "hiringOrganization": {
            "@type": "Organization",
            "name": "Ashby"
          },
          "jobLocation": {
            "@type": "Place",
            "address": {
              "addressLocality": "San Francisco, CA"
            }
          },
          "description": "We are seeking a Senior Platform Engineer to build scalable infrastructure.",
          "employmentType": "FULL_TIME",
          "datePosted": "2026-11-01"
        }
        </script>
      </head>
      <body>
        <h1 class="ashby-job-title">Senior Platform Engineer</h1>
        <div class="ashby-company">Ashby</div>
        <div class="ashby-description">We are seeking a Senior Platform Engineer to build scalable infrastructure.</div>
        <a class="ashby-apply-btn" href="https://jobs.ashbyhq.com/ashby/123/apply">Apply for this job</a>
      </body>
    </html>
  `;

  console.log('--- Step 1: DOM Inspection Tool ---');
  const inspection = inspectDomSnapshot(
    sampleAshbySnapshot,
    'https://jobs.ashbyhq.com/ashby/123',
  );
  console.log('Inspection result:', JSON.stringify(inspection, null, 2));

  if (!inspection.extractedPreview.title) {
    throw new Error('Failed to extract title from DOM snapshot');
  }
  console.log('✅ DOM Inspection passed!\n');

  console.log('--- Step 2: Code Generation Tool ---');
  const codeGen = writeExtractorFiles(
    targetRepo,
    'ashbyhq',
    inspection,
    'https://jobs.ashbyhq.com/ashby/123',
  );
  console.log('Generated extractor at:', codeGen.extractorPath);
  console.log('Generated spec at:', codeGen.specPath);
  console.log('Registered in detector.ts:', codeGen.registeredInDetector);

  console.log('✅ Code Generation passed!\n');

  console.log('--- Step 3: Sandboxed Vitest Execution ---');
  const testResult = await runExtractorTest(targetRepo, codeGen.specPath);
  console.log('Test output:', testResult.output);
  console.log('Test passed:', testResult.passed, `(${testResult.durationMs}ms)`);

  if (!testResult.passed) {
    throw new Error('Generated extractor failed unit tests!');
  }
  console.log('✅ Sandboxed Vitest verification passed!\n');

  console.log('--- Step 4: Discrepancy Evaluator (Feedback Triage) ---');
  // 4a. Test Parser Truncation detection
  const truncationTriage = evaluateFeedbackDiscrepancy({
    jobId: 'job-short',
    userId: 'user-1',
    jobTitle: 'Developer',
    company: 'Acme',
    jobUrl: 'https://acme.com/job/1',
    originalScore: 0.3,
    userFeedback: 'Page was empty.',
    pageMarkdown: 'Short description.',
  });
  console.log('4a. Short markdown triage category:', truncationTriage.category);
  if (truncationTriage.category !== 'PARSER_TRUNCATION') {
    throw new Error(`Expected PARSER_TRUNCATION, got ${truncationTriage.category}`);
  }
  console.log('✅ Parser truncation triage passed!');

  // 4b. Test Skill Ontology Gap detection
  const ontologyTriage = evaluateFeedbackDiscrepancy({
    jobId: 'job-123',
    userId: 'user-456',
    jobTitle: 'Senior Platform Engineer',
    company: 'Ashby',
    jobUrl: 'https://jobs.ashbyhq.com/ashby/123',
    originalScore: 0.42,
    userFeedback: 'I have 6 years in Kubernetes and Go, but match was only 42% because skills were missed.',
    pageMarkdown: `# Senior Platform Engineer at Ashby

About the Role:
We are looking for an experienced Senior Platform Engineer to scale our distributed systems and microservices infrastructure.

Key Responsibilities:
- Design, deploy, and maintain mission-critical Kubernetes clusters on AWS.
- Develop high-performance backend microservices using Go and gRPC.
- Lead architecture reviews and ensure infrastructure reliability, security, and low-latency performance.

Qualifications:
- 5+ years of software engineering experience with Go and distributed systems.
- Strong hands-on expertise with Kubernetes, Docker, Terraform, and cloud-native monitoring (Prometheus, Grafana).
- Deep understanding of networking, Linux internals, and database performance.`,
    matchedSkills: ['Docker', 'AWS'],
    missingSkills: ['Kubernetes', 'Go'],
  });

  console.log('4b. Skill gap triage category:', ontologyTriage.category);
  console.log('Root cause:', ontologyTriage.rootCause);
  console.log('Suggested action:', ontologyTriage.suggestedAction);

  if (ontologyTriage.category !== 'ONTOLOGY_GAP') {
    throw new Error(`Expected ONTOLOGY_GAP, got ${ontologyTriage.category}`);
  }
  console.log('✅ Skill ontology gap triage passed!\n');

  console.log('🎉 ALL SWITCH WORKFLOW VERIFICATIONS PASSED SUCCESSFULLY!');
}

runE2eVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
