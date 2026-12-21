import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileCheck2 } from 'lucide-react';

export default function TermsOfUsePage() {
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
          <FileCheck2 className="h-6 w-6 text-[#1D4ED8]" />
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Terms of Use</h1>
        </div>
        <p className="mt-1 text-xs text-[#64748B]">Emperor Smart Solutions · Last updated December 2026</p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#334155]">
          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">1. Authorized Studio Use</h2>
            <p className="mt-1">
              Access to the ESS Push Notification Center is restricted to authorized Emperor Smart
              Solutions staff and designated campaign operators. Credentials must not be shared across
              individuals, and every campaign send, schedule change, and configuration edit is recorded
              in the immutable Activity Log.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">2. Responsible Messaging</h2>
            <p className="mt-1">
              Notifications sent through this center must comply with Google Play Developer Policies,
              accurate audience targeting rules, and player opt-in preferences. Broad all-games
              broadcasts require explicit review of affected games and estimated reach prior to
              submission.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-bold text-[#0F172A]">3. Contact</h2>
            <p className="mt-1">
              Questions regarding platform access or compliance should be directed to{' '}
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
