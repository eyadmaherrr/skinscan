import type { Metadata } from 'next';
import { HairReportView } from '@/components/hair/SimpleHair';

export const metadata: Metadata = { title: 'تقرير الشعر', robots: { index: false, follow: false } };

export default async function ArHairReportViewRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <HairReportView id={id} />;
}
