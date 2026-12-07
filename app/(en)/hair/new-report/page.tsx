import type { Metadata } from 'next';
import QuickReport from '@/components/hair/QuickReport';

export const metadata: Metadata = { title: 'New hair report', robots: { index: false, follow: false } };

export default function HairNewReportRoute() {
  return <QuickReport />;
}
