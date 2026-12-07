import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CompareView from '@/components/hair/CompareView';

export const metadata: Metadata = { title: 'Compare hair images', robots: { index: false, follow: false } };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);

export default async function HairCompareRoute({ searchParams }: { searchParams: Promise<Search> }) {
  const q = await searchParams;
  const patient = one(q.patient);
  if (!patient) notFound();
  return <CompareView patientId={patient} beforeId={one(q.before)} afterId={one(q.after)} comparisonId={one(q.id)} />;
}
