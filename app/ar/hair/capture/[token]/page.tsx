import type { Metadata } from 'next';
import PhoneCapture from '@/components/hair/PhoneCapture';

export const metadata: Metadata = { title: 'تصوير فروة الرأس', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function ArHairPhoneCaptureRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PhoneCapture token={token} />;
}
