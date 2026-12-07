import type { Metadata } from 'next';
import { HairPatientSimple } from '@/components/hair/SimpleHair';

export const metadata: Metadata = { title: 'Hair patient', robots: { index: false, follow: false } };

export default async function HairPatientRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <HairPatientSimple id={id} />;
}
