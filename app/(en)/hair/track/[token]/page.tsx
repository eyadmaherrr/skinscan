import type { Metadata } from 'next';
import { TrackPage } from '@/components/hair/PatientPages';

export const metadata: Metadata = { title: 'Your hair progress', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function HairTrackPageRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackPage token={token} />;
}
