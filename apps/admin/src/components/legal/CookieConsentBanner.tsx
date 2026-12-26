'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Cookie, ShieldCheck } from 'lucide-react';
import { Button, Modal } from '@/components/ui/Primitives';

const CONSENT_STORAGE_KEY = 'ess_push_cookie_consent_v1';

interface ConsentState {
  version: 1;
  essential: true;
  analytics: boolean;
  savedAt: string;
}

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONSENT_STORAGE_KEY);
      if (!saved) {
        setVisible(true);
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
  }, []);

  const persist = (analytics: boolean) => {
    const record: ConsentState = {
      version: 1,
      essential: true,
      analytics,
      savedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
    setVisible(false);
    setPrefsOpen(false);
  };

  if (!visible && !prefsOpen) return null;

  return (
    <>
      {visible && (
        <div
          role="region"
          aria-label="Cookie and privacy preferences"
          className="fixed right-4 bottom-4 left-4 z-40 mx-auto max-w-3xl rounded-[26px] border border-[#ECEEF5] bg-white p-5 shadow-[0_18px_48px_rgba(15,23,42,0.12)] sm:flex sm:items-center sm:justify-between sm:gap-5"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4F46E5]">
              <Cookie className="h-4 w-4" />
            </span>
            <div>
              <p className="font-display text-sm font-bold text-[#0E1117]">
                Cookie &amp; Privacy Preferences
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#5D657A]">
                We use essential session cookies to keep you signed in securely. Optional diagnostic
                preferences stay off unless you choose to enable them. Review our{' '}
                <Link href="/privacy" className="font-medium text-[#4F46E5] underline">
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link href="/terms" className="font-medium text-[#4F46E5] underline">
                  Terms of Use
                </Link>
                .
              </p>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap items-center gap-2 sm:mt-0 sm:shrink-0">
            <Button variant="ghost" size="sm" onClick={() => setPrefsOpen(true)}>
              Manage Preferences
            </Button>
            <Button variant="secondary" size="sm" onClick={() => persist(false)}>
              Essential Only
            </Button>
            <Button variant="primary" size="sm" onClick={() => persist(true)}>
              Accept All
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        title="Manage Cookie Preferences"
        description="Choose how cookies are used in the ESS Notification Center."
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4 rounded-[20px] border border-[#ECEEF5] bg-[#F8F9FC] p-4">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
              <div>
                <p className="text-sm font-semibold text-[#0E1117]">Essential Session Cookies</p>
                <p className="mt-0.5 text-xs text-[#5D657A]">
                  Required to sign in safely, protect your session, and save workspace actions. Always active.
                </p>
              </div>
            </div>
            <span className="rounded-full bg-[#EDFBF3] px-3 py-1 text-[11px] font-semibold text-[#15803D]">
              Always On
            </span>
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-4 rounded-[20px] border border-[#ECEEF5] p-4 transition-colors hover:bg-[#FAFBFD]">
            <div>
              <p className="text-sm font-semibold text-[#0E1117]">Workspace Performance Insights</p>
              <p className="mt-0.5 text-xs text-[#5D657A]">
                Optional preference to help measure dashboard load responsiveness. No advertising trackers are used.
              </p>
            </div>
            <input
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(e) => setAnalyticsEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#CBD5E1] accent-[#111318]"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => persist(false)}>
              Essential Only
            </Button>
            <Button variant="primary" size="sm" onClick={() => persist(analyticsEnabled)}>
              Save Preferences
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
