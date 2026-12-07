import type { Metadata } from 'next';
import HairDashboard from '@/components/hair/HairDashboard';

export const metadata: Metadata = { title: 'تحليل الشعر', robots: { index: false, follow: false } };

export default function ArHairHairDashboardRoute() {
  return <HairDashboard />;
}
