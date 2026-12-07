import type { Metadata } from 'next';
import { ProgressPage } from '@/components/hair/PatientPages';

export const metadata: Metadata = { title: 'متابعة شعري', robots: { index: false, follow: false } };

export default function ArHairProgressPageRoute() {
  return <ProgressPage />;
}
