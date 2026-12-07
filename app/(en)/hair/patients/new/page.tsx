import type { Metadata } from 'next';
import NewPatient from '@/components/hair/NewPatient';

export const metadata: Metadata = { title: 'New hair patient', robots: { index: false, follow: false } };

export default function HairNewPatientRoute() {
  return <NewPatient />;
}
