'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useState } from 'react';

interface AuthFormProps {
  mode: 'login' | 'register';
  nextPath?: string;
}

export function AuthForm({ mode, nextPath = '/orders' }: AuthFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [role, setRole] = useState<'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER'>('BUYER_CAFE');
  const [countryCode, setCountryCode] = useState('ET');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Email and password are required.');
      return;
    }
    if (mode === 'register' && (!fullName.trim() || !orgName.trim())) {
      setErrorMsg('Enter your full name and organization name.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email: email.trim(), password }
          : {
              email: email.trim(),
              password,
              fullName: fullName.trim(),
              orgName: orgName.trim(),
              accountType: role,
              countryCode,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(body?.error?.message ?? 'Authentication failed. Check your details and try again.');
        return;
      }

      const safeNext = /^\/(?!\/|\\)/.test(nextPath) ? nextPath : '/orders';
      window.dispatchEvent(new Event('kaffaflow:auth-changed'));
      router.push(safeNext);
      router.refresh();
    } catch {
      setErrorMsg('Network error. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {errorMsg && (
        <div
          id="auth-error"
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--r-sm)] bg-danger-bg p-3.5 text-[0.875rem] text-danger"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {mode === 'register' && (
        <>
          <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
            Full name
            <input
              type="text"
              autoComplete="name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              aria-describedby={errorMsg ? 'auth-error' : undefined}
              className="kf-input"
              placeholder="Selamawit Bekele"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
            Organization name
            <input
              type="text"
              autoComplete="organization"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="kf-input"
              placeholder="Bole Atlas Espresso Bar"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
              Account role
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as 'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER')
                }
                className="kf-input"
              >
                <option value="BUYER_CAFE">Addis cafe buyer (ETB)</option>
                <option value="BUYER_INTL">International roaster (USD)</option>
                <option value="ROASTER_EXPORTER">Licensed exporter / roaster</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
              Country code
              <input
                type="text"
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                className="kf-input data-mono"
                placeholder="ET"
              />
            </label>
          </div>
        </>
      )}

      <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
        Email address
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={errorMsg ? 'auth-error' : undefined}
          className="kf-input"
          placeholder="buyer@roastery.example"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
        Password
        <input
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={mode === 'register' ? 10 : 1}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={errorMsg ? 'auth-error' : undefined}
          className="kf-input"
          placeholder={mode === 'register' ? 'Minimum 10 characters' : 'Enter password'}
        />
      </label>

      <button type="submit" disabled={submitting} className="kf-btn-primary w-full">
        {submitting ? (
          <>
            <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
            {mode === 'login' ? 'Signing in…' : 'Creating account…'}
          </>
        ) : mode === 'login' ? (
          'Sign in'
        ) : (
          'Create organization account'
        )}
      </button>

      <p className="text-center text-[0.875rem] text-ink-secondary">
        {mode === 'login' ? (
          <>
            New to KaffaFlow?{' '}
            <Link href="/register" className="kf-link font-medium">
              Register an organization
            </Link>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <Link href="/login" className="kf-link font-medium">
              Sign in
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
