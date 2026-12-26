import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileCheck2 } from 'lucide-react';

export default function TermsOfUsePage() {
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
            <FileCheck2 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0E1117]">Terms of Use</h1>
            <p className="text-xs text-[#8E95A9]">
              Emperor Smart Solutions · Last updated December 2026
            </p>
          </div>
        </div>

        <div className="mt-7 space-y-6 text-sm leading-relaxed text-[#5D657A]">
          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              1. Authorized Studio Use
            </h2>
            <p className="mt-1.5">
              Access to the ESS Push Notification Center is restricted to authorized Emperor Smart
              Solutions staff and designated campaign operators. Credentials must not be shared across
              individuals, and every campaign send, schedule change, and configuration edit is recorded
              in the immutable Activity Log.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              2. Responsible Messaging
            </h2>
            <p className="mt-1.5">
              Notifications sent through this center must comply with Google Play and Apple App Store
              Developer Policies, accurate audience targeting rules, and player opt-in preferences.
              Broad all-games broadcasts require explicit review of affected games and estimated reach
              prior to submission.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0E1117]">3. Contact</h2>
            <p className="mt-1.5">
              Questions regarding platform access or compliance should be directed to{' '}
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
