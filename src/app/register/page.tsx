import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata: Metadata = {
  title: 'Register organization',
  description: 'Create a buyer cafe, international roaster, or licensed exporter organization on KaffaFlow.',
};

export default function RegisterPage() {
  return (
    <div className="kf-container kf-section">
      <div className="mx-auto max-w-[480px]">
        <h1 className="heading-chapter text-ink">Register organization</h1>
        <p className="mt-3 text-[0.9375rem] text-ink-secondary">
          Open an ETB buyer account, global micro-roaster desk, or exporter profile to place
          orders and manage EUDR documentation.
        </p>
        <div className="mt-8 border-t border-hairline pt-8">
          <AuthForm mode="register" />
        </div>
      </div>
    </div>
  );
}
