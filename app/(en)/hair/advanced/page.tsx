import type { Metadata } from 'next';
import HairDashboard from '@/components/hair/HairDashboard';

export const metadata: Metadata = { title: 'Hair analysis — advanced', robots: { index: false, follow: false } };

export default function HairAdvancedRoute() {
  return <HairDashboard />;
}
