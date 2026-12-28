'use client';

import Link from 'next/link';
import { Wifi, WifiOff } from 'lucide-react';
import { useDataSaver } from '@/components/layout/DataSaverProvider';
import { TibebDivider } from '@/components/ui/TibebDivider';

export function SiteFooter() {
  const { dataSaver, toggleDataSaver } = useDataSaver();

  return (
    <footer className="surface-inverse mt-auto border-t border-hairline">
      <div className="kf-container py-14 sm:py-16">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <div className="flex items-center gap-2.5">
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
              <span className="font-display text-[1.6rem] font-medium leading-none tracking-[-0.02em] text-ink">
                KaffaFlow
              </span>
            </div>
            <p className="mt-4 max-w-[42ch] text-[0.9375rem] leading-[1.6] text-ink-secondary">
              Direct Ethiopian specialty coffee infrastructure linking Addis Ababa
              roasters and global micro-roasters with verified Directive 1106/2025
              cupping sheets and WGS84 EUDR plot passports.
            </p>
            <button
              type="button"
              onClick={toggleDataSaver}
              aria-pressed={dataSaver}
              className="mt-5 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--r-sm)] border border-control px-3.5 text-[0.8125rem] font-medium text-ink transition-colors hover:border-[var(--color-accent-gold-fill)]"
            >
              {dataSaver ? (
                <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Wifi className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{dataSaver ? 'Data-Saver active (low bandwidth)' : 'Enable Addis 3G Data-Saver'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <h2 className="text-[0.875rem] font-semibold text-ink">Catalog</h2>
              <ul className="mt-3 space-y-1 text-[0.875rem]">
                <li>
                  <Link href="/lots" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Harvest Lots
                  </Link>
                </li>
                <li>
                  <Link href="/origins" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Origins
                  </Link>
                </li>
                <li>
                  <Link href="/roasters" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Licensed Exporters
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-[0.875rem] font-semibold text-ink">Trade</h2>
              <ul className="mt-3 space-y-1 text-[0.875rem]">
                <li>
                  <Link href="/compliance" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Compliance Ledger
                  </Link>
                </li>
                <li>
                  <Link href="/checkout" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Checkout & Lanes
                  </Link>
                </li>
                <li>
                  <Link href="/orders" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Orders & Reorders
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-[0.875rem] font-semibold text-ink">Account</h2>
              <ul className="mt-3 space-y-1 text-[0.875rem]">
                <li>
                  <Link href="/login" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link href="/register" className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink">
                    Register org
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <TibebDivider className="my-8" />

        <div className="space-y-2 text-[0.8125rem] leading-[1.55] text-ink-muted">
          <p>
            Non-custodial settlement disclosure: KaffaFlow does not hold buyer escrow funds.
            Commercial green-lot exports settle exclusively via Ethiopian commercial bank
            Wire, CAD, or LC in line with NBE FX directives (50% FX retention / 50% ETB conversion).
            Lane B1 USD card checkout remains paused pending foreign-entity legal review.
          </p>
          <p>
            Ethiopia pilot archive note: seed exporter licenses, bank details, and field
            polygons represent synthetic pilot fixtures [needs licensed partner documents &amp;
            production Ethiopian origin photography].
          </p>
        </div>
      </div>
    </footer>
  );
}
