import type { Metadata } from 'next';
import { HairHome } from '@/components/hair/SimpleHair';

export const metadata: Metadata = { title: 'تقارير الشعر', robots: { index: false, follow: false } };

export default function ArHairHomeRoute() {
  return <HairHome />;
}
