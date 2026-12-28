import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="kf-container kf-section">
      <div className="max-w-[54ch]">
        <h1 className="heading-statement text-ink">Page not found</h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          The harvest lot, origin page, or dossier you requested is unavailable or no
          longer published.
        </p>
        <div className="mt-8 flex flex-wrap gap-4">
          <Link href="/lots" className="kf-btn-primary">
            Browse harvest lots
          </Link>
          <Link href="/" className="kf-btn-outline">
            Return home
          </Link>
        </div>
      </div>
    </div>
  );
}
