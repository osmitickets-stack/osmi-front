import assert from "node:assert/strict";
import { test } from "node:test";
import { PendingOrderConflict, prepareCheckout } from "../src/lib/checkout-flow.ts";

const input = {
  email: " guest@example.test ", name: "Guest Buyer",
  tickets: [{ ticketTypeId: "ticket-type-1", quantity: 2 }],
};

function fixture() {
  const data = new Map();
  const store = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const calls = [];
  const api = { async post(path, body, token) {
    calls.push({ path, body, token });
    if (path === "/v1/orders") return { public_id: "order-1", checkout_proof: "test-checkout-proof" };
    if (path === "/v1/payments/intent") return { client_secret: "secret-1" };
    throw new Error(`unexpected request: ${path}`);
  } };
  return { data, store, calls, api };
}

test("guest checkout creates only an order and one payment intent, without a customer lookup", async () => {
  const f = fixture();
  const result = await prepareCheckout(f.api, f.store, input);
  assert.deepEqual(result, { orderId: "order-1", clientSecret: "secret-1" });
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
  assert.equal(f.calls[0].body.customer_id, undefined);
  assert.equal(f.calls[0].token, undefined);
  assert.equal(f.calls[1].body.checkout_proof, "test-checkout-proof");
});

test("refresh and back reuse the same order and intent", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, input);
  const result = await prepareCheckout(f.api, f.store, input);
  assert.equal(result.orderId, "order-1");
  assert.equal(f.calls.length, 2);
});

test("failed intent request retries against the existing order", async () => {
  const f = fixture();
  let failOnce = true;
  const originalPost = f.api.post.bind(f.api);
  f.api.post = async (path, body, token) => {
    if (path === "/v1/payments/intent" && failOnce) {
      failOnce = false;
      throw new Error("temporary network failure");
    }
    return originalPost(path, body, token);
  };
  await assert.rejects(prepareCheckout(f.api, f.store, input));
  assert.equal(f.store.getItem("osmi_order_id"), "order-1");
  assert.equal(f.store.getItem("osmi_checkout_proof"), "test-checkout-proof");
  await prepareCheckout(f.api, f.store, input);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
});

test("a pending order cannot silently be reused for another buyer or cart", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, input);
  await assert.rejects(prepareCheckout(f.api, f.store, { ...input, email: "other@example.test" }), PendingOrderConflict);
  await assert.rejects(prepareCheckout(f.api, f.store, { ...input, tickets: [{ ticketTypeId: "other", quantity: 1 }] }), PendingOrderConflict);
  assert.equal(f.calls.length, 2);
});

test("signed-in checkout forwards the session; guest checkout never invents one", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, { ...input, token: "local-test-token" });
  assert.deepEqual(f.calls.map(call => call.token), ["local-test-token", "local-test-token"]);
});

test("an old pending order without a checkout proof cannot request a payment intent", async () => {
  const f = fixture();
  f.store.setItem("osmi_order_id", "legacy-order");
  f.store.setItem("osmi_order_email", "guest@example.test");
  f.store.setItem("osmi_order_name", "Guest Buyer");
  f.store.setItem("osmi_order_cart", JSON.stringify([{ ticketTypeId: "ticket-type-1", quantity: 2 }]));
  await assert.rejects(prepareCheckout(f.api, f.store, input), PendingOrderConflict);
  assert.equal(f.calls.length, 0);
});

test("a second tab opened after preparation reuses its copied private checkout reference", async () => {
  const first = fixture();
  await prepareCheckout(first.api, first.store, input);
  // Browsers clone sessionStorage into a newly opened tab; the copies then
  // diverge. The cloned tab must resume rather than create another order.
  const cloned = fixture();
  for (const [key, value] of first.data) cloned.store.setItem(key, value);
  const result = await prepareCheckout(cloned.api, cloned.store, input);
  assert.deepEqual(result, { orderId: "order-1", clientSecret: "secret-1" });
  assert.equal(cloned.calls.length, 0);
});

test("independent tabs currently create separate orders: cross-tab coordination remains open", async () => {
  let orders = 0;
  const api = { async post(path) {
    if (path === "/v1/orders") {
      orders++;
      return { public_id: `order-${orders}`, checkout_proof: `proof-${orders}` };
    }
    if (path === "/v1/payments/intent") return { client_secret: `secret-${orders}` };
    throw new Error(`unexpected request: ${path}`);
  } };
  const a = fixture();
  const b = fixture();
  const [first, second] = await Promise.all([
    prepareCheckout(api, a.store, input), prepareCheckout(api, b.store, input),
  ]);
  assert.equal(orders, 2);
  assert.notEqual(first.orderId, second.orderId);
  // This is a detected limitation, not an acceptance test for duplicate
  // prevention. Each tab has its own sessionStorage and no shared lock.
});
