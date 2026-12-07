export function createMockPaymentGateway() {
  const refunds = new Map();

  return {
    async charge({ decline = false } = {}) {
      return decline
        ? { status: 'declined' }
        : { status: 'succeeded' };
    },
    async refund({ amountCents, reference }) {
      if (refunds.has(reference)) {
        return refunds.get(reference);
      }
      const result = { status: 'succeeded', amountCents };
      refunds.set(reference, result);
      return result;
    },
  };
}
