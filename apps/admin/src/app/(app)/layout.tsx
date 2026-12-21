import React from 'react';
import { AuthProvider } from '@/components/auth/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { ToastProvider } from '@/components/ui/Primitives';
import { requireServerAdmin } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireServerAdmin();

  return (
    <AuthProvider initialAdmin={admin}>
      <ToastProvider>
        <AppShell>{children}</AppShell>
      </ToastProvider>
    </AuthProvider>
  );
}
