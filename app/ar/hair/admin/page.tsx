import type { Metadata } from 'next';
import AdminPage from '@/components/hair/AdminPage';

export const metadata: Metadata = { title: 'صلاحيات وسجل الشعر', robots: { index: false, follow: false } };

export default function ArHairAdminPageRoute() {
  return <AdminPage />;
}
