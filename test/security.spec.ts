import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('Switch Security Hardening', () => {
  it('verifySlackSignature accepts valid HMAC-SHA256 signature within 5m and rejects tampering or stale timestamps', async () => {
    const mod = await import('../src/slack/slack-security.js');
    const secret = 'test-slack-signing-secret-12345';
    const rawBody = 'payload=%7B%22actions%22%3A%5B%5D%7D';
    const nowSec = 1_700_000_000;
    const validTs = String(nowSec - 30);
    const sig =
      'v0=' +
      crypto.createHmac('sha256', secret).update(`v0:${validTs}:${rawBody}`).digest('hex');

    assert.equal(
      mod.verifySlackSignature({
        signingSecret: secret,
        signatureHeader: sig,
        timestampHeader: validTs,
        rawBody,
        nowSec,
      }),
      true,
    );

    assert.equal(
      mod.verifySlackSignature({
        signingSecret: secret,
        signatureHeader: 'v0=' + '0'.repeat(64),
        timestampHeader: validTs,
        rawBody,
        nowSec,
      }),
      false,
    );

    // Stale (> 300s) timestamp must be rejected
    assert.equal(
      mod.verifySlackSignature({
        signingSecret: secret,
        signatureHeader: sig,
        timestampHeader: String(nowSec - 600),
        rawBody,
        nowSec,
      }),
      false,
    );

    // Missing signing secret must fail closed
    assert.equal(
      mod.verifySlackSignature({
        signingSecret: '',
        signatureHeader: sig,
        timestampHeader: validTs,
        rawBody,
        nowSec,
      }),
      false,
    );
  });

  it('verifySwitchApiKey fails closed when unconfigured and verifies exact token via constant-time compare', async () => {
    const mod = await import('../src/slack/slack-security.js');
    assert.equal(mod.verifySwitchApiKey('abc', ''), false);
    assert.equal(mod.verifySwitchApiKey(undefined, 'expected-secret-token'), false);
    assert.equal(mod.verifySwitchApiKey('wrong', 'expected-secret-token'), false);
    assert.equal(mod.verifySwitchApiKey('expected-secret-token', 'expected-secret-token'), true);
  });

  it('validateExtractorDomain rejects shell metacharacters and path traversal', async () => {
    const safety = await import('../src/mcp/tools/safety.util.js');
    assert.equal(safety.validateExtractorDomain('greenhouse.io'), 'greenhouse.io');
    assert.throws(() => safety.validateExtractorDomain('$(whoami).com'));
    assert.throws(() => safety.validateExtractorDomain('evil"; rm -rf / #'));
    assert.throws(() => safety.validateExtractorDomain('../../etc/passwd'));
    assert.throws(() => safety.validateExtractorDomain('bad domain.com'));
  });

  it('createParserGitPr fails on git failure instead of returning simulated success and rejects unsafe domains/paths', async () => {
    const { createParserGitPr } = await import('../src/mcp/tools/git-pr.tool.js');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'switch-git-test-'));
    try {
      await assert.rejects(() =>
        createParserGitPr(tmpDir, '$(id).evil.com', [path.join(tmpDir, 'a.ts')]),
      );
      await assert.rejects(() =>
        createParserGitPr(tmpDir, 'example.com', ['/etc/passwd']),
      );
      // Not a git repo -> must throw rather than returning simulated success
      await assert.rejects(() =>
        createParserGitPr(tmpDir, 'example.com', [path.join(tmpDir, 'a.ts')]),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('runExtractorTest rejects spec paths outside apps/extension/src/content/extractors', async () => {
    const { runExtractorTest } = await import('../src/mcp/tools/test-runner.tool.js');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'switch-test-runner-'));
    try {
      await assert.rejects(() =>
        runExtractorTest(tmpDir, '/tmp/evil.spec.ts; touch /tmp/pwned'),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('generateExtractorSource safely escapes single quotes and code-injection attempts in selectors/domain', async () => {
    const { generateExtractorSource } = await import('../src/mcp/tools/codegen-extractor.tool.js');
    const source = generateExtractorSource('example.com', {
      hasJsonLd: false,
      suggestedExtractorType: 'adapter',
      identifiedSelectors: {
        titleSelector: "h1'); process.exit(1); ('",
        companySelector: '.company',
        descriptionSelector: '.desc',
      },
      extractedPreview: {
        title: "Engineer'; console.log('pwn",
        company: "Acme'; console.log('pwn",
      },
      confidence: 0.85,
    });

    assert.equal(source.includes("querySelector('h1'); process.exit(1)"), false);
    assert.equal(source.includes("company = 'Acme'; console.log"), false);
  });

  it('SlackController enforces Slack signature and Switch API key guards', async () => {
    const { UnauthorizedException } = await import('@nestjs/common');
    const { SlackSignatureGuard, SwitchApiKeyGuard } = await import('../src/slack/slack-security.js');
    const sigGuard = new SlackSignatureGuard();
    const apiGuard = new SwitchApiKeyGuard();

    const makeCtx = (headers: Record<string, string>, rawBody?: string) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ headers, rawBody: rawBody ? Buffer.from(rawBody) : undefined }),
        }),
      }) as any;

    assert.throws(() => sigGuard.canActivate(makeCtx({}, 'body')), UnauthorizedException);
    assert.throws(() => apiGuard.canActivate(makeCtx({})), UnauthorizedException);
  });

  it('escapeSlackMrkdwn neutralizes Slack links, code fences, and channel mentions', async () => {
    const { escapeSlackMrkdwn } = await import('../src/slack/slack-security.js');
    const escaped = escapeSlackMrkdwn('<!channel> <https://evil.com|Click> ```code```');
    assert.equal(escaped.includes('<'), false);
    assert.equal(escaped.includes('>'), false);
    assert.equal(escaped.includes('|'), false);
    assert.equal(escaped.includes('```'), false);
  });
});
