type CheckoutApi = {
  post<T>(path: string, body: unknown, token?: string): Promise<T>;
};

type CheckoutStore = Pick<Storage, "getItem" | "setItem">;

export type CheckoutTicket = { ticketTypeId: string; quantity: number };

export class PendingOrderConflict extends Error {
  constructor() {
    super("Ya hay una orden pendiente en este navegador. Continúa esa compra o contacta a soporte antes de iniciar otra.");
  }
}

export function cartIdentity(tickets: CheckoutTicket[]): string {
  return JSON.stringify(tickets.map(({ ticketTypeId, quantity }) => ({ ticketTypeId, quantity }))
    .sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId)));
}

export async function prepareCheckout(
  api: CheckoutApi,
  store: CheckoutStore,
  input: { email: string; name: string; tickets: CheckoutTicket[]; token?: string },
): Promise<{ orderId: string; clientSecret: string }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const cart = cartIdentity(input.tickets);
  let orderId = store.getItem("osmi_order_id") || "";
  let clientSecret = store.getItem("osmi_client_secret") || "";
  let checkoutProof = store.getItem("osmi_checkout_proof") || "";

  if (orderId) {
    if (store.getItem("osmi_order_email") !== email ||
        store.getItem("osmi_order_name") !== name ||
        store.getItem("osmi_order_cart") !== cart) {
      throw new PendingOrderConflict();
    }
    if (!checkoutProof) throw new PendingOrderConflict();
    if (clientSecret) return { orderId, clientSecret };
  } else {
    const order = await api.post<{ public_id?: string; publicId?: string; id?: string; checkout_proof?: string; checkoutProof?: string }>("/v1/orders", {
      items: input.tickets.map((ticket) => ({ ticket_type_id: ticket.ticketTypeId, quantity: ticket.quantity })),
      customer_email: email,
      customer_name: name,
    }, input.token);
    orderId = order.public_id || order.publicId || order.id || "";
    checkoutProof = order.checkout_proof || order.checkoutProof || "";
    if (!orderId || !checkoutProof) throw new Error("Order creation returned no checkout proof");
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
}
