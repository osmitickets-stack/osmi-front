export const checkoutPolicyKey = "osmi_checkout_policy_version";

type CheckoutApi = {
  post<T>(path: string, body: unknown, token?: string): Promise<T>;
};

type CheckoutStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type SharedCheckoutStore = {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): unknown;
  removeItem(key: string): unknown;
};

export type CheckoutCoordinator = {
  run<T>(fn: (shared: SharedCheckoutStore) => Promise<T>): Promise<T>;
};

type AttemptMarker = { id: string; recoveryKey: string };
const sharedAttemptKey = "osmi_checkout_attempt";
const databaseName = "osmi-checkout";
const objectStore = "coordination";
export const checkoutSessionKey = "osmi_checkout_session";

export async function checkoutSessionIdentity(token?: string): Promise<string> {
  if (!token) return "guest";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readMarker(value: string | null): AttemptMarker | null {
  if (value === null) return null;
  try {
    const marker = JSON.parse(value);
    if (typeof marker?.id === "string" && marker.id &&
        typeof marker.recoveryKey === "string" && marker.recoveryKey) {
      return { id: marker.id, recoveryKey: marker.recoveryKey };
    }
  } catch { /* An unreadable attempt does not permit starting another. */ }
  throw new PendingOrderConflict();
}

function openCheckoutDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(objectStore);
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new PendingOrderConflict());
  });
}

function shareTransaction<T>(db: IDBDatabase, mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(objectStore, mode);
    const request = run(tx.objectStore(objectStore));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(new PendingOrderConflict());
  });
}

export function browserCheckoutCoordinator(): CheckoutCoordinator {
  return {
    async run<T>(fn: (shared: SharedCheckoutStore) => Promise<T>): Promise<T> {
      if (!navigator.locks || !window.indexedDB) throw new PendingOrderConflict();
      return navigator.locks.request("osmi-checkout-attempt", { mode: "exclusive" }, async () => {
        const db = await openCheckoutDatabase();
        const shared = {
          getItem: async (key: string) => (await shareTransaction(db, "readonly", store => store.get(key))) ?? null,
          setItem: (key: string, value: string) => shareTransaction(db, "readwrite", store => store.put(value, key)),
          removeItem: (key: string) => shareTransaction(db, "readwrite", store => store.delete(key)),
        };
        try {
          // Preserve only the opaque recovery marker from a previous release.
          // No new checkout data is written to localStorage.
          const old = readMarker(window.localStorage.getItem(sharedAttemptKey));
          if (old) {
            const existing = readMarker(await shared.getItem(sharedAttemptKey));
            if (existing && (existing.id !== old.id || existing.recoveryKey !== old.recoveryKey)) {
              throw new PendingOrderConflict();
            }
            if (!existing) await shared.setItem(sharedAttemptKey, JSON.stringify(old));
            window.localStorage.removeItem(sharedAttemptKey);
          }
          return await fn(shared);
        } finally {
          db.close();
        }
      });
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
    try { current = readMarker(await shared.getItem(sharedAttemptKey)); }
    catch { return; }
    if (current?.id === attemptId) await shared.removeItem(sharedAttemptKey);
  });
  store.removeItem("osmi_checkout_attempt_id");
  store.removeItem(checkoutPolicyKey);
  store.removeItem(checkoutSessionKey);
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
    const marker = readMarker(await shared.getItem(sharedAttemptKey));
    const buyerSession = await checkoutSessionIdentity(input.token);
    let sharedAttempt = marker;
    if (sharedAttempt) {
      if (sharedAttempt.id !== attemptId || !checkoutProof ||
          store.getItem("osmi_order_email") !== email || store.getItem("osmi_order_name") !== name ||
          store.getItem("osmi_order_cart") !== cart || (store.getItem(checkoutPolicyKey) || "") !== policyVersion ||
          store.getItem(checkoutSessionKey) !== buyerSession) {
        throw new PendingOrderConflict();
      }
    } else if (orderId || attemptId) {
      // A completed checkout in another tab may have cleared this lock.
      throw new PendingOrderConflict();
    } else {
      attemptId = crypto.randomUUID();
      checkoutProof = newCheckoutProof();
      sharedAttempt = { id: attemptId, recoveryKey: newCheckoutProof() };
      store.setItem("osmi_checkout_attempt_id", attemptId);
      store.setItem("osmi_checkout_proof", checkoutProof);
      store.setItem("osmi_order_email", email);
      store.setItem("osmi_order_name", name);
      store.setItem("osmi_order_cart", cart);
      store.setItem(checkoutPolicyKey, policyVersion);
      store.setItem(checkoutSessionKey, buyerSession);
      // This terminal-state recovery marker cannot reveal the order or the QR.
      await shared.setItem(sharedAttemptKey, JSON.stringify(sharedAttempt));
    }


    if (orderId) {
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
      // Persist the order before requesting Stripe so a retry can resume it.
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
    try { attempt = readMarker(await shared.getItem(sharedAttemptKey)); }
    catch { return "blocked"; }
    if (!attempt?.id || !attempt.recoveryKey) return "blocked";
    const result = await api.post<{ safe_to_start_new?: boolean; safeToStartNew?: boolean }>(
      "/v1/checkout-attempts/release-check",
      { checkout_attempt_id: attempt.id, checkout_recovery_key: attempt.recoveryKey }, token,
    );
    if (!(result.safe_to_start_new || result.safeToStartNew)) return "blocked";
    // A second tab can clear the marker only after Server attests safety.
    let current: { id?: string } | null;
    try { current = readMarker(await shared.getItem(sharedAttemptKey)); }
    catch { return "blocked"; }
    if (current?.id !== attempt.id) return "blocked";
    await shared.removeItem(sharedAttemptKey);
    for (const key of ["osmi_checkout_attempt_id", "osmi_checkout_proof", "osmi_order_id",
      "osmi_client_secret", "osmi_payment_intent_id", "osmi_order_email", "osmi_order_name", "osmi_order_cart", checkoutPolicyKey, checkoutSessionKey]) {
      store.removeItem(key);
    }
    return "ready";
  });
}
