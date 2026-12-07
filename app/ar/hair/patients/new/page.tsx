import type { Metadata } from 'next';
import NewPatient from '@/components/hair/NewPatient';

export const metadata: Metadata = { title: 'مريض شعر جديد', robots: { index: false, follow: false } };

export default function ArHairNewPatientRoute() {
  return <NewPatient />;
}
