import type { Metadata } from 'next';
import { HairHome } from '@/components/hair/SimpleHair';

export const metadata: Metadata = { title: 'Hair reports', robots: { index: false, follow: false } };

export default function HairHomeRoute() {
  return <HairHome />;
}
