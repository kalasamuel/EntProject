// Billing provider seam. Online payment is not connected yet.
// "manual": a paid plan waits for payment until a platform admin records it;
//   the free plan starts at once. This is the default.
// "none": every plan starts at once. Used by tests and local trials.
export function createBillingProvider(config = {}) {
  const mode = config.billingMode === "none" ? "none" : "manual";
  return {
    name: mode,
    async startSubscription({ plan }) {
      const paid = Number(plan?.annualPriceUgx || 0) > 0;
      return {
        status: mode === "manual" && paid ? "pending_payment" : "active",
        reference: null,
        checkoutUrl: null,
      };
    },
  };
}
