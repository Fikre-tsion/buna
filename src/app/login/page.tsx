import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to KaffaFlow with your organization buyer, exporter, or ops account.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;

  return (
    <div className="kf-container kf-section">
      <div className="mx-auto max-w-[440px]">
        <h1 className="heading-chapter text-ink">Sign in</h1>
        <p className="mt-3 text-[0.9375rem] text-ink-secondary">
          Sessions use HttpOnly signed cookies scoped strictly to your organization.
        </p>
        <div className="mt-8 border-t border-hairline pt-8">
          <AuthForm mode="login" nextPath={params.next} />
        </div>
      </div>
    </div>
  );
}
