import { formatDate } from "./api.js";

export const PAYMENT_NOTE = "Paid plans start once the payment is recorded. The platform team will contact you about payment. "
  + "Until then your organisation uses the Free trial limits.";

export function isPaidPlan(plan) {
  return Number(plan?.annualPriceUgx || 0) > 0;
}

export function subscriptionStatusLabel(subscription) {
  if (!subscription) return "No plan";
  if (subscription.status === "pending_payment") return "Waiting for payment";
  if (subscription.status === "expired") return subscription.kind === "demo" ? "Demo ended" : "Expired";
  if (subscription.status === "cancelled") return "Cancelled";
  if (subscription.kind === "demo") return `Demo until ${formatDate(subscription.currentPeriodEnd)}`;
  return "Active";
}
