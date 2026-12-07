import type { Metadata } from 'next';
import AdminPage from '@/components/hair/AdminPage';

export const metadata: Metadata = { title: 'Hair access and audit', robots: { index: false, follow: false } };

export default function HairAdminPageRoute() {
  return <AdminPage />;
}
