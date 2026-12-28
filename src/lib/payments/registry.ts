import type { PaymentProvider } from '@/lib/contracts';
import type { PaymentRailAdapter } from './adapter';
import { BankWireAdapter } from './bank-wire';
import { ChapaAdapter } from './chapa';
import { StripeAdapter } from './stripe';
import { TelebirrAdapter } from './telebirr';

export function getPaymentAdapter(provider: PaymentProvider): PaymentRailAdapter {
  switch (provider) {
    case 'chapa':
      return new ChapaAdapter();
    case 'telebirr':
      return new TelebirrAdapter();
    case 'stripe':
      return new StripeAdapter();
    case 'bank_wire':
      return new BankWireAdapter();
  }
}
