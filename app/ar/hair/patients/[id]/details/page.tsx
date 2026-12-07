import type { Metadata } from 'next';
import PatientPage from '@/components/hair/PatientPage';

export const metadata: Metadata = { title: 'ملف الشعر', robots: { index: false, follow: false } };

export default async function ArHairPatientDetailsRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PatientPage id={id} />;
}
