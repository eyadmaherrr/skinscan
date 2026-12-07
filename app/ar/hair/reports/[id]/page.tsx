import type { Metadata } from 'next';
import ReportEditor from '@/components/hair/ReportEditor';

export const metadata: Metadata = { title: 'تقرير الشعر', robots: { index: false, follow: false } };

export default async function ArHairReportEditorRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportEditor id={id} />;
}
