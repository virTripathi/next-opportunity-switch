import * as cheerio from 'cheerio';
import { MissedJobDomSnapshot } from '@next-opportunity/shared-types';

export interface DomInspectionResult {
  hasJsonLd: boolean;
  jsonLdJob?: Record<string, unknown>;
  suggestedExtractorType: 'json-ld' | 'adapter' | 'heuristic';
  identifiedSelectors: {
    titleSelector?: string;
    companySelector?: string;
    locationSelector?: string;
    descriptionSelector?: string;
    applyUrlSelector?: string;
  };
  extractedPreview: {
    title?: string;
    company?: string;
    location?: string;
    descriptionSnippet?: string;
    applyUrl?: string;
  };
  confidence: number;
}

export function inspectDomSnapshot(
  snapshot: MissedJobDomSnapshot | string,
  url: string,
): DomInspectionResult {
  const html = typeof snapshot === 'string' ? snapshot : snapshot.htmlSnippet || '';
  const $ = cheerio.load(html);

  // 1. Check for Schema.org JSON-LD
  let jsonLdJob: Record<string, unknown> | undefined;
  let hasJsonLd = false;

  $('script[type="application/ld+json"]').each((_, elem) => {
    try {
      const content = $(elem).html() || '';
      const parsed = JSON.parse(content);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        if (item?.['@type'] === 'JobPosting' || item?.['@type']?.includes?.('JobPosting')) {
          jsonLdJob = item;
          hasJsonLd = true;
          break;
        }
      }
    } catch {
      // ignore invalid json-ld
    }
  });

  if (hasJsonLd && jsonLdJob) {
    const title = (jsonLdJob.title as string) || '';
    const hiringOrg = (jsonLdJob.hiringOrganization as Record<string, unknown>) || {};
    const company = (hiringOrg.name as string) || '';
    const desc = (jsonLdJob.description as string) || '';

    return {
      hasJsonLd: true,
      jsonLdJob,
      suggestedExtractorType: 'json-ld',
      identifiedSelectors: {},
      extractedPreview: {
        title,
        company,
        descriptionSnippet: desc.slice(0, 300),
      },
      confidence: 0.95,
    };
  }

  // 2. DOM Selector Inspection
  const titleSelectors = [
    'h1',
    '[data-automation-id="jobTitle"]',
    '.job-title',
    '.posting-headline h2',
    '.job-header h1',
    '[class*="title" i]',
  ];

  let detectedTitle = '';
  let chosenTitleSelector = '';

  for (const sel of titleSelectors) {
    const el = $(sel).first();
    const text = el.text().trim();
    if (text.length >= 3 && text.length <= 150) {
      detectedTitle = text;
      chosenTitleSelector = sel;
      break;
    }
  }

  const companySelectors = [
    '[data-automation-id="companyName"]',
    '.company-name',
    '.employer',
    'meta[property="og:site_name"]',
    '[class*="company" i]',
  ];

  let detectedCompany = '';
  let chosenCompanySelector = '';

  for (const sel of companySelectors) {
    let text = '';
    if (sel.startsWith('meta')) {
      text = $(sel).attr('content')?.trim() || '';
    } else {
      text = $(sel).first().text().trim();
    }
    if (text.length >= 2 && text.length <= 100) {
      detectedCompany = text;
      chosenCompanySelector = sel;
      break;
    }
  }

  // Infer company from hostname if not detected
  if (!detectedCompany) {
    try {
      const parsedUrl = new URL(url);
      const hostParts = parsedUrl.hostname.replace(/^www\./, '').split('.');
      if (hostParts.length >= 2) {
        detectedCompany = hostParts[0].charAt(0).toUpperCase() + hostParts[0].slice(1);
      }
    } catch {
      // noop
    }
  }

  const locationSelectors = [
    '[data-automation-id="jobLocation"]',
    '.location',
    '.job-location',
    '[class*="location" i]',
  ];

  let detectedLocation = '';
  let chosenLocationSelector = '';

  for (const sel of locationSelectors) {
    const text = $(sel).first().text().trim();
    if (text.length >= 2 && text.length <= 100) {
      detectedLocation = text;
      chosenLocationSelector = sel;
      break;
    }
  }

  const descSelectors = [
    '[data-automation-id="jobPostingDescription"]',
    '#job-description',
    '.job-description',
    '.description',
    '.posting-requirements',
    'article',
    'main',
  ];

  let detectedDesc = '';
  let chosenDescSelector = '';

  for (const sel of descSelectors) {
    const text = $(sel).first().text().trim();
    if (text.length >= 100) {
      detectedDesc = text.slice(0, 300);
      chosenDescSelector = sel;
      break;
    }
  }

  const applySelectors = [
    'a[href*="apply" i]',
    'button[class*="apply" i]',
    'a[class*="apply" i]',
    '[data-automation-id*="apply" i]',
  ];

  let chosenApplySelector = '';
  for (const sel of applySelectors) {
    if ($(sel).length > 0) {
      chosenApplySelector = sel;
      break;
    }
  }

  const confidence = detectedTitle && detectedCompany ? 0.85 : detectedTitle ? 0.65 : 0.4;

  return {
    hasJsonLd: false,
    suggestedExtractorType: 'adapter',
    identifiedSelectors: {
      titleSelector: chosenTitleSelector || 'h1',
      companySelector: chosenCompanySelector || undefined,
      locationSelector: chosenLocationSelector || undefined,
      descriptionSelector: chosenDescSelector || 'body',
      applyUrlSelector: chosenApplySelector || undefined,
    },
    extractedPreview: {
      title: detectedTitle,
      company: detectedCompany,
      location: detectedLocation,
      descriptionSnippet: detectedDesc,
    },
    confidence,
  };
}

