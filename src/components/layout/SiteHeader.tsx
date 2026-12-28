'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu, Wifi, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDataSaver } from '@/components/layout/DataSaverProvider';
import type { SessionUser } from '@/lib/contracts';

const NAV_LINKS = [
  { href: '/lots', label: 'Lots' },
  { href: '/origins', label: 'Origins' },
  { href: '/compliance', label: 'Compliance' },
  { href: '/roasters', label: 'Roasters' },
  { href: '/orders', label: 'Orders' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { dataSaver, autoDetected, toggleDataSaver } = useDataSaver();
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    let active = true;
    const loadSession = () => {
      fetch('/api/auth/me', { credentials: 'include' })
        .then(async (res) => {
          if (!res.ok) return null;
          const data = (await res.json()) as { user?: SessionUser } | SessionUser;
          if (data && typeof data === 'object' && 'id' in data) return data;
          if (data && typeof data === 'object' && 'user' in data) return data.user ?? null;
          return null;
        })
        .then((session) => {
          if (active) setUser(session);
        })
        .catch(() => {
          if (active) setUser(null);
        });
    };

    loadSession();
    window.addEventListener('kaffaflow:auth-changed', loadSession);
    return () => {
      active = false;
      window.removeEventListener('kaffaflow:auth-changed', loadSession);
    };
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setUser(null);
    window.dispatchEvent(new Event('kaffaflow:auth-changed'));
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-canvas">
      <div className="kf-container flex min-h-[60px] flex-wrap items-center justify-between gap-3 py-2">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2.5 text-ink no-underline"
          aria-label="KaffaFlow home"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            className="shrink-0 text-gold-ink"
            aria-hidden="true"
          >
            <path
              d="M6 1L11 6L6 11L1 6L6 1Z"
              stroke="currentColor"
              strokeWidth="1.25"
            />
          </svg>
          <span className="font-display text-[1.45rem] font-semibold leading-none tracking-[-0.02em]">
            KaffaFlow
          </span>
        </Link>

        {/* Desktop primary navigation (strictly <=5 single-word links) */}
        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center px-3 text-[0.9375rem] transition-colors ${
                  active
                    ? 'font-semibold text-ink underline decoration-[var(--color-accent-gold-ink)] underline-offset-[10px]'
                    : 'font-normal text-ink-secondary hover:text-ink'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right utility controls */}
        <div className="hidden items-center gap-3 lg:flex">
          <button
            type="button"
            onClick={toggleDataSaver}
            aria-pressed={dataSaver}
            title={
              autoDetected && dataSaver
                ? 'Addis 3G Data-Saver auto-enabled for slow connection'
                : 'Toggle low-bandwidth Data-Saver mode'
            }
            className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--r-sm)] border px-3 text-[0.8125rem] font-medium transition-colors ${
              dataSaver
                ? 'border-verified bg-verified-bg text-verified'
                : 'border-control bg-transparent text-ink-secondary hover:border-ink hover:text-ink'
            }`}
          >
            {dataSaver ? (
              <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Wifi className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{dataSaver ? 'Data-Saver on' : 'Data-Saver'}</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                href="/orders"
                className="inline-flex min-h-[44px] items-center px-2 text-[0.875rem] font-medium text-ink-secondary hover:text-ink"
              >
                {user.fullName.split(' ')[0]}
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--r-sm)] px-2 text-[0.875rem] text-ink-secondary hover:text-ink"
              >
                Sign out
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center px-2.5 text-[0.9375rem] font-medium text-ink kf-link"
            >
              Sign in
            </Link>
          )}
        </div>

        {/* Mobile menu button (<1024px) */}
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--r-sm)] border border-control text-ink lg:hidden"
        >
          {menuOpen ? (
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Mobile Drawer */}
      {menuOpen && (
        <div
          id="mobile-nav-drawer"
          className="border-t border-hairline bg-surface lg:hidden"
        >
          <nav
            aria-label="Mobile primary"
            className="kf-container flex flex-col gap-1 py-4"
          >
            {NAV_LINKS.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] items-center border-b border-hairline px-1 text-[1rem] ${
                    active ? 'font-semibold text-ink' : 'text-ink-secondary'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}

            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                onClick={toggleDataSaver}
                aria-pressed={dataSaver}
                className={`flex min-h-[44px] cursor-pointer items-center justify-between rounded-[var(--r-sm)] border px-3 text-[0.9375rem] font-medium ${
                  dataSaver
                    ? 'border-verified bg-verified-bg text-verified'
                    : 'border-control text-ink'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {dataSaver ? (
                    <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Wifi className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  Addis 3G Data-Saver
                </span>
                <span className="text-[0.8125rem]">{dataSaver ? 'On' : 'Off'}</span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="kf-btn-outline w-full"
                >
                  Sign out ({user.fullName})
                </button>
              ) : (
                <Link href="/login" className="kf-btn-outline w-full">
                  Sign in
                </Link>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
