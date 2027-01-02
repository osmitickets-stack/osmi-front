export function isCompletedPurchase(orderStatus: string, paymentStatus: string): boolean {
  return orderStatus === "completed" && paymentStatus === "paid";
}

type ConfirmationStore = Pick<Storage, "getItem" | "setItem">;

export type ConfirmationReference = {
  orderId: string;
  paymentIntentId: string;
  checkoutProof: string;
};

// Keep only the most recent completed reference in this tab. The server's
// checkout proof expiry remains authoritative; IDs alone never grant access.
export function rememberCompletedPurchase(store: ConfirmationStore, reference: ConfirmationReference): void {
  store.setItem("osmi_completed_order_id", reference.orderId);
  store.setItem("osmi_completed_payment_intent_id", reference.paymentIntentId);
  store.setItem("osmi_completed_checkout_proof", reference.checkoutProof);
}

export function confirmationReference(
  store: ConfirmationStore,
  orderIdFromUrl: string | null,
  paymentIntentFromUrl: string | null,
  hasAuthenticatedSession = false,
  allowStoredProof = true,
): ConfirmationReference | null {
  const activeOrderId = store.getItem("osmi_order_id") || "";
  const completedOrderId = store.getItem("osmi_completed_order_id") || "";
  const orderId = orderIdFromUrl || activeOrderId || completedOrderId;
  const active = orderId !== "" && orderId === activeOrderId;
  const completed = orderId !== "" && orderId === completedOrderId;
  const paymentIntentId = paymentIntentFromUrl ||
    (active ? store.getItem("osmi_payment_intent_id") : null) ||
    (completed ? store.getItem("osmi_completed_payment_intent_id") : null) || "";
  const checkoutProof = allowStoredProof ?
    (active ? store.getItem("osmi_checkout_proof") : null) ||
    (completed ? store.getItem("osmi_completed_checkout_proof") : null) || "" : "";
  // A linked historical order can predate checkout proofs. Only a signed-in
  // buyer may attempt that read; the Server still verifies the current DB link.
  return orderId && paymentIntentId && (checkoutProof || hasAuthenticatedSession)
    ? { orderId, paymentIntentId, checkoutProof } : null;
}
