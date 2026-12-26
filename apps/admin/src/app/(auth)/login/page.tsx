'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/lib/api-client';

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberBrowser, setRememberBrowser] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const nextFieldErrors: { email?: string; password?: string } = {};

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextFieldErrors.email = 'Please enter a valid work email address.';
    }
    if (!password || password.length < 8) {
      nextFieldErrors.password = 'Please enter your password.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        body: { email: trimmedEmail, password },
        skipAuthRetry: true,
      });

      const safeNext =
        nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.startsWith('/login')
          ? nextPath
          : '/overview';
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not reach the notification server. Please try again.');
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="ess-pearl-glow flex min-h-screen flex-col justify-between lg:flex-row">
      {/* Left Studio Editorial Showcase Panel */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-10 lg:w-[50%] lg:px-16 lg:py-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#111318] text-white shadow-[0_6px_16px_rgba(17,19,24,0.18)]">
              <Bell className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="font-display text-base font-bold tracking-tight text-[#0E1117]">
                ESS Push
              </p>
              <p className="text-xs text-[#8E95A9]">Emperor Smart Solutions</p>
            </div>
          </div>

          <span className="hidden items-center gap-2 rounded-full border border-[#ECEEF5] bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#5D657A] shadow-2xs sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
            Android &amp; iOS Ready
          </span>
        </div>

        <div className="my-12 max-w-lg lg:my-0">
          <h1 className="font-display text-3xl leading-[1.15] font-bold tracking-tight text-[#0E1117] sm:text-[42px]">
            One calm workspace for every game notification.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#5D657A]">
            Compose rich alerts, target individual titles or your full catalog, and track real
            player engagement across Android and iOS without juggling consoles.
          </p>

          {/* Clean Bento Capability Cards */}
          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[22px] border border-[#ECEEF5] bg-white/90 p-4 shadow-[0_4px_18px_rgba(15,23,42,0.03)] backdrop-blur-xs">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <p className="mt-3 text-sm font-semibold text-[#0E1117]">Per-Game Isolation</p>
              <p className="mt-1 text-xs leading-relaxed text-[#5D657A]">
                Every registered title keeps its own verified player audience and targeting toggle.
              </p>
            </div>

            <div className="rounded-[22px] border border-[#ECEEF5] bg-white/90 p-4 shadow-[0_4px_18px_rgba(15,23,42,0.03)] backdrop-blur-xs">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EDFBF3] text-[#15803D]">
                <Smartphone className="h-4 w-4" />
              </span>
              <p className="mt-3 text-sm font-semibold text-[#0E1117]">Honest Delivery Funnel</p>
              <p className="mt-1 text-xs leading-relaxed text-[#5D657A]">
                Clear separation between sent requests, confirmed displays, and player opens.
              </p>
            </div>

            <div className="rounded-[22px] border border-[#ECEEF5] bg-white/90 p-4 shadow-[0_4px_18px_rgba(15,23,42,0.03)] backdrop-blur-xs sm:col-span-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF8EB] text-[#B45309]">
                    <CalendarClock className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#0E1117]">
                      Rich Banners &amp; IST Scheduling
                    </p>
                    <p className="text-xs text-[#5D657A]">
                      Auto-optimized promotional banners, click destinations, and reusable templates.
                    </p>
                  </div>
                </div>
                <span className="hidden rounded-full bg-[#EDFBF3] px-2.5 py-1 text-[11px] font-semibold text-[#15803D] sm:inline-flex">
                  Live
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#8E95A9]">
          <span>© {new Date().getFullYear()} Emperor Smart Solutions</span>
          <span>·</span>
          <Link href="/privacy" className="transition-colors hover:text-[#0E1117]">
            Privacy Policy
          </Link>
          <span>·</span>
          <Link href="/terms" className="transition-colors hover:text-[#0E1117]">
            Terms of Use
          </Link>
        </div>
      </div>

      {/* Right Sign-In Floating Card */}
      <div className="flex flex-1 items-center justify-center px-6 py-10 sm:px-12">
        <div className="w-full max-w-[436px] rounded-[28px] border border-[#ECEEF5] bg-white p-8 shadow-[0_18px_50px_rgba(15,23,42,0.07)] sm:p-10">
          <div className="mb-7">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0E1117]">
              Welcome back
            </h2>
            <p className="mt-1.5 text-sm text-[#5D657A]">
              Sign in to manage game notifications and campaigns.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#FAD6D6] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                  }}
                  placeholder="name@emperorsmartsolutions.com"
                  className={`h-11 w-full rounded-2xl border bg-[#FAFBFD] pr-4 pl-11 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:bg-white focus:ring-2 ${
                    fieldErrors.email
                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#FEE2E2]'
                      : 'border-[#E2E5F0] focus:border-[#8B92F6] focus:ring-[#EEF0FF]'
                  }`}
                />
              </div>
              {fieldErrors.email && (
                <p className="mt-1.5 text-xs text-[#B91C1C]">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                  }}
                  placeholder="Enter your password"
                  className={`h-11 w-full rounded-2xl border bg-[#FAFBFD] pr-12 pl-11 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:bg-white focus:ring-2 ${
                    fieldErrors.password
                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#FEE2E2]'
                      : 'border-[#E2E5F0] focus:border-[#8B92F6] focus:ring-[#EEF0FF]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-2 text-[#8E95A9] transition-colors hover:bg-[#ECEEF5] hover:text-[#0E1117] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="mt-1.5 text-xs text-[#B91C1C]">{fieldErrors.password}</p>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#5D657A]">
                <input
                  type="checkbox"
                  checked={rememberBrowser}
                  onChange={(e) => setRememberBrowser(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#111318]"
                />
                Keep me signed in on this browser
              </label>
            </div>

            <Button type="submit" loading={submitting} className="mt-3 h-11 w-full">
              <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              {!submitting && <ArrowUpRight className="h-4 w-4" />}
            </Button>
          </form>

          <p className="mt-7 border-t border-[#F1F3F9] pt-5 text-center text-xs leading-relaxed text-[#8E95A9]">
            Need access or forgot your password? Contact your Studio Super Admin to reset your
            account.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F4F5FA]" />}>
      <LoginFormContent />
    </Suspense>
  );
}
