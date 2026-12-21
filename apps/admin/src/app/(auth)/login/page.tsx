'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Bell, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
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
    <div className="flex min-h-screen flex-col justify-between bg-[#F6F7F9] lg:flex-row">
      {/* Left Studio Brand Panel */}
      <div className="flex flex-col justify-between bg-[#0B1528] px-8 py-10 text-white lg:w-[44%] lg:px-14 lg:py-14">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1D4ED8] text-white shadow-sm">
            <Bell className="h-5 w-5" />
          </span>
          <div>
            <p className="font-display text-base font-bold tracking-tight">ESS Push Center</p>
            <p className="text-xs text-[#94A3B8]">Emperor Smart Solutions</p>
          </div>
        </div>

        <div className="my-12 max-w-md lg:my-0">
          <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            One workspace for every game notification.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#CBD5E1]">
            Compose, preview, target, and schedule player notifications across your entire Android
            game catalog without switching consoles.
          </p>

          <div className="mt-8 space-y-3 border-t border-[#1E3050] pt-6 text-xs text-[#CBD5E1]">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#60A5FA]" />
              <span>Strict per-game audience isolation across all registered titles</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#60A5FA]" />
              <span>Honest delivery metrics separating Firebase acceptance from opens</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#60A5FA]" />
              <span>Reusable English & Hindi templates with safe scheduled delivery</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-[#64748B]">
          <span>© {new Date().getFullYear()} Emperor Smart Solutions</span>
          <span>·</span>
          <Link href="/privacy" className="hover:text-[#CBD5E1]">
            Privacy Policy
          </Link>
          <span>·</span>
          <Link href="/terms" className="hover:text-[#CBD5E1]">
            Terms of Use
          </Link>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex flex-1 items-center justify-center px-6 py-12 sm:px-12">
        <div className="w-full max-w-[420px] rounded-2xl border border-[#E4E8F0] bg-white p-8 shadow-sm">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
              Sign in
            </h2>
            <p className="mt-1 text-sm text-[#475569]">
              Sign in to manage game notifications and campaigns.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-sm text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-[#334155]">
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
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
                  className={`h-10 w-full rounded-lg border bg-white pr-3.5 pl-10 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 ${
                    fieldErrors.email
                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#FEE2E2]'
                      : 'border-[#CBD5E1] focus:border-[#1D4ED8] focus:ring-[#DBEAFE]'
                  }`}
                />
              </div>
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-[#334155]">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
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
                  className={`h-10 w-full rounded-lg border bg-white pr-11 pl-10 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 ${
                    fieldErrors.password
                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#FEE2E2]'
                      : 'border-[#CBD5E1] focus:border-[#1D4ED8] focus:ring-[#DBEAFE]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.password}</p>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#475569]">
                <input
                  type="checkbox"
                  checked={rememberBrowser}
                  onChange={(e) => setRememberBrowser(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#1D4ED8]"
                />
                Keep me signed in on this browser
              </label>
            </div>

            <Button type="submit" loading={submitting} className="mt-2 h-10 w-full">
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <p className="mt-6 border-t border-[#E4E8F0] pt-4 text-center text-xs text-[#64748B]">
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
    <Suspense fallback={<div className="min-h-screen bg-[#F6F7F9]" />}>
      <LoginFormContent />
    </Suspense>
  );
}
