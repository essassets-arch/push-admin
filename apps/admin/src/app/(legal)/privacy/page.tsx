import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function PrivacyPolicyPage() {
  return (
    <div className="ess-pearl-glow min-h-screen px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-[28px] border border-[#ECEEF5] bg-white p-8 shadow-[0_14px_40px_rgba(15,23,42,0.05)] sm:p-10">
        <Link
          href="/overview"
          className="mb-7 inline-flex items-center gap-1.5 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-1.5 text-xs font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Notification Center
        </Link>

        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4F46E5]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0E1117]">Privacy Policy</h1>
            <p className="text-xs text-[#8E95A9]">
              Emperor Smart Solutions · Last updated December 2026
            </p>
          </div>
        </div>

        <div className="mt-7 space-y-6 text-sm leading-relaxed text-[#5D657A]">
          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              1. Information We Handle
            </h2>
            <p className="mt-1.5">
              The ESS Push Notification Center is an internal studio operations workspace used by
              authorized Emperor Smart Solutions team members to deliver opt-in push notifications to
              registered Android and iOS games. For each game installation, the platform stores only a
              random app-scoped installation identifier, masked push delivery token metadata, app
              version, language, timezone, and notification permission status. Hardware device
              identifiers (such as IMEI or MAC addresses) are never collected.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              2. Cookies &amp; Sessions
            </h2>
            <p className="mt-1.5">
              Essential session cookies are used strictly to keep authorized administrators signed in
              and protect workspace actions from unauthorized requests. Optional preference cookies
              remain disabled unless explicitly accepted through the Cookie Preferences control.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              3. Data Protection &amp; Player Control
            </h2>
            <p className="mt-1.5">
              Players can disable game notifications at any time through their device system
              notification settings. Administrators can disable or revoke individual device
              registrations from the Devices view, and revoked tokens are excluded from future
              campaigns. For privacy or deletion requests under applicable data protection laws
              (including India&apos;s DPDP Act), contact{' '}
              <a
                href="mailto:emperorsmartsolutions@gmail.com"
                className="font-semibold text-[#4F46E5] underline"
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
