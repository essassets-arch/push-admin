import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { AdminProfile } from './types';

const API_INTERNAL_URL = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:4400').replace(
  /\/$/,
  '',
);

/**
 * Verifies the active admin session server-side before rendering protected App Router pages.
 * Never rotates refresh tokens inside a Server Component (where Set-Cookie cannot be written back).
 */
export async function requireServerAdmin(): Promise<AdminProfile> {
  const cookieStore = await cookies();
  const accessCookie = cookieStore.get('ess_push_access')?.value;

  if (!accessCookie) {
    redirect('/login');
  }

  try {
    const res = await fetch(`${API_INTERNAL_URL}/api/v1/auth/me`, {
      method: 'GET',
      headers: { Cookie: `ess_push_access=${accessCookie}` },
      cache: 'no-store',
    });

    if (res.ok) {
      const data = (await res.json()) as { admin?: AdminProfile };
      if (data.admin) return data.admin;
    }
  } catch {
    // Fall through cleanly to /login
  }

  redirect('/login');
}
