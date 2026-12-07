/** Assessment statuses, in order. Safe to import on the client. */

export const STATUSES = [
  'draft',
  'images_uploaded',
  'analysis_pending',
  'analysis_completed',
  'awaiting_review',
  'doctor_reviewed',
  'approved',
  'published',
] as const;

export type AssessmentStatus = (typeof STATUSES)[number];

export function statusIndex(s: string): number {
  return STATUSES.indexOf(s as AssessmentStatus);
}

/** Status only moves forward automatically; going back happens only by editing after approval (see reopen). */
export function forward(current: string, next: AssessmentStatus): AssessmentStatus {
  return statusIndex(next) > statusIndex(current) ? next : (current as AssessmentStatus);
}

export const STATUS_LABELS: Record<AssessmentStatus, { en: string; ar: string }> = {
  draft: { en: 'Draft', ar: 'مسودة' },
  images_uploaded: { en: 'Images uploaded', ar: 'تم رفع الصور' },
  analysis_pending: { en: 'Analysis pending', ar: 'التحليل قيد الانتظار' },
  analysis_completed: { en: 'Analysis completed', ar: 'اكتمل التحليل' },
  awaiting_review: { en: 'Awaiting doctor review', ar: 'بانتظار مراجعة الطبيب' },
  doctor_reviewed: { en: 'Doctor reviewed', ar: 'راجعه الطبيب' },
  approved: { en: 'Approved', ar: 'معتمد' },
  published: { en: 'Published', ar: 'منشور' },
};
