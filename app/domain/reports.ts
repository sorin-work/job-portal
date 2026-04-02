export const REPORT_REASONS = {
  scam: 'Looks like a scam or asks for money',
  discriminatory: 'Discriminatory or offensive',
  misleading: 'Misleading: the job is not what it says',
  duplicate: 'Posted more than once',
  other: 'Something else',
} as const

export type ReportReason = keyof typeof REPORT_REASONS
export type ReportStatus = 'open' | 'dismissed' | 'actioned'
