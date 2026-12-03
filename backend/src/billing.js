// Billing provider seam. No payments are taken yet: the "none" provider
// activates any plan straight away. A real provider would return
// { status: "pending_payment", reference, checkoutUrl } and confirm later.
export function createBillingProvider() {
  return {
    name: "none",
    async startSubscription() {
      return { status: "active", reference: null, checkoutUrl: null };
    },
  };
}
