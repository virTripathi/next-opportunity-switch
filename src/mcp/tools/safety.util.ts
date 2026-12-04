import * as path from 'node:path';

const SAFE_DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9.-]{0,98}[a-z0-9])?$/i;
const SAFE_REPORT_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Validates that a domain identifier contains only safe hostname characters
 * and no path traversal or shell metacharacters.
 */
export function validateExtractorDomain(domain: string): string {
  const trimmed = (domain || '').trim();
  if (!SAFE_DOMAIN_REGEX.test(trimmed) || trimmed.includes('..')) {
    throw new Error(`Invalid extractor domain "${domain}"`);
  }
  return trimmed;
}

/**
 * Validates that a report identifier is strictly alphanumeric/UUID-like.
 */
export function validateSafeReportId(reportId: string): string {
  const trimmed = (reportId || '').trim();
  if (!SAFE_REPORT_ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid report ID "${reportId}"`);
  }
  return trimmed;
}

/**
 * Validates that a URL uses http: or https:.
 */
export function validateSafeHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}"`);
  }
  return parsed.toString();
}

/**
 * Ensures targetPath resolves strictly inside allowedBaseDir.
 */
export function assertPathInsideDir(targetPath: string, allowedBaseDir: string): string {
  const resolvedBase = path.resolve(allowedBaseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path "${targetPath}" escapes allowed directory "${allowedBaseDir}"`);
  }
  return resolvedTarget;
}
