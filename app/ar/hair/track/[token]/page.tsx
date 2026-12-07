import type { Metadata } from 'next';
import { TrackPage } from '@/components/hair/PatientPages';

export const metadata: Metadata = { title: 'متابعة شعرك', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function ArHairTrackPageRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackPage token={token} />;
}
