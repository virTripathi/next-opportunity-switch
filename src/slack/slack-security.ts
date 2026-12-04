import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { config } from '../config/index.js';

const SLACK_MAX_TIMESTAMP_SKEW_SECONDS = 300;

export interface SlackSignatureCheckInput {
  signingSecret: string;
  signatureHeader?: string;
  timestampHeader?: string;
  rawBody?: string | Buffer;
  nowSec?: number;
}

/**
 * Verifies Slack v0 HMAC-SHA256 request signatures with replay-window protection.
 */
export function verifySlackSignature(input: SlackSignatureCheckInput): boolean {
  const { signingSecret, signatureHeader, timestampHeader, rawBody } = input;
  if (!signingSecret || !signatureHeader || !timestampHeader || rawBody === undefined) {
    return false;
  }

  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || ts <= 0) {
    return false;
  }

  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > SLACK_MAX_TIMESTAMP_SKEW_SECONDS) {
    return false;
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const basestring = `v0:${timestampHeader}:${bodyStr}`;
  const expected =
    'v0=' + crypto.createHmac('sha256', signingSecret).update(basestring).digest('hex');

  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Constant-time verification of Switch API key (fails closed when unconfigured).
 */
export function verifySwitchApiKey(
  providedKey: string | undefined,
  expectedKey: string | undefined,
): boolean {
  if (!expectedKey || !providedKey) {
    return false;
  }

  const providedHash = crypto.createHash('sha256').update(providedKey).digest();
  const expectedHash = crypto.createHash('sha256').update(expectedKey).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Escapes untrusted strings for Slack mrkdwn to prevent link/mention injection.
 */
export function escapeSlackMrkdwn(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '&#124;')
    .replace(/```/g, '\'\'\'')
    .replace(/<!(channel|here|everyone)/gi, '(! $1');
}

@Injectable()
export class SlackSignatureGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      rawBody?: Buffer;
    }>();

    const signingSecret = config('slack.signingSecret', '');
    const sigRaw = req.headers['x-slack-signature'];
    const tsRaw = req.headers['x-slack-request-timestamp'];
    const signatureHeader = Array.isArray(sigRaw) ? sigRaw[0] : sigRaw;
    const timestampHeader = Array.isArray(tsRaw) ? tsRaw[0] : tsRaw;

    if (
      !verifySlackSignature({
        signingSecret,
        signatureHeader,
        timestampHeader,
        rawBody: req.rawBody,
      })
    ) {
      throw new UnauthorizedException('Invalid or missing Slack request signature');
    }

    return true;
  }
}

@Injectable()
export class SwitchApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
    }>();

    const expectedKey = config('app.switchApiKey', '');
    const headerKeyRaw = req.headers['x-switch-key'];
    const authRaw = req.headers['authorization'];
    const headerKey = Array.isArray(headerKeyRaw) ? headerKeyRaw[0] : headerKeyRaw;
    const authHeader = Array.isArray(authRaw) ? authRaw[0] : authRaw;
    const bearerKey = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const providedKey = headerKey || bearerKey;

    if (!verifySwitchApiKey(providedKey, expectedKey)) {
      throw new UnauthorizedException('Invalid or missing Switch API key');
    }

    return true;
  }
}
