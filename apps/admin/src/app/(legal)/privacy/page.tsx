import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-2xl border border-[#E4E8F0] bg-white p-8 shadow-xs">
        <Link
          href="/overview"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Notification Center
        </Link>

        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-6 w-6 text-[#1D4ED8]" />
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Privacy Policy</h1>
        </div>
        <p className="mt-1 text-xs text-[#64748B]">Emperor Smart Solutions · Last updated December 2026</p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#334155]">
          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">1. Information We Handle</h2>
            <p className="mt-1">
              The ESS Push Notification Center is an internal studio operations workspace used by
              authorized Emperor Smart Solutions team members to deliver opt-in push notifications to
              registered Android games. For each game installation, the platform stores only a
              random app-scoped installation identifier, masked push delivery token metadata, app
              version, language, timezone, and notification permission status. Hardware device
              identifiers (such as IMEI or MAC addresses) are never collected.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">2. Cookies & Sessions</h2>
            <p className="mt-1">
              Essential session cookies are used strictly to keep authorized administrators signed in
              and protect workspace actions from unauthorized requests. Optional preference cookies
              remain disabled unless explicitly accepted through the Cookie Preferences control.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">3. Data Protection & Player Control</h2>
            <p className="mt-1">
              Players can disable game notifications at any time through Android system notification
              settings. Administrators can disable or revoke individual device registrations from the
              Devices view, and revoked tokens are excluded from future campaigns. For privacy or
              deletion requests under applicable data protection laws (including India&apos;s DPDP Act),
              contact{' '}
              <a
                href="mailto:emperorsmartsolutions@gmail.com"
                className="font-medium text-[#1D4ED8] underline"
              >
                emperorsmartsolutions@gmail.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
