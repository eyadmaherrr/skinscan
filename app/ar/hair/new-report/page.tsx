import type { Metadata } from 'next';
import QuickReport from '@/components/hair/QuickReport';

export const metadata: Metadata = { title: 'تقرير شعر جديد', robots: { index: false, follow: false } };

export default function ArHairNewReportRoute() {
  return <QuickReport />;
}
