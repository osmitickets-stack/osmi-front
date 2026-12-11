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
}

export type CheckoutTicket = { ticketTypeId: string; quantity: number };

export class PendingOrderConflict extends Error {
  constructor() {
    super("Ya hay una orden pendiente en este navegador. Continúa esa compra o contacta a soporte antes de iniciar otra.");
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
  input: { email: string; name: string; tickets: CheckoutTicket[]; token?: string },
  coordinator: CheckoutCoordinator,
): Promise<{ orderId: string; clientSecret: string }> {
  return coordinator.run(async (shared) => {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    const cart = cartIdentity(input.tickets);
    let orderId = store.getItem("osmi_order_id") || "";
    let clientSecret = store.getItem("osmi_client_secret") || "";
    let checkoutProof = store.getItem("osmi_checkout_proof") || "";
    let attemptId = store.getItem("osmi_checkout_attempt_id") || "";
    let sharedAttempt: { id: string; email: string; name: string; cart: string } | null;
    try {
      sharedAttempt = JSON.parse(shared.getItem(sharedAttemptKey) || "null");
    } catch {
      throw new PendingOrderConflict();
    }
    if (sharedAttempt) {
      if (sharedAttempt.id !== attemptId || sharedAttempt.email !== email ||
          sharedAttempt.name !== name || sharedAttempt.cart !== cart || !checkoutProof) {
        throw new PendingOrderConflict();
      }
    } else if (orderId || attemptId) {
      // A completed checkout in another tab may have cleared the marker.
      // Never silently resurrect an old payment from cloned sessionStorage.
      throw new PendingOrderConflict();
    } else {
      attemptId = crypto.randomUUID();
      checkoutProof = newCheckoutProof();
      store.setItem("osmi_checkout_attempt_id", attemptId);
      store.setItem("osmi_checkout_proof", checkoutProof);
      shared.setItem(sharedAttemptKey, JSON.stringify({ id: attemptId, email, name, cart }));
    }

    if (orderId) {
      if (store.getItem("osmi_order_email") !== email ||
          store.getItem("osmi_order_name") !== name ||
          store.getItem("osmi_order_cart") !== cart) {
        throw new PendingOrderConflict();
      }
      if (!checkoutProof) throw new PendingOrderConflict();
      if (clientSecret) return { orderId, clientSecret };
    } else {
      const order = await api.post<{ public_id?: string; publicId?: string; id?: string; checkout_proof?: string; checkoutProof?: string }>(
        "/v1/orders",
        {
          checkout_attempt_id: attemptId,
          checkout_proof: checkoutProof,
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
