import type { Metadata } from 'next';
import PhoneCapture from '@/components/hair/PhoneCapture';

export const metadata: Metadata = { title: 'Capture scalp images', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function HairPhoneCaptureRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PhoneCapture token={token} />;
}
