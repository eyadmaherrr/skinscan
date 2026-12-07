import type { Metadata } from 'next';
import AssessmentWorkspace from '@/components/hair/AssessmentWorkspace';

export const metadata: Metadata = { title: 'Hair assessment', robots: { index: false, follow: false } };

export default async function HairAssessmentWorkspaceRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssessmentWorkspace id={id} />;
}
