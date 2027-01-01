export const checkoutPolicyKey = "osmi_checkout_policy_version";

type CheckoutApi = {
  post<T>(path: string, body: unknown, token?: string): Promise<T>;
};

type CheckoutStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type CheckoutCoordinator = {
  run<T>(fn: (shared: CheckoutStore) => Promise<T>): Promise<T>;
};

const sharedAttemptKey = "osmi_checkout_attempt";

export function browserCheckoutCoordinator(): CheckoutCoordinator {
  return {
    async run<T>(fn: (shared: CheckoutStore) => Promise<T>): Promise<T> {
      // Fail closed when the browser cannot serialize checkout starts across
      // tabs. The database still enforces uniqueness for a supplied attempt.
      if (!navigator.locks || !window.localStorage) throw new PendingOrderConflict();
      return await navigator.locks.request(
        "osmi-checkout-attempt",
        { mode: "exclusive" },
        () => fn(window.localStorage),
      );
    },
  };
}

function newCheckoutProof(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function clearCompletedCheckoutAttempt(store: CheckoutStore, coordinator: CheckoutCoordinator): Promise<void> {
  const attemptId = store.getItem("osmi_checkout_attempt_id");
  if (!attemptId) return;
  await coordinator.run(async (shared) => {
    let current: { id?: string } | null;
    try { current = JSON.parse(shared.getItem(sharedAttemptKey) || "null"); }
    catch { return; }
    if (current?.id === attemptId) shared.removeItem(sharedAttemptKey);
  });
  store.removeItem("osmi_checkout_attempt_id");
  store.removeItem(checkoutPolicyKey);
}

export type CheckoutTicket = { ticketTypeId: string; quantity: number };

export class PendingOrderConflict extends Error {
  constructor() {
    super("Hay un intento de compra anterior en este navegador. Revisa su estado antes de iniciar otra compra.");
  }
}

export function cartIdentity(tickets: CheckoutTicket[]): string {
  return JSON.stringify(
    tickets.map(({ ticketTypeId, quantity }) => ({ ticketTypeId, quantity }))
      .sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId)),
  );
}

export async function prepareCheckout(
  api: CheckoutApi,
  store: CheckoutStore,
  input: {
    email: string;
    name: string;
    tickets: CheckoutTicket[];
    token?: string;
    acceptedPolicyVersion?: string;
    requireFreshIntent?: boolean;
  },
  coordinator: CheckoutCoordinator,
): Promise<{ orderId: string; clientSecret: string }> {
  return coordinator.run(async (shared) => {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    const cart = cartIdentity(input.tickets);
    const policyVersion = input.acceptedPolicyVersion || "";
    let orderId = store.getItem("osmi_order_id") || "";
    let clientSecret = store.getItem("osmi_client_secret") || "";
    let checkoutProof = store.getItem("osmi_checkout_proof") || "";
    let attemptId = store.getItem("osmi_checkout_attempt_id") || "";
    let sharedAttempt: { id: string; email: string; name: string; cart: string; recoveryKey: string; policyVersion?: string } | null;
    try {
      sharedAttempt = JSON.parse(shared.getItem(sharedAttemptKey) || "null");
    } catch {
      throw new PendingOrderConflict();
    }
    if (sharedAttempt) {
      if (!sharedAttempt.recoveryKey || sharedAttempt.id !== attemptId || sharedAttempt.email !== email ||
          sharedAttempt.name !== name || sharedAttempt.cart !== cart || !checkoutProof ||
          (sharedAttempt.policyVersion || "") !== policyVersion) {
        throw new PendingOrderConflict();
      }
    } else if (orderId || attemptId) {
      // A completed checkout in another tab may have cleared the marker.
      // Never silently resurrect an old payment from cloned sessionStorage.
      throw new PendingOrderConflict();
    } else {
      attemptId = crypto.randomUUID();
      checkoutProof = newCheckoutProof();
      const recoveryKey = newCheckoutProof();
      store.setItem("osmi_checkout_attempt_id", attemptId);
      store.setItem("osmi_checkout_proof", checkoutProof);
      // This distinct limited capability can release a terminal browser lock;
      // it cannot reveal an order, client secret, ticket or checkout proof.
      shared.setItem(sharedAttemptKey, JSON.stringify({ id: attemptId, email, name, cart, recoveryKey, policyVersion }));
      sharedAttempt = { id: attemptId, email, name, cart, recoveryKey, policyVersion };
    }

    if (orderId) {
      if ((store.getItem(checkoutPolicyKey) || "") !== policyVersion || store.getItem("osmi_order_email") !== email ||
          store.getItem("osmi_order_name") !== name ||
          store.getItem("osmi_order_cart") !== cart) {
        throw new PendingOrderConflict();
      }
      if (!checkoutProof) throw new PendingOrderConflict();
      // A private checkout must revalidate admission even for an existing intent.
      if (clientSecret && !input.requireFreshIntent) return { orderId, clientSecret };
    } else {
      const order = await api.post<{ public_id?: string; publicId?: string; id?: string; checkout_proof?: string; checkoutProof?: string }>(
        "/v1/orders",
        {
          checkout_attempt_id: attemptId,
          checkout_proof: checkoutProof,
          checkout_recovery_key: sharedAttempt.recoveryKey,
          ...(policyVersion ? { checkout_policy_version: policyVersion, checkout_terms_accepted: true } : {}),
          items: input.tickets.map((ticket) => ({ ticket_type_id: ticket.ticketTypeId, quantity: ticket.quantity })),
          customer_email: email,
          customer_name: name,
        },
        input.token,
      );
      orderId = order.public_id || order.publicId || order.id || "";
      const returnedProof = order.checkout_proof || order.checkoutProof || "";
      if (!orderId || returnedProof !== checkoutProof) throw new Error("Order creation returned a mismatched checkout proof");
      // Persist before requesting Stripe: a failed intent request can resume this order.
      store.setItem("osmi_order_email", email);
      store.setItem("osmi_order_name", name);
      store.setItem("osmi_order_cart", cart);
      if (policyVersion) store.setItem(checkoutPolicyKey, policyVersion);
      store.setItem("osmi_order_id", orderId);
      store.setItem("osmi_checkout_proof", checkoutProof);
    }

    const payment = await api.post<{ client_secret?: string; clientSecret?: string }>(
      "/v1/payments/intent", { order_id: orderId, currency: "MXN", checkout_proof: checkoutProof }, input.token,
    );
    clientSecret = payment.client_secret || payment.clientSecret || "";
    if (!clientSecret) throw new Error("Payment intent returned no client secret");
    store.setItem("osmi_client_secret", clientSecret);
    return { orderId, clientSecret };
  });
}

// An explicit user action checks Server state before clearing a lost-tab lock.
// A missing order, uncertain payment or live reservation remains blocked.
export async function reviewAbandonedCheckout(
  api: CheckoutApi, store: CheckoutStore, coordinator: CheckoutCoordinator, token?: string,
): Promise<"ready" | "blocked"> {
  return coordinator.run(async (shared) => {
    let attempt: { id?: string; recoveryKey?: string } | null;
    try { attempt = JSON.parse(shared.getItem(sharedAttemptKey) || "null"); }
    catch { return "blocked"; }
    if (!attempt?.id || !attempt.recoveryKey) return "blocked";
    const result = await api.post<{ safe_to_start_new?: boolean; safeToStartNew?: boolean }>(
      "/v1/checkout-attempts/release-check",
      { checkout_attempt_id: attempt.id, checkout_recovery_key: attempt.recoveryKey }, token,
    );
    if (!(result.safe_to_start_new || result.safeToStartNew)) return "blocked";
    // A second tab can clear the marker only after Server attests safety.
    let current: { id?: string } | null;
    try { current = JSON.parse(shared.getItem(sharedAttemptKey) || "null"); }
    catch { return "blocked"; }
    if (current?.id !== attempt.id) return "blocked";
    shared.removeItem(sharedAttemptKey);
    for (const key of ["osmi_checkout_attempt_id", "osmi_checkout_proof", "osmi_order_id",
      "osmi_client_secret", "osmi_payment_intent_id", "osmi_order_email", "osmi_order_name", "osmi_order_cart", checkoutPolicyKey]) {
      store.removeItem(key);
    }
    return "ready";
  });
}
