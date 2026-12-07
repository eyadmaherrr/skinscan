import type { Metadata } from 'next';
import ReportEditor from '@/components/hair/ReportEditor';

export const metadata: Metadata = { title: 'Hair report', robots: { index: false, follow: false } };

export default async function HairReportEditorRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportEditor id={id} />;
}
