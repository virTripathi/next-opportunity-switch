import {
  FeedbackTriageCategory,
  SwitchFeedbackTriageRequest,
  SwitchFeedbackTriageResult,
} from '@next-opportunity/shared-types';

export function evaluateFeedbackDiscrepancy(
  req: SwitchFeedbackTriageRequest,
): SwitchFeedbackTriageResult {
  const feedbackLower = (req.userFeedback || '').toLowerCase();
  const markdownLower = (req.pageMarkdown || '').toLowerCase();
  const matched = req.matchedSkills || [];
  const missing = req.missingSkills || [];

  // Check 1: Parser Truncation
  if (req.pageMarkdown.length < 300) {
    return {
      jobId: req.jobId,
      category: 'PARSER_TRUNCATION',
      rootCause:
        'The extracted job page markdown was unusually short (<300 chars), suggesting the parser truncated the role requirements.',
      suggestedAction: 'PATCH_PARSER',
      actionSummary:
        'Trigger Auto-PR workflow to update DOM extractor for more complete description extraction.',
      confidence: 0.92,
      slackThreadTs: req.slackThreadTs,
    };
  }

  // Check 2: Hard Filter / Visa / Citizenship mismatch
  const hardConstraintKeywords = [
    'visa',
    'sponsorship',
    'security clearance',
    'citizen',
    'relocation',
    'onsite only',
  ];
  const mentionsHardConstraint = hardConstraintKeywords.some(
    (kw) => feedbackLower.includes(kw) || markdownLower.includes(kw),
  );

  if (
    mentionsHardConstraint &&
    (markdownLower.includes('must be a us citizen') ||
      markdownLower.includes('no sponsorship') ||
      markdownLower.includes('cannot sponsor'))
  ) {
    return {
      jobId: req.jobId,
      category: 'USER_MISUNDERSTANDING',
      rootCause:
        'The job posting has a strict hard constraint (e.g. Visa Sponsorship: False or Citizenship requirement). The scoring engine correctly applied hard filtering.',
      suggestedAction: 'EXPLAIN_TO_USER',
      actionSummary:
        'Inform candidate that the role requires immediate work authorization or citizenship which disqualified the match.',
      confidence: 0.89,
      slackThreadTs: req.slackThreadTs,
    };
  }

  // Check 3: Skill Ontology Gap (user mentions a skill that exists in job markdown but is in missingSkills)
  const potentialSkills = feedbackLower.match(
    /\b(rust|kafka|kubernetes|aws|python|golang|go|react|node|typescript|docker|graphql|postgres|sql)\b/g,
  );

  if (potentialSkills && potentialSkills.length > 0) {
    const unmapped = potentialSkills.filter(
      (s) =>
        markdownLower.includes(s) &&
        !matched.some((m) => m.toLowerCase().includes(s)),
    );

    if (unmapped.length > 0) {
      return {
        jobId: req.jobId,
        category: 'ONTOLOGY_GAP',
        rootCause: `Candidate claims skills (${unmapped.join(', ')}) required by job, but skill ontology did not match them in CV extraction.`,
        suggestedAction: 'UPDATE_SKILL_SYNONYMS',
        actionSummary: `Add synonym mappings in ontology dictionary for: ${unmapped.join(', ')}.`,
        confidence: 0.86,
        slackThreadTs: req.slackThreadTs,
      };
    }
  }

  // Check 4: General Scoring Bias / Weight Tuning
  return {
    jobId: req.jobId,
    category: 'LLM_SCORING_BIAS',
    rootCause: `Candidate expressed disagreement with match score (${Math.round(req.originalScore * 100)}%). Coarse vs Fine scoring weights may need calibration.`,
    suggestedAction: 'NOOP',
    actionSummary:
      'Log discrepancy to training dataset for quarterly ranking model weight fine-tuning.',
    confidence: 0.75,
    slackThreadTs: req.slackThreadTs,
  };
}

