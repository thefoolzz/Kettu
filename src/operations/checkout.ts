import type { PaymentOrder } from '@shared/operations'

export interface PaymentEvent {
  event: string
  transactionId: string
  orderId: string
  cents: number
  currency: 'CNY'
}
export interface Checkout {
  readonly test: true
  pay(order: PaymentOrder): PaymentEvent
  refund(order: PaymentOrder, refundId: string): void
}
export const localCheckout: Checkout = {
  test: true,
  pay: (order) => ({
    event: 'test-' + order.id,
    transactionId: 'local-' + order.id,
    orderId: order.id,
    cents: order.cents,
    currency: 'CNY',
  }),
  refund: () => {},
}

// A merchant adapter owns verification and network I/O. It cannot be substituted for the
// synchronous test double or run remote calls inside a credit transaction.
export interface MerchantChannel {
  readonly test: false
  create(order: Readonly<PaymentOrder>): Promise<{ checkoutUrl: string; expires: number }>
  verify(raw: Uint8Array, headers: Readonly<Record<string, string>>): Promise<PaymentEvent>
  status(orderId: string): Promise<PaymentEvent | null>
  refund(
    order: Readonly<PaymentOrder>,
    refundId: string,
  ): Promise<{ reference: string; state: 'pending' | 'refunded' | 'failed' }>
}
