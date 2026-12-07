import type { Metadata } from 'next';
import HairDashboard from '@/components/hair/HairDashboard';

export const metadata: Metadata = { title: 'تحليل الشعر — متقدم', robots: { index: false, follow: false } };

export default function ArHairAdvancedRoute() {
  return <HairDashboard />;
}
