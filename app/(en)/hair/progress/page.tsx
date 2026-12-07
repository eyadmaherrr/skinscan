import type { Metadata } from 'next';
import { ProgressPage } from '@/components/hair/PatientPages';

export const metadata: Metadata = { title: 'My hair progress', robots: { index: false, follow: false } };

export default function HairProgressPageRoute() {
  return <ProgressPage />;
}
