import type { Metadata } from 'next';
import { HairPatientSimple } from '@/components/hair/SimpleHair';

export const metadata: Metadata = { title: 'مريض الشعر', robots: { index: false, follow: false } };

export default async function ArHairPatientRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <HairPatientSimple id={id} />;
}
