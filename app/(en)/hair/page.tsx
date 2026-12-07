import type { Metadata } from 'next';
import HairDashboard from '@/components/hair/HairDashboard';

export const metadata: Metadata = { title: 'Hair analysis', robots: { index: false, follow: false } };

export default function HairHairDashboardRoute() {
  return <HairDashboard />;
}
