'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { API_URL, apiFetch, setAuthToken } from '@/lib/api';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const refParam = searchParams.get('ref');
    if (refParam) {
      setMode('register');
      setReferralCode(refParam.trim().toUpperCase());
    } else if (searchParams.get('mode') === 'register') {
      setMode('register');
    }
    const oauthError = searchParams.get('error');
    if (oauthError) {
      setError(oauthError);
    }

    if (typeof window !== 'undefined' && window.location.hash) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const googleToken = hashParams.get('googleToken');
      if (googleToken) {
        setAuthToken(googleToken);
        window.history.replaceState(null, '', '/login');
        router.replace('/dashboard');
      }
    }
  }, [searchParams, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : {
              name,
              email,
              phone: phone || undefined,
              password,
              referralCode: referralCode.trim() || undefined,
            };

      const res = await apiFetch<{ accessToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setAuthToken(res.accessToken);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#F3ECE0] px-4 py-10 text-[#171412]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,rgba(242,106,27,0.1),rgba(217,195,165,0.22)_50%,transparent_80%)]"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-8 shadow-sm">
        <Link href="/" className="flex items-center justify-center">
          <img
            src="/smartprint-logo.jpg"
            alt="SmartPrint"
            className="h-20 w-auto rounded-xl object-contain"
          />
        </Link>

        <h1 className="mt-6 text-center text-xl font-bold tracking-tight text-[#171412]">
          {mode === 'login' ? 'Shopkeeper Sign In' : 'Create Shop Owner Account'}
        </h1>

        {error && (
          <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-[#5E5448]">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/50 px-3.5 py-2 text-sm text-[#171412] focus:border-[#F26A1B] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5E5448]">
                  Phone (Optional)
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/50 px-3.5 py-2 text-sm text-[#171412] focus:border-[#F26A1B] focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#5E5448]">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/50 px-3.5 py-2 text-sm text-[#171412] focus:border-[#F26A1B] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5E5448]">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/50 px-3.5 py-2 text-sm text-[#171412] focus:border-[#F26A1B] focus:outline-none"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-[#5E5448]">
                Referral Code (Optional)
              </label>
              <input
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="e.g. SP1A2B3C"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/50 px-3.5 py-2 text-sm uppercase text-[#171412] placeholder-[#786B5D] focus:border-[#F26A1B] focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-xl bg-[#F26A1B] py-2.5 text-sm font-semibold text-[#FAF6EE] shadow-xs transition-colors hover:bg-[#D8580E] disabled:opacity-50"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : 'Create Account'}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#D9C3A5]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[#786B5D]">or</span>
          <div className="h-px flex-1 bg-[#D9C3A5]" />
        </div>

        <button
          type="button"
          onClick={() => {
            const refQuery =
              mode === 'register' && referralCode.trim()
                ? `?ref=${encodeURIComponent(referralCode.trim().toUpperCase())}`
                : '';
            window.location.href = `${API_URL}/auth/google${refQuery}`;
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/70 px-4 py-2.5 text-sm font-semibold text-[#171412] transition-colors hover:bg-[#E9DEC9]"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          Continue with Google
        </button>

        <div className="mt-5 text-center text-sm text-[#5E5448]">
          {mode === 'login' ? (
            <>
              New shop owner?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className="font-semibold text-[#F26A1B] hover:underline"
              >
                Register here
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className="font-semibold text-[#F26A1B] hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>

        <p className="mt-5 border-t border-[#E9DEC9] pt-4 text-center text-xs text-[#786B5D]">
          By continuing, you agree to SmartPrint&apos;s{' '}
          <Link href="/terms" className="font-semibold text-[#4D443B] underline hover:text-[#171412]">
            Terms &amp; Conditions
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="font-semibold text-[#4D443B] underline hover:text-[#171412]">
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F3ECE0] text-[#5E5448]">
          Loading...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
