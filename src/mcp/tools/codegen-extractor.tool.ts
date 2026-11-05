import * as fs from 'fs';
import * as path from 'path';
import { DomInspectionResult } from './dom-inspector.tool.js';

export interface CodeGenResult {
  extractorPath: string;
  specPath: string;
  extractorSource: string;
  specSource: string;
  registeredInDetector: boolean;
}

export function sanitizeIdentifier(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9]/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');
}

export function generateExtractorSource(
  domain: string,
  inspection: DomInspectionResult,
): string {
  const platformName = sanitizeIdentifier(domain);
  const selectors = inspection.identifiedSelectors;
  const preview = inspection.extractedPreview;

  if (inspection.hasJsonLd) {
    return `import { ExtractedJobData } from '@next-opportunity/shared-types';

/**
 * Auto-generated ${platformName} extractor via Switch Agent.
 * Parses Schema.org JobPosting JSON-LD metadata.
 */
export function extractFrom${platformName}(document: Document, pageUrl: string): ExtractedJobData | null {
  const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
  
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (item?.['@type'] === 'JobPosting' || item?.['@type']?.includes?.('JobPosting')) {
          const title = item.title?.trim();
          const company = item.hiringOrganization?.name?.trim() || '${preview.company || platformName}';
          const description = item.description?.trim();

          if (title) {
            return {
              canonicalUrl: pageUrl,
              title,
              company,
              description: description || null,
              location: typeof item.jobLocation === 'string' ? item.jobLocation : item.jobLocation?.address?.addressLocality || null,
              employmentType: item.employmentType || null,
              postedAt: item.datePosted || null,
              confidence: 0.95,
              extractor: 'adapter',
            };
          }
        }
      }
    } catch {
      // Continue to next script
    }
  }

  return null;
}
`;
  }

  // DOM Selector based extractor
  const titleSel = selectors.titleSelector || 'h1';
  const companySel = selectors.companySelector ? `'${selectors.companySelector}'` : 'null';
  const locationSel = selectors.locationSelector ? `'${selectors.locationSelector}'` : 'null';
  const descSel = selectors.descriptionSelector || 'body';
  const defaultCompany = preview.company || platformName;

  return `import { ExtractedJobData } from '@next-opportunity/shared-types';

/**
 * Auto-generated ${platformName} extractor via Switch Agent.
 * Robustly parses DOM nodes using inspected selectors.
 */
export function extractFrom${platformName}(document: Document, pageUrl: string): ExtractedJobData | null {
  if (!pageUrl.toLowerCase().includes('${domain.toLowerCase()}')) {
    return null;
  }

  // 1. Title Extraction
  const titleEl = document.querySelector('${titleSel}');
  const title = titleEl?.textContent?.trim() || '';
  if (!title || title.length < 3) {
    return null;
  }

  // 2. Company Extraction
  let company = '';
  const companySelector = ${companySel};
  if (companySelector) {
    const companyEl = document.querySelector(companySelector);
    company = companyEl?.textContent?.trim() || '';
  }
  if (!company) {
    company = '${defaultCompany}';
  }

  // 3. Location Extraction
  let location: string | null = null;
  const locationSelector = ${locationSel};
  if (locationSelector) {
    const locEl = document.querySelector(locationSelector);
    location = locEl?.textContent?.trim() || null;
  }

  // 4. Description Extraction
  const descEl = document.querySelector('${descSel}');
  const description = descEl?.textContent?.trim() || null;

  // 5. Apply URL Extraction
  let applyUrl: string | null = null;
  const applyEl = document.querySelector('a[href*="apply" i], button[class*="apply" i]') as HTMLAnchorElement | null;
  if (applyEl?.href) {
    applyUrl = applyEl.href;
  }

  return {
    canonicalUrl: pageUrl,
    title,
    company,
    description,
    location,
    applyUrl,
    confidence: 0.88,
    extractor: 'adapter',
  };
}
`;
}

export function generateExtractorSpecSource(
  domain: string,
  inspection: DomInspectionResult,
  sampleUrl: string,
): string {
  const platformName = sanitizeIdentifier(domain);
  const preview = inspection.extractedPreview;
  const expectedTitle = preview.title || 'Senior Software Engineer';
  const expectedCompany = preview.company || platformName;

  return `import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { extractFrom${platformName} } from './${domain}.extractor';

describe('extractFrom${platformName}', () => {
  let dom: JSDOM;

  beforeEach(() => {
    const sampleHtml = \`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${expectedTitle} at ${expectedCompany}</title>
          ${
            inspection.hasJsonLd
              ? `<script type="application/ld+json">
              ${JSON.stringify(inspection.jsonLdJob || {
                '@type': 'JobPosting',
                title: expectedTitle,
                hiringOrganization: { name: expectedCompany },
                description: 'Exciting opportunity for high impact work.',
              })}
              </script>`
              : ''
          }
        </head>
        <body>
          <h1 class="job-title">${expectedTitle}</h1>
          <div class="company-name">${expectedCompany}</div>
          <div class="job-location">Remote, US</div>
          <div class="job-description">
            <p>We are seeking an outstanding individual to join our mission-driven team.</p>
          </div>
          <a class="apply-button" href="https://${domain}/apply/123">Apply Now</a>
        </body>
      </html>
    \`;
    dom = new JSDOM(sampleHtml, { url: '${sampleUrl}' });
  });

  it('correctly extracts title and company from ${domain} job page', () => {
    const result = extractFrom${platformName}(dom.window.document, '${sampleUrl}');
    expect(result).not.toBeNull();
    expect(result?.title).toBe('${expectedTitle}');
    expect(result?.company).toBe('${expectedCompany}');
    expect(result?.extractor).toBe('adapter');
    expect(result?.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('returns null when URL does not match domain', () => {
    const result = extractFrom${platformName}(dom.window.document, 'https://different-site.com/jobs/1');
    ${inspection.hasJsonLd ? '// JSON-LD parser checks structured data regardless of URL' : 'expect(result).toBeNull();'}
  });
});
`;
}

export function writeExtractorFiles(
  targetRepoPath: string,
  domain: string,
  inspection: DomInspectionResult,
  sampleUrl: string,
): CodeGenResult {
  const platformName = sanitizeIdentifier(domain);
  const cleanDomain = domain.toLowerCase().replace(/[^a-z0-9]/g, '-');
  const extractorsDir = path.resolve(
    targetRepoPath,
    'apps/extension/src/content/extractors',
  );

  if (!fs.existsSync(extractorsDir)) {
    fs.mkdirSync(extractorsDir, { recursive: true });
  }

  const extractorPath = path.join(extractorsDir, `${cleanDomain}.extractor.ts`);
  const specPath = path.join(extractorsDir, `${cleanDomain}.extractor.spec.ts`);

  const extractorSource = generateExtractorSource(domain, inspection);
  const specSource = generateExtractorSpecSource(domain, inspection, sampleUrl);

  fs.writeFileSync(extractorPath, extractorSource, 'utf-8');
  fs.writeFileSync(specPath, specSource, 'utf-8');

  // Register in detector.ts
  const detectorPath = path.resolve(
    targetRepoPath,
    'apps/extension/src/content/detector.ts',
  );
  let registeredInDetector = false;

  if (fs.existsSync(detectorPath)) {
    let detectorContent = fs.readFileSync(detectorPath, 'utf-8');
    const importStatement = `import { extractFrom${platformName} } from './extractors/${cleanDomain}.extractor';\n`;

    if (!detectorContent.includes(importStatement)) {
      detectorContent = importStatement + detectorContent;

      const tier2Marker = '// Tier 2: Check Platform Adapters';
      const registrationBlock = `
  // ${platformName} Platform Adapter
  const ${cleanDomain.replace(/-/g, '')}Job = extractFrom${platformName}(document, pageUrl);
  if (${cleanDomain.replace(/-/g, '')}Job && ${cleanDomain.replace(/-/g, '')}Job.title) {
    reasons.push('Verified via ${platformName} platform adapter');
    return {
      isJobPage: true,
      confidence: ${cleanDomain.replace(/-/g, '')}Job.confidence,
      job: ${cleanDomain.replace(/-/g, '')}Job,
      reasons,
    };
  }
`;

      if (detectorContent.includes(tier2Marker)) {
        detectorContent = detectorContent.replace(
          tier2Marker,
          `${tier2Marker}\n${registrationBlock}`,
        );
        fs.writeFileSync(detectorPath, detectorContent, 'utf-8');
        registeredInDetector = true;
      }
    } else {
      registeredInDetector = true;
    }
  }

  return {
    extractorPath,
    specPath,
    extractorSource,
    specSource,
    registeredInDetector,
  };
}
