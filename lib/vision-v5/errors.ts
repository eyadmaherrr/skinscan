import type { Locale } from '../i18n';
import type { QualityIssue, QualityIssueCode, ScanErrorCode } from '../skin-analysis/types';
import { v5Text } from './text';

/** Error with a stable code that the API maps to a friendly, localised message. */
export class ScanError extends Error {
  readonly code: ScanErrorCode;
  readonly issues: QualityIssue[];
  /** Internal measurements behind a quality rejection (evaluation only; never sent to clients). */
  diagnostics?: Record<string, number>;

  constructor(code: ScanErrorCode, issues: QualityIssue[] = [], detail?: string) {
    super(detail ?? code);
    this.name = 'ScanError';
    this.code = code;
    this.issues = issues;
  }
}

export function qualityIssue(code: QualityIssueCode, locale: Locale = 'en'): QualityIssue {
  return { code, message: v5Text(locale).quality[code] };
}

export function errorMessage(code: ScanErrorCode, locale: Locale = 'en'): string {
  return v5Text(locale).errors[code];
}

export function qualityFailure(codes: QualityIssueCode[], diagnostics?: Record<string, number>): ScanError {
  const error = new ScanError('image_quality', codes.map((c) => qualityIssue(c)));
  if (diagnostics) error.diagnostics = diagnostics;
  return error;
}
