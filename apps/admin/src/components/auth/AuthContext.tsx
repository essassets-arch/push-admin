'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PermissionCode } from '@ess-push/shared';
import { apiFetch } from '@/lib/api-client';
import type { AdminProfile } from '@/lib/types';

interface AuthContextValue {
  admin: AdminProfile;
  hasPermission: (perm: PermissionCode) => boolean;
  signOut: () => Promise<void>;
  signingOut: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  initialAdmin,
  children,
}: {
  initialAdmin: AdminProfile;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [admin] = useState<AdminProfile>(initialAdmin);
  const [signingOut, setSigningOut] = useState(false);

  const hasPermission = useCallback(
    (perm: PermissionCode) => admin.permissions.includes(perm),
    [admin.permissions],
  );

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Proceed to sign-in screen even if session already expired
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }, [router]);

  const value = useMemo(
    () => ({ admin, hasPermission, signOut, signingOut }),
    [admin, hasPermission, signOut, signingOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
